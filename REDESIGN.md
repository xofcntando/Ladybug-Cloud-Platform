# Ladybug Cloud — Visual Redesign (2026)

A full visual refresh of the site and console into a clean, modern SaaS product UI.
Every existing feature, route, API endpoint, element ID, data attribute and JS hook
is unchanged. The redesign is delivered as a new final CSS layer plus a tiny additive
theme runtime, so the existing behaviour stays intact.

## Design direction

- **Dark-first** deep-ink palette (`#070810`) with indigo/violet brand and cyan accent.
- **Light mode support** via a persisted toggle in the top nav (`html[data-lb-theme="light"]`),
  applied before first paint with no flash.
- **Refined type scale** using Instrument Sans for display + UI and JetBrains Mono for
  console/code, with tighter tracking and balanced responsive sizes.
- **Spacing tokens** (`--sp-1` … `--sp-20`) and consistent radii/elevation.
- **Glass/card surfaces** with subtle borders, blur and hover lift; accessible contrast.
- **Micro-interactions**: button lift, card hover elevation, smooth theme switch,
  refined focus rings; respects `prefers-reduced-motion`.
- **Responsive down to mobile**: landing hero, pricing, bento grids, stats, auth,
  admin, Command Center and modals all reflow cleanly at 1080/960/720/420px.

## What changed

| Area | Change |
| --- | --- |
| `public/css/redesign.css` (new) | Full redesign layer loaded last: tokens, typography, nav, buttons, inputs, cards, tables, landing, auth, dashboard, admin, status, Aurora Command Center, beta layer, light mode, responsive, print. |
| `public/js/redesign.js` (new) | Additive theme runtime: dark/light toggle wiring, `localStorage` persistence (`lb_ui_theme`), meta theme-color sync, `window.LBUI` helper. |
| `public/index.html` | Links `redesign.css` last; loads `redesign.js`; early inline theme boot script; theme toggle button in nav; updated `theme-color` and `color-scheme`. |
| `public/sw.js` | Cache version bumped `ladybug-v41-beta` → `ladybug-v42-redesign`; precaches `redesign.css` and `redesign.js`. |
| `public/manifest.webmanifest` | Updated `background_color` / `theme_color` to `#070810`. |
| `desktop/offline.html`, `ios/www/index.html`, `android-whatsapp/app/assets/offline.html` | Offline/loading shells restyled to the new palette, glass card, hairline and typography; light-mode aware; external script removed. |
| `REDESIGN.md` (new) | This summary. |

## Preserved contracts

- All routes (`#/`, `#/login`, `#/register`, `#/dashboard`, `#/command`, `#/admin`,
  `#/status`, `#/web`, etc.) and API endpoints are untouched.
- All existing IDs, `data-*` attributes, class hooks and service-worker logic remain.
- Backend (`server.js`, `app.js`, `lib/*`) is unmodified.
- Seasonal themes (`js/theme.js`) and the beta experience layer still work on top of
  the new design tokens.

## Verification

- `node --check` passes on changed JS files.
- App boots with `node server.js`; `/`, `/status`, `/api/status`, `/css/redesign.css`,
  `/js/redesign.js`, `/sw.js` and `/manifest.webmanifest` all return `200`.
- Static suites `test/app-shell.test.js` (19), `test/insights.test.js` (32) and
  `test/app-plus.test.js` (31) pass.
