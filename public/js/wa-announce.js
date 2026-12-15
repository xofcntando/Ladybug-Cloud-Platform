/* Ladybug WhatsApp - Announcements + the "Ladybug AI" shortcut.
 * Announcements are posted by an admin and shown to every signed-in user inside the app, with a
 * notification, so no phone number is ever shown. Loaded before app.js; app.js calls WAANN.init(ctx). */
(function () {
  'use strict';
  var AI_NUMBER = '263779622401'; // Ladybug AI bot (songs, videos...). Public on purpose.
  var SEEN = 'lb_ann_seen';
  var C = null, timer = null;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var get = function (u, o) { return fetch(u, Object.assign({ credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } }, o || {})).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Failed'); return j; }); }); };
  var seen = function () { try { return Number(localStorage.getItem(SEEN) || 0); } catch (e) { return 0; } };
  var markSeen = function (ts) { try { localStorage.setItem(SEEN, String(ts)); } catch (e) { /* private mode */ } };
  var ago = function (ts) { var m = Math.max(0, Math.round((Date.now() - ts) / 60000)); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; var h = Math.round(m / 60); if (h < 24) return h + ' h ago'; return Math.round(h / 24) + ' d ago'; };

  function notify(a) {
    try {
      var o = { body: a.body.slice(0, 140), tag: 'lb-ann-' + a.id, icon: '/img/icon-192.png' };
      if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(function (r) { r.showNotification(a.title, o); }).catch(function () { new Notification(a.title, o); });
      else new Notification(a.title, o);
    } catch (e) { /* notifications blocked */ }
  }

  function badge(n) {
    var b = document.querySelector('[data-b="menu"]'); if (!b) return;
    var d = b.querySelector('.lb-ann-dot');
    if (!n) { if (d) d.remove(); return; }
    if (!d) { d = document.createElement('em'); d.className = 'lb-ann-dot'; b.appendChild(d); }
    d.textContent = n > 9 ? '9+' : String(n);
  }

  function poll(first) {
    get('/api/announcements').then(function (r) {
      var items = r.items || [], s = seen();
      var fresh = items.filter(function (a) { return a.ts > s; });
      badge(fresh.length);
      if (!first && fresh.length) { notify(fresh[0]); if (C && C.toast) C.toast('📢 ' + fresh[0].title); }
      if (first && !s && items.length) markSeen(items[0].ts - 1); // brand-new install: do not notify old posts
      window.__lbAnnCanPost = !!r.canPost;
    }).catch(function () { /* offline */ });
  }

  function open() {
    var app = document.getElementById('waApp'); if (!app) return;
    var old = document.getElementById('lbAnn'); if (old) old.remove();
    var el = document.createElement('div'); el.id = 'lbAnn'; el.className = 'wa-dialog-back';
    el.innerHTML = '<div class="wa-dialog"><h3>📢 Announcements</h3><div id="lbAnnBody" class="wa-fwd-list">Loading…</div><div class="wa-dialog-act"><button class="wa-btn ghost" data-x>Close</button></div></div>';
    el.onclick = function (e) { if (e.target === el || e.target.hasAttribute('data-x')) el.remove(); };
    app.appendChild(el);
    get('/api/announcements').then(function (r) {
      var items = r.items || [];
      if (items.length) markSeen(items[0].ts);
      badge(0);
      var post = r.canPost ? '<div class="lb-ann-post"><input id="lbAnnT" class="wa-dialog-input" maxlength="80" placeholder="Title"><textarea id="lbAnnM" rows="3" maxlength="1000" placeholder="Message to all users"></textarea><button class="wa-btn" id="lbAnnGo">Post to all users</button></div>' : '';
      document.getElementById('lbAnnBody').innerHTML = post + (items.map(function (a) {
        return '<div class="wa-starred"><small>' + esc(ago(a.ts)) + (r.canPost ? ' · <a href="#" data-del="' + esc(a.id) + '">delete</a>' : '') + '</small><div><b>' + esc(a.title) + '</b><br>' + esc(a.body).replace(/\n/g, '<br>') + '</div></div>';
      }).join('') || '<div class="chat-empty">No announcements yet.</div>');
      var go = document.getElementById('lbAnnGo');
      if (go) go.onclick = function () {
        var t = document.getElementById('lbAnnT').value, m = document.getElementById('lbAnnM').value;
        if (!confirm('Send this announcement to ALL users?')) return;
        get('/api/admin/announcements', { method: 'POST', body: JSON.stringify({ title: t, body: m }) }).then(function () { open(); }).catch(function (e) { alert(e.message); });
      };
      el.querySelectorAll('[data-del]').forEach(function (a) { a.onclick = function (ev) { ev.preventDefault(); get('/api/admin/announcements/' + a.getAttribute('data-del'), { method: 'DELETE' }).then(function () { open(); }); }; });
    }).catch(function (e) { document.getElementById('lbAnnBody').textContent = e.message; });
  }

  /* Ladybug AI: open a chat with the bot from the user's own linked number; if that is not possible, hand off to WhatsApp. */
  function openAI() {
    var jid = AI_NUMBER + '@s.whatsapp.net';
    var tryConsole = C && C.openChat && C.api && C.base ? C.api(C.base + '/lookup', { method: 'POST', body: { phone: AI_NUMBER } }).then(function (r) { if (!r.exists) throw new Error('x'); return C.loadChats ? C.loadChats() : null; }).then(function () { C.openChat(jid); }) : Promise.reject(new Error('no ctx'));
    tryConsole.catch(function () { window.open('https://wa.me/' + AI_NUMBER + '?text=' + encodeURIComponent('menu'), '_blank'); });
  }

  function init(ctx) {
    C = ctx; clearInterval(timer);
    poll(true); timer = setInterval(function () { poll(false); }, 60000);
  }
  window.WAANN = { init: init, open: open, openAI: openAI };
})();
