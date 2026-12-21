/* Ladybug Cloud service worker: makes the site installable and keeps the whole app shell
   available offline so the installed app exposes every feature, not just a subset.

   Rules:
   - API calls are NEVER cached (always live data).
   - The shell is precached ONE URL AT A TIME, so a single missing/renamed file can never
     abort the whole install (the old code used addAll(), which is all-or-nothing).
   - Every page module in public/js is listed below; keep this list in sync with index.html.
*/
const VERSION = 'ladybug-v44-social';

const SHELL = [
  '/',
  '/css/style.css',
  '/css/console-pro.css',
  '/css/parental.css',
  '/css/themes.css',
  '/css/aurora.css',
  '/css/roadmap.css',
  '/css/waonly.css',
  '/css/beta.css',
  '/css/beta-experience.css',
  '/css/beta-wa.css',
  '/css/redesign.css',
  '/css/social-gate.css',
  '/js/waonly.js',
  '/js/waoffline.js',
  '/manifest.webmanifest',
  '/img/logo.png',
  '/img/logo-180.png',
  '/img/logo-tile.svg',
  '/img/logo-mark.svg',
  '/img/logo-maskable.svg',
  '/img/badge.svg',
  '/img/badge-96.png',
  '/img/favicon.png',
  '/img/wa-logo.svg',
  '/img/wa-logo-64.png',
  '/img/wa-logo-192.png',
  '/img/icon-192.png',
  '/img/icon-512.png',
  '/img/icon-maskable-512.png',
  // core
  '/js/theme.js',
  '/js/lazy-load.js',
  '/js/notify.js',
  '/js/terms.js',
  '/js/social-gate.js',
  '/js/app.js',
  '/js/parental.js',
  '/js/bizguard.js',
  '/js/pwa.js',
  '/js/beta-experience.js',
  '/js/redesign.js',
  '/js/appmode.js',
  '/js/appplus.js',
  '/js/activity.js',
  '/js/palette.js',
  '/js/aurora.js',
  '/js/roadmap.js',
  '/js/lb-security.js',
  // WhatsApp web console modules
  '/js/wa-extras.js',
  '/js/wa-accounts.js',
  '/js/wa-rich.js',
  '/js/wa-labels.js',
  '/js/wa-gallery.js',
  '/js/wa-contacts.js',
  '/js/wa-groups.js',
  '/js/wa-undo.js',
  '/js/wa-radar.js',
  '/js/wa-status.js',
  '/js/wa-channels.js',
  '/js/wa-auto.js',
  '/js/wa-digest.js',
  '/js/wa-crm.js',
  '/js/wa-translate.js',
  '/js/wa-pro.js',
  '/js/wa-ai.js',
  '/js/wa-flows.js',
  '/js/wa-ratings.js',
  '/js/wa-agent.js',
  '/js/wa-bizagent.js',
  '/js/wa-brain.js',
  '/js/wa-plans.js',
  '/js/lb-hub.js',
  '/js/wa-features.js',
  '/js/wa-snippets.js',
  '/js/wa-commands.js'
];

// Cache each shell URL on its own so one 404 cannot break the install.
function precache() {
  return caches.open(VERSION).then((cache) =>
    Promise.all(
      SHELL.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch((err) => {
          // Log but never fail the install: the runtime fetch handler will fill the gap.
          console.warn('[sw] skipped precache for', url, err && err.message);
        })
      )
    )
  );
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page can ask the worker to take over immediately after an update.
self.addEventListener('message', (e) => {
  if (e.data === 'skip-waiting' || (e.data && e.data.type === 'SKIP_WAITING')) self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return; // live data only
  if (url.pathname.startsWith('/download')) return; // the Android APK and its version file are never cached

  function put(req, res) {
    if (!res || !res.ok || res.type !== 'basic') return;
    const copy = res.clone();
    caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
  }

  // Pages: network first, fall back to the cached shell when offline
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/')));
    return;
  }

  const path = url.pathname;
  const isAsset = /\.(?:css|js|mjs|png|jpe?g|svg|webp|ico|woff2?)$/.test(path) || path === '/manifest.webmanifest';
  const isImmutable = path.startsWith('/img/');

  // Images and fonts are effectively immutable per deploy: cache-first.
  if (isImmutable) {
    e.respondWith(
      caches.match(req).then((hit) =>
        hit || fetch(req).then((res) => { put(req, res); return res; }).catch(() => hit || caches.match('/'))
      )
    );
    return;
  }

  // App shell CSS/JS: stale-while-revalidate so the UI opens instantly and
  // picks up the next deploy in the background.
  if (isAsset) {
    e.respondWith(
      caches.match(req).then((hit) => {
        const net = fetch(req)
          .then((res) => { put(req, res); return res; })
          .catch(() => null);
        if (hit) return hit;
        return net.then((res) => res || caches.match('/'));
      })
    );
    return;
  }

  // Everything else same-origin: network first, cache as fallback.
  e.respondWith(
    fetch(req)
      .then((res) => { put(req, res); return res; })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('/')))
  );
});

// Tapping a notification: Command Center alerts open the bot's console; WhatsApp message notifications
// open that exact chat. "Mark as read" works without opening the app at all.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  const botId = data.botId;
  const jid = data.jid;
  if (e.action === 'read' && botId && jid) {
    e.waitUntil(
      fetch('/api/bots/' + encodeURIComponent(botId) + '/web/read', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jid })
      }).catch(() => {})
    );
    return;
  }
  const target = botId
    ? '/?app=1#/web?bot=' + encodeURIComponent(botId) + (jid ? '&chat=' + encodeURIComponent(jid) : '')
    : '/?app=1#/dashboard';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          // The page is already open: tell it which chat to show instead of reloading it.
          if (jid) { try { c.postMessage({ type: 'lb-open-chat', botId, jid }); } catch (err) { /* ignore */ } }
          else if (c.navigate) c.navigate(target).catch(() => {});
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
