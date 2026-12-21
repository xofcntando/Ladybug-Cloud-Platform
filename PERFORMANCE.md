# Ladybug Cloud — Performance & Beta-Quality Pass (v1.4.0-beta.1)

A whole-app performance pass across the Express server, SPA loader, hot render
paths, CSS, service worker and beta-experience layer. No feature, route, API
endpoint, element ID, `data-*` attribute or `window.*` global was removed.

## Summary of optimizations

### 1. Frontend loading
- Added `public/js/lazy-load.js` (`window.LB_LAZY`) and converted the long tail
  of feature modules (`wa-*.js`, `parental.js`, `bizguard.js`, `lb-hub.js`,
  `lb-security.js`) into inert `type="text/x-lazy-module"` declarations in
  `public/index.html`.
- The router awaits `LB_LAZY.ensureForPath(path)` before rendering a route, so
  every module's original global (`window.WAAI`, `WALBL`, `LBPG`, `LBHUB`, …)
  is present when its screen opens.
- Small non-WhatsApp modules are idle-prefetched after first paint; the ~28
  WhatsApp console modules load only when `#/web` is opened.
- Core shell scripts (`theme`, `notify`, `app`, `appmode`, `pwa`, `beta`,
  `redesign`, etc.) keep their original load order.

### 2. Runtime speed (`public/js/app.js`, `public/js/aurora.js`)
- `api()` now caches brief GET responses in memory (2.5s TTL, invalidated on any
  mutation), adds `AbortController` request timeouts (20s), and avoids caching
  polled endpoints (`cache: false`).
- Polling loops (dashboard bots, live logs, support chat, status page) pause
  when the tab is hidden and skip unchanged log renders via a fingerprint.
- Dashboard bot actions and bulk selection use event delegation on `#botsGrid`
  instead of attaching listeners to every button/card.
- Live log and dashboard DOM updates are painted through `requestAnimationFrame`.
- Countdown tickers skip hidden tabs and only touch text when it changes.
- Aurora `api()` sends JSON bodies and has a 20s abort timeout; its 30s live
  refresh already checks visibility and route.
- Beta experience (`public/js/beta-experience.js`): marks `data-beta*`
  attributes immediately, defers ribbon/FAB/welcome DOM work to
  `requestIdleCallback` (with timeout fallback), removes the 400ms × 20
  `setInterval` probe in `stackFab`, and rAF-throttles its MutationObserver.
  `window.LB_BETA` API is unchanged.

### 3. CSS (`public/css/redesign.css`)
- Added `content-visibility: auto` + `contain-intrinsic-size` for heavy cards,
  rows and page sections so offscreen content skips layout/paint.
- Removed `backdrop-filter` from large glass surfaces (cards, panels, wallets,
  bot cards, ribbons) while keeping it on the nav, modals and palette overlay;
  reduced blur radius from 16px to 10px.
- Existing animations already use transform/opacity; reduced-motion fallback
  disables content-visibility too.

### 4. Service worker (`public/sw.js`)
- Cache version bumped `ladybug-v42-redesign` → `ladybug-v43-perf`.
- Images/fonts: cache-first with background fill.
- App shell CSS/JS/manifest: stale-while-revalidate (instant open, updates in
  background).
- Navigation/other GETs: network-first with cached fallback.
- Still precaches every shell file one-by-one (fault tolerant), never caches
  `/api/`, `/healthz` or `/download*`, and keeps notification-click handling.
- Added `/js/lazy-load.js` to the precache list.

### 5. Server (`app.js`, `lib/bots.js`)
- Explicit `compression` tuning (gzip, 1 KB threshold, level 6), skipping
  already-compressed `/download` payloads.
- Static asset headers: images `public, max-age=86400,
  stale-while-revalidate=604800`; CSS/JS/manifest `public, max-age=0,
  must-revalidate` with ETag/Last-Modified; fonts immutable.
- HTTP keep-alive tuned (`keepAliveTimeout=65s`, `headersTimeout=66s`,
  unlimited requests per socket).
- `/api/insights` caches each user's computed overview for 3 seconds
  (`X-LB-Cache: hit|miss`, capped at 500 entries); API contract unchanged.
- `lib/bots.js` log buffering stamps entries once per chunk and trims the ring
  buffer in a single pass, keeping per-bot log handling lighter.

## Changed / added files (relative to project root)
- `PERFORMANCE.md` (new)
- `app.js`
- `lib/bots.js`
- `public/index.html`
- `public/js/lazy-load.js` (new)
- `public/js/app.js`
- `public/js/aurora.js`
- `public/js/beta-experience.js`
- `public/js/lb-hub.js` (runs autoPrompt immediately when loaded after `load`)
- `public/sw.js`
- `public/css/redesign.css`

## Verification
- `node --check` passes on all changed/added JS files.
- Server boots (`node server.js`) and key routes return `200`: `/`, `/status`,
  `/api/status`, `/healthz`, `/css/redesign.css`, `/js/app.js`,
  `/js/lazy-load.js`, `/js/wa-features.js`, `/js/wa-ai.js`, `/sw.js`,
  `/manifest.webmanifest`.
- `/js/app.js` responds with `Content-Encoding: gzip`, ETag and
  `Cache-Control: public, max-age=0, must-revalidate`.
- Test suites: all static suites pass except 4 pre-existing assertions in
  `test/bot-commands.test.js` (unchanged bot command fixture files in
  `bots/ladybug`, not touched by this pass). Specifically passed:
  `wa-features` (57), `site-features` (71), `app-shell` (19),
  `chat-persistence` (12), `team`, `mail`, `wa-ai-flows`, `ai-autorespond`,
  `ai-media`, `ladybug-brain`, `wa-takeover`, `report-inbox` (59),
  `weekly-songs` (573), `plans-usage` (181), `app-plus` (31), `hub` (29),
  `chat-ledger` (18), `notify` (12), `security-audit` (132), `bizagent` (104),
  `insights` (32), `releases` (86), `panel-sync` (3), `storage-guard` (10),
  `disk-cleaner` (11), `leader` (11), `cookies` (16), `panel-boot` (9),
  `agent-smoke` (20).
