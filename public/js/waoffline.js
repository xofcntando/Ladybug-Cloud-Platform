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
            // Keep the message queued when the server is down (5xx), the bot is not running yet (409)
            // or we hit the rate limit (429). Only a final rejection, or a message older than 6 hours,
            // leaves the queue - never silently drop a message the user believes was sent.
            if (res.status >= 500 || res.status === 409 || res.status === 429) {
              if (Date.now() - (q.ts || 0) > 6 * 3600 * 1000) { list[i] = null; return next(i + 1); }
              throw new TypeError('not deliverable yet');
            }
            sent += 1;           // sent, or rejected for good (other 4xx): it leaves the queue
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


  /* ------------------------------------------------------------ Data Saver (our own site only) */
  function saverOn() { try { return localStorage.getItem('lb_datasaver') !== '0'; } catch (e) { return true; } }
  function metered() { var c = navigator.connection; return !(c && (c.type === 'wifi' || c.type === 'ethernet')); }
  function saving() { return saverOn() && metered(); }
  function stats() {
    var day = new Date().toDateString(), st = null;
    try { st = JSON.parse(localStorage.getItem('lb_dstats') || 'null'); } catch (e) { /* ignore */ }
    if (!st || st.day !== day) st = { day: day, used: 0, saved: 0, av: 0 };
    return st;
  }
  function addStat(k, n) { try { var st = stats(); st[k] += n; localStorage.setItem('lb_dstats', JSON.stringify(st)); } catch (e) { /* ignore */ } }
  var TTL = { chats: 15000, messages: 8000, info: 20000, profile: 300000, privacy: 300000, blocklist: 300000, 'history-status': 300000, group: 120000 };
  function fresh(u) {
    var m = /\/web\/([a-z-]+)$/.exec(u.pathname), name = m && m[1];
    if (!name) return Promise.resolve(null);
    if (name === 'presence') return Promise.resolve(jsonResponse({}));          // "online/typing" pings cost data for little value
    var ttl = TTL[name], cacheFirst = name === 'avatar' || name === 'media';
    if (!ttl && !cacheFirst) return Promise.resolve(null);
    return kvGet(key(u)).then(function (hit) {
      if (hit && (cacheFirst || Date.now() - hit.at < ttl)) {
        addStat('saved', hit.text.length);
        return decorate(u, hit.text).then(function (t) { return new Response(t, { status: 200, headers: { 'Content-Type': hit.type || 'application/json' } }); });
      }
      if (name === 'avatar') { var st = stats(); if (st.av >= 40) return jsonResponse({}); addStat('av', 1); }
      return null;
    });
  }
  window.LBSAVER = {
    on: saverOn,
    set: function (v) { try { localStorage.setItem('lb_datasaver', v ? '1' : '0'); } catch (e) { /* ignore */ } },
    stats: stats,
  };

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
      addStat('used', text.length);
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
    if (saving()) {
      if (/\/web\/messages$/.test(u.pathname) && u.searchParams.get('limit') === '100') { u.searchParams.set('limit', '40'); input = u.pathname + u.search; }
      return fresh(u).then(function (hit) { return hit || network(); });
    }
    return network();
    function network() { return withTimeout(nativeFetch(input, init), TIMEOUT).then(function (res) {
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
    }, useSaved); }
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
    if (QUIET.test(u.pathname) && /\/typing$/.test(u.pathname) && saving()) return Promise.resolve(jsonResponse({ ok: true }));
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


  /* ------------------------------------------------------------ Data Saver switch in Profile & settings */
  function kb(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function injectSaver() {
    var prof = document.getElementById('waProfile');
    if (!prof || prof.hidden || prof.querySelector('.lb-saver-row')) return;
    var head = prof.querySelector('.wa-prof-head');
    if (!head) return;
    var st = stats(), row = document.createElement('div');
    row.className = 'lb-saver-row';
    row.innerHTML = '<label><span><b>Data Saver</b><small>Keeps mobile data use low: smaller chat pages, saved copies reused, photos and media only when you tap. ' +
      'Only affects this app and our site. Turns itself off on Wi-Fi.</small></span><input type="checkbox" id="lbSaverChk"' + (saverOn() ? ' checked' : '') + '></label>' +
      '<p>Today: used ' + kb(st.used) + ' of app data, saved about ' + kb(st.saved) + '.</p>';
    head.insertAdjacentElement('afterend', row);
    row.querySelector('#lbSaverChk').onchange = function (e) { window.LBSAVER.set(e.target.checked); };
  }
  new MutationObserver(injectSaver).observe(document.documentElement, { childList: true, subtree: true });

  window.LBOFF = {
    isOffline: function () { return offline; },
    outbox: getOutbox,
    flush: flush,
    clear: kvClear,
    pendingFor: pendingFor,
  };
})();
