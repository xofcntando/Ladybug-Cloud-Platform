/* Ladybug WhatsApp - offline mode.
 *
 * Loaded in <head> before app.js, and only active inside the WhatsApp-only app (data-waonly).
 * Wraps fetch() for the site's own /api/ calls so the app opens and works without a connection:
 *
 *   - Every successful GET (session, bots, chats, messages, avatars, profile, media up to 1.5 MB)
 *     is saved in IndexedDB. When the network is gone, slow (8 s) or the server answers 502/503/504,
 *     the saved copy is served instead and html[data-lb-off] is set so the UI can say "Offline".
 *   - Text messages sent while offline are queued (the "outbox"), shown in the thread with a clock,
 *     and sent in order the moment the connection is back.
 *   - read receipts / typing / presence pings are silently skipped while offline.
 *   - Other writes fail with a clear "You are offline" message instead of a cryptic network error.
 *   - Signing out, or signing in as someone else, wipes the saved data.
 *
 * window.LBOFF = { isOffline, outbox, flush, clear }.
 */
(function () {
  var H = document.documentElement;
  if (!H.hasAttribute('data-waonly') || !window.indexedDB || window.LBOFF) return;

  var DB_NAME = 'lbwa-offline', STORE = 'kv';
  var TIMEOUT = 8000, MAX_BODY = 1500000, MAX_ENTRIES = 400;
  var nativeFetch = window.fetch.bind(window);
  var offline = false;
  var dbp = null;

  /* ------------------------------------------------------------ tiny IndexedDB key/value */
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(STORE); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction(STORE, mode), s = t.objectStore(STORE), out = fn(s);
        t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : undefined); };
        t.onerror = t.onabort = function () { reject(t.error); };
      });
    });
  }
  function kvGet(k) { return tx('readonly', function (s) { return s.get(k); }).catch(function () { return undefined; }); }
  function kvPut(k, v) { return tx('readwrite', function (s) { s.put(v, k); }).catch(function () {}); }
  function kvDel(k) { return tx('readwrite', function (s) { s.delete(k); }).catch(function () {}); }
  function kvAll() { return tx('readonly', function (s) { return s.getAll(); }).catch(function () { return []; }); }
  function kvClear() { return tx('readwrite', function (s) { s.clear(); }).catch(function () {}); }

  /* ------------------------------------------------------------ state */
  function setOffline(v) {
    if (v === offline) return;
    offline = v;
    if (v) H.setAttribute('data-lb-off', '1'); else H.removeAttribute('data-lb-off');
    try { window.dispatchEvent(new CustomEvent('lb-offline', { detail: { offline: v } })); } catch (e) { /* ignore */ }
    if (!v) { flush().then(refreshUi); }
  }
  function refreshUi() {
    try { window.__lbResumeAt = 0; if (window.__lbResume) window.__lbResume(); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------ helpers */
  function toUrl(input) { try { return new URL(typeof input === 'string' ? input : input.url, location.href); } catch (e) { return null; } }
  function jsonResponse(obj, extra) {
    return new Response(JSON.stringify(obj), { status: 200, headers: Object.assign({ 'Content-Type': 'application/json', 'X-LB-Offline': '1' }, extra || {}) });
  }
  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new TypeError('timeout')); }, ms);
      p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }
  var SKIP_GET = /\/(stream|export|logs\/stream)\b|^\/api\/admin\//;
  function cacheable(u) { return u.pathname.indexOf('/api/') === 0 && !SKIP_GET.test(u.pathname); }
  function key(u) { return 'g:' + u.pathname + u.search; }

  /* ------------------------------------------------------------ outbox */
  function getOutbox() { return kvGet('outbox').then(function (v) { return v || []; }); }
  function setOutbox(list) { return kvPut('outbox', list); }

  function pendingFor(jid) {
    return getOutbox().then(function (list) {
      return list.filter(function (q) { return q.body && q.body.jid === jid; }).map(function (q) {
        return { id: 'pending-' + q.id, fromMe: true, type: 'text', text: q.body.text || '', ts: Math.floor(q.ts / 1000), status: 'pending', pending: true, quoted: undefined };
      });
    });
  }
  /* merge queued messages into a saved response so the thread / chat list shows them */
  function decorate(u, text) {
    var m = /\/web\/(messages|chats)$/.exec(u.pathname);
    if (!m) return Promise.resolve(text);
    return getOutbox().then(function (list) {
      if (!list.length) return text;
      var data; try { data = JSON.parse(text); } catch (e) { return text; }
      if (m[1] === 'messages') {
        var jid = u.searchParams.get('jid');
        var mine = list.filter(function (q) { return q.body && q.body.jid === jid; });
        if (data && Array.isArray(data.messages)) mine.forEach(function (q) {
          data.messages.push({ id: 'pending-' + q.id, fromMe: true, type: 'text', text: q.body.text || '', ts: Math.floor(q.ts / 1000), status: 'pending', pending: true });
        });
      } else if (data && Array.isArray(data.chats)) {
        list.forEach(function (q) {
          var c = data.chats.filter(function (x) { return q.body && x.jid === q.body.jid; })[0];
          if (c) { c.lastText = q.body.text || ''; c.lastFromMe = true; c.lastTs = Math.floor(q.ts / 1000); }
        });
        data.chats.sort(function (a, b) { return (b.lastTs || 0) - (a.lastTs || 0); });
      }
      return JSON.stringify(data);
    });
  }

  var flushing = null;
  function flush() {
    if (flushing) return flushing;
    flushing = getOutbox().then(function (list) {
      if (!list.length) return 0;
      var sent = 0;
      function next(i) {
        if (i >= list.length) return Promise.resolve();
        var q = list[i];
        return nativeFetch(q.url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q.body) })
          .then(function (res) {
            if (res.status >= 500) throw new TypeError('server down');
            sent += 1;           // sent, or rejected for good (4xx): either way it leaves the queue
            list[i] = null;
            return next(i + 1);
          });
      }
      return next(0).catch(function () { /* still offline: keep the rest */ }).then(function () {
        var rest = list.filter(Boolean);
        return setOutbox(rest).then(function () { return sent; });
      });
    }).then(function (n) { flushing = null; if (n) refreshUi(); return n; }, function () { flushing = null; return 0; });
    return flushing;
  }

  /* ------------------------------------------------------------ cache pruning */
  var writes = 0;
  function prune() {
    db().then(function (d) {
      var t = d.transaction(STORE, 'readwrite'), s = t.objectStore(STORE), items = [];
      s.openCursor().onsuccess = function (e) {
        var c = e.target.result;
        if (c) { if (typeof c.key === 'string' && c.key.indexOf('g:') === 0) items.push({ k: c.key, at: (c.value && c.value.at) || 0 }); c.continue(); return; }
        if (items.length <= MAX_ENTRIES) return;
        items.sort(function (a, b) { return a.at - b.at; });
        items.slice(0, items.length - MAX_ENTRIES).forEach(function (it) { s.delete(it.k); });
      };
    }).catch(function () {});
  }

  /* ------------------------------------------------------------ GET with fallback */
  function fromCache(u) {
    return kvGet(key(u)).then(function (hit) {
      if (!hit) return null;
      return decorate(u, hit.text).then(function (text) {
        return new Response(text, { status: 200, headers: { 'Content-Type': hit.type || 'application/json', 'X-LB-Offline': '1', 'X-LB-Saved-At': String(hit.at) } });
      });
    });
  }
  function save(u, res) {
    var type = res.headers.get('content-type') || '';
    if (!/json|text/.test(type)) return;
    res.clone().text().then(function (text) {
      if (text.length > MAX_BODY) return;
      if (u.pathname === '/api/auth/me') {
        var id = ''; try { id = (JSON.parse(text).user || {}).id || ''; } catch (e) { /* ignore */ }
        return kvGet('uid').then(function (old) {
          if (old && id && old !== id) return kvClear().then(function () { return kvPut('uid', id); }).then(function () { return kvPut(key(u), { text: text, type: type, at: Date.now() }); });
          if (id) kvPut('uid', id);
          return kvPut(key(u), { text: text, type: type, at: Date.now() });
        });
      }
      if (++writes % 40 === 0) prune();
      return kvPut(key(u), { text: text, type: type, at: Date.now() });
    }).catch(function () {});
  }
  function cachedGet(u, input, init) {
    var useSaved = function (err) {
      return fromCache(u).then(function (r) {
        if (!r) throw err;
        setOffline(true);
        return r;
      });
    };
    if (navigator.onLine === false) return useSaved(new TypeError('You are offline'));
    return withTimeout(nativeFetch(input, init), TIMEOUT).then(function (res) {
      if (res.status === 502 || res.status === 503 || res.status === 504) return useSaved(new TypeError('Server unavailable'));
      if (res.ok) {
        save(u, res);
        if (offline) setOffline(false);
        // queued messages must stay visible until they are really sent
        if (/\/web\/(messages|chats)$/.test(u.pathname)) {
          return getOutbox().then(function (l) {
            if (!l.length) return res;
            return res.clone().text().then(function (t) { return decorate(u, t); }).then(function (t) {
              return new Response(t, { status: 200, headers: { 'Content-Type': 'application/json' } });
            });
          });
        }
      }
      return res;
    }, useSaved);
  }

  /* ------------------------------------------------------------ writes */
  var QUIET = /\/web\/(read|typing|presence)$/;
  function readBody(input, init) {
    var b = init && init.body;
    if (typeof b === 'string') { try { return JSON.parse(b); } catch (e) { return null; } }
    return null;
  }
  function queueSend(u, body) {
    var q = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url: u.pathname, body: body, ts: Date.now() };
    return getOutbox().then(function (l) { l.push(q); return setOutbox(l); }).then(function () {
      setOffline(true);
      setTimeout(function () { try { if (window.__lbRefreshThread) window.__lbRefreshThread(); } catch (e) { /* ignore */ } }, 30);
      return jsonResponse({ ok: true, queued: true });
    });
  }
  function write(u, method, input, init) {
    var isSend = /\/web\/send$/.test(u.pathname) && method === 'POST';
    var body = isSend ? readBody(input, init) : null;
    var isLogout = u.pathname === '/api/auth/logout';
    var fail = function () {
      if (QUIET.test(u.pathname)) return Promise.resolve(jsonResponse({ ok: true, offline: true }));
      if (isSend && body && body.jid && typeof body.text === 'string' && body.text) return queueSend(u, body);
      setOffline(true);
      return Promise.reject(new TypeError('You are offline. This works again when you reconnect.'));
    };
    if (navigator.onLine === false) return fail();
    return nativeFetch(input, init).then(function (res) {
      if (isLogout) { kvClear(); }
      return res;
    }, fail);
  }

  /* ------------------------------------------------------------ install */
  window.fetch = function (input, init) {
    var u = toUrl(input);
    if (!u || u.origin !== location.origin || u.pathname.indexOf('/api/') !== 0) return nativeFetch(input, init);
    var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (method === 'GET') return cacheable(u) ? cachedGet(u, input, init) : nativeFetch(input, init);
    return write(u, method, input, init);
  };

  window.addEventListener('offline', function () { setOffline(true); });
  window.addEventListener('online', function () {
    nativeFetch('/healthz', { cache: 'no-store' }).then(function (r) { if (r.ok) setOffline(false); }).catch(function () {});
  });
  // Server asleep or phone just reconnected without an event: keep probing while we think we are offline.
  setInterval(function () {
    if (!offline || navigator.onLine === false) return;
    withTimeout(nativeFetch('/healthz', { cache: 'no-store' }), 5000).then(function (r) { if (r.ok) setOffline(false); }).catch(function () {});
  }, 15000);
  if (navigator.onLine === false) setOffline(true);
  else setTimeout(function () { getOutbox().then(function (l) { if (l.length) flush(); }); }, 2500);

  window.LBOFF = {
    isOffline: function () { return offline; },
    outbox: getOutbox,
    flush: flush,
    clear: kvClear,
    pendingFor: pendingFor,
  };
})();
