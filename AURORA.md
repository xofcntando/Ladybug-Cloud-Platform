# 🌌 Aurora — the advanced UI and the Command Center

Aurora is the second design layer of Ladybug Cloud. It does not replace the
existing design system; it refines it and adds a new page on top.

| Piece | File | What it does |
| --- | --- | --- |
| Design layer | `public/css/aurora.css` | Glass surfaces, aurora backdrop, gradient primaries, motion, accent themes, density and reduced-motion modes, a `More` nav menu, and the whole `.os-*` component set |
| Command Center | `public/js/aurora.js` | The `#/command` page: health score, charts, alerts, fleet cards, activity feed, theme studio, quick actions, keyboard shortcuts |
| Insights engine | `lib/insights.js` | One read-only `GET /api/insights` call that folds uptime, usage, billing, crashes and activity into a single payload |
| Tests | `test/insights.test.js` | 32 checks: score maths, grade bands, series bucketing, alert ordering, and a hard guarantee that no session id ever leaves the module |

Load order matters: `aurora.css` is linked **after** `themes.css`, and
`aurora.js` is loaded **before** `app.js` so the router can find
`window.LBAURORA` on the first paint.

---

## 1. The Command Center (`#/command`)

One screen, three questions answered:

**Is my fleet healthy?** A 0–100 score with a letter grade, built from six
weighted factors:

| Factor | Weight | What it measures |
| --- | --- | --- |
| Uptime | 35 | Average 24-hour uptime across every bot that has samples |
| Bots online | 20 | Running ÷ total |
| Stability | 15 | Crashes in the last 24 hours (5 or more scores zero) |
| Sessions | 10 | Bots with a linked session id |
| Memory | 10 | Resident memory across the fleet, penalised above 200 MB |
| Security | 10 | Whether two-factor is on for the account |

A brand-new account is not punished for having no samples yet: the uptime
factor scores 0.7 and says *"Not sampled yet"* instead of dragging the account
to zero. Grades run `A+ ≥ 92`, `A ≥ 85`, `B ≥ 75`, `C ≥ 65`, `D ≥ 50`, else `E`.

**What changed?** Two hand-drawn canvas charts — no chart library, no CDN:

- a 24-hour aggregated uptime area chart with a 0–100 scale, where hours with no
  samples stay as gaps rather than being drawn as zero
- a 14-day activity bar chart, bucketed from the account's activity log

**What should I do next?** A prioritised alert list. Every alert has a stable id,
a severity (`critical` → `warn` → `info`), a plain-English explanation and a link
that goes straight to the screen that fixes it:

- a bot with no session id → *critical*, links to the dashboard
- a crashed bot, or one with a recorded error → *critical*
- a stopped bot → *warn*
- a bot above 400 MB resident → *warn*
- a running bot under 90 % uptime in 24 h → *warn*
- three or more crashes in a day → *critical*
- trial ending within three days, or coins under 20 → *warn*
- a usage meter at 85 % or more → *warn* (100 % escalates to *critical*)
- two-factor off → *info*

Below that: a fleet card per bot (status pill, uptime, restarts, memory, a
per-bot uptime bar), the latest activity entries, this month's usage meters, and
six quick actions.

### Fleet-wide actions

The fleet card header carries **Start all**, **Restart all**, **Stop all** and
**Export**. The first three reuse the existing `POST /api/bots/bulk` endpoint, so
they respect every permission and limit that already exists. **Export** downloads
the exact insights payload as JSON — useful when asking for support, and it can
never contain a session id because the payload never does.

**Live** in the header re-renders the page every 30 seconds, but only while the
tab is visible and the route is still `#/command`, so a forgotten tab cannot sit
there hammering the server.

---

## 2. Theme Studio

Three settings, saved in `localStorage` under `lb_aurora_prefs` and applied to
`<html>` before first paint on every page:

- **Accent** — six gradients. Sets `data-accent` on `<html>`, which remaps
  `--aur-accent`, `--aur-accent-2` and `--aur-accent-soft`.
- **Density** — `compact` or `comfort` (comfort raises the root font size and
  the button padding).
- **Motion** — `on` or `reduced`. Reduced collapses every animation and
  transition to 0.001 ms, which is stronger than `prefers-reduced-motion`
  because it is an explicit choice rather than an OS default.

Aurora deliberately keeps its **own** accent variables instead of reusing
`--brand`. The platform ships seasonal site themes (the Christmas theme makes
`--brand` red), and a red health ring would read as a warning. Buttons still
follow `--brand`, so a seasonal theme keeps control of the primary action colour
while the Command Center keeps its own identity.

---

## 3. Keyboard

| Keys | Action |
| --- | --- |
| `Ctrl` / `⌘` + `K` | Command palette (now includes *Command Center*) |
| `g` then `c` | Command Center |
| `g` then `d` | Dashboard |
| `g` then `w` | WhatsApp console |
| `g` then `p` | Plan & usage |
| `g` then `a` | Activity |
| `g` then `s` | Settings |
| `g` then `y` | Pay |
| `?` | List the shortcuts |

Shortcuts are ignored while typing in an input, textarea, select or any
contenteditable element, and while a modifier is held.

---

## 4. The API

```
GET /api/insights
```

Requires a session. Read-only. Never writes to the database, never spawns a
process, and never includes a session id, environment value or token.

```json
{
  "at": 1797328819389,
  "user":   { "username": "demo", "plan": "Free trial", "planKey": "free", "twoFactor": false },
  "health": { "score": 61, "grade": "D", "factors": [ { "id": "uptime", "label": "Uptime", "weight": 35, "score": 0.7, "note": "Not sampled yet" } ] },
  "totals": { "bots": 1, "running": 0, "stopped": 1, "avgUptime": null, "crashes24h": 0, "memMB": null, "commands": 0, "botLimit": 1 },
  "billing":{ "mode": "trial", "coins": 0, "trialEndsAt": 1797933616516, "canClaim": true },
  "usage":  { "month": "2026-12", "monthLabel": "December 2026", "meters": { "messages": { "used": 0, "cap": 2000, "pct": 0 } } },
  "fleet":  [ { "id": "2052258ac8741ccd9d", "name": "Ladybug Mini", "status": "stopped", "running": false, "uptime24": null, "restarts": 0 } ],
  "series": { "uptime": [ { "t": 1797242400000, "pct": null } ], "activity": [ { "t": 1797, "n": 0 } ] },
  "alerts": [ { "id": "stopped:2052258ac8741ccd9d", "severity": "warn", "title": "Ladybug Mini is stopped", "detail": "…", "href": "#/dashboard", "action": "Start bot" } ],
  "activity": [ { "t": 1797328777000, "type": "account", "title": "Signed in" } ]
}
```

A failure inside the engine returns `500` with
`{"error":"Could not build insights right now."}` rather than a partial payload,
so the page can show one honest error instead of a half-empty dashboard.

---

## 5. Accessibility and degradation

- Every new component is namespaced `.os-*`, so nothing collides with the
  existing `.card`, `.stat` or `.panel` classes.
- The health ring is decorative: the same number is in the DOM as text, and the
  factor bars carry their value as a number.
- Charts are canvas, but every chart has a text empty state, and the numbers
  behind them are repeated in the KPI row and the fleet cards.
- `backdrop-filter` is progressive: without support the surfaces fall back to
  their solid `rgba()` background.
- The nav `More` menu is a native `<details>` element — it works with the
  keyboard and with JavaScript disabled.
- `@media print` hides the backdrop, the nav and the sidebar, and stops cards
  from breaking across pages.

---

## 6. Tests

```bash
node test/insights.test.js     # 32 checks
npm test                       # whole suite, 23 suites
```

The suite asserts, among other things, that `JSON.stringify(overview(user))`
does not contain the session string of a bot on that account.
