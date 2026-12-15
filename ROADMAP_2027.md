# 🚀 Roadmap 2027 — two admin-gated features

Two features ship in this codebase today but stay **locked for everyone** until an
admin activates them. That is the whole point: they are built, tested and deployed,
but nobody can use them — not even a Pro customer — until an admin says so.

| Feature | What it does | Ships |
|---|---|---|
| 🔮 **Aurora Forecast** | Predictive incident AI — scores every bot for the chance it goes down in the next 24h | 2027-01-15 |
| 🛠️ **Auto-Heal** | Self-healing runtime — crash-loop detection with backoff, then escalation | 2027-03-01 |

---

## The three states

Every feature is in exactly one state, and the state is global (not per-user):

| State | Who can use it | What they see |
|---|---|---|
| `locked` | nobody | the pitch, the bullets, a countdown to the release date. No data. |
| `demo` | any signed-in user | a **working demonstration** on their own real data, clearly labelled a simulation |
| `live` | any signed-in user | the same output, labelled live |

**Activating defaults to `demo`.** A feature never starts acting for real just
because somebody clicked "activate" — going live is a second, deliberate click.

---

## Admin control

Admins get a **Roadmap** tab in the admin panel (`#/admin` → Roadmap → 2027 releases).

Each card shows the current state, who activated it and when, and the full
activation history. Four actions:

- **Activate (demo)** — turns it on in demonstration mode
- **Activate live** — turns it on for real
- **Go live** / **Back to demo** — flips an active feature between modes
- **Deactivate** — locks it again; users immediately lose access

Every action is attributed to the admin's username and timestamped in a capped
20-entry history.

### API

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/releases` | signed in | public projection — safe for any user |
| `GET` | `/api/releases/forecast` | signed in, **403 while locked** | forecast data |
| `GET` | `/api/releases/autoheal` | signed in, **403 while locked** | Auto-Heal replay |
| `GET` | `/api/admin/releases` | **admin only** | full detail + history |
| `POST` | `/api/admin/releases/:id/activate` | **admin only** | `{ "demo": true \| false }` |
| `POST` | `/api/admin/releases/:id/deactivate` | **admin only** | locks it again |

The data endpoints return **403 while locked**, so the UI cannot be bypassed by
calling the API directly. The public projection deliberately omits `activatedBy`,
`activatedAt` and `history` — there is a test asserting none of those leak.

---

## 🔮 Aurora Forecast

Scores each bot 0–100 for the chance it falls over in the next 24 hours, and names
the signals that drove the score rather than just handing over a number.

**Five weighted signals:**

| Signal | What it looks for |
|---|---|
| **Uptime trend** | last 6h average vs the 18h before it. A collapse is the strongest early warning. |
| **Crash recency** | crashes in the last 24h, decayed by age so an old crash stops dominating |
| **Silent gaps** | hours where a bot was meant to be running but recorded no samples — usually means it died quietly |
| **Memory pressure** | average MB from the hourly resource buckets (paid API pass) |
| **Session age** | 3+ weeks without a reconnect; WhatsApp sessions rot |

**Bands:** `critical` ≥70, `high` ≥45, `moderate` ≥20, `low` below that.

Two deliberate design choices:

- **No data is not good news.** A bot with no samples gets `confidence: low` and a
  "No uptime samples yet" driver, never a clean bill of health.
- **A stopped bot is critical, not "at risk".** It is already down, so it is forced
  into the critical band with the action "Start it — it is offline right now."

Bots sort worst-first, so the fleet view answers "what breaks first".

---

## 🛠️ Auto-Heal

Replays a bot's real crash history through the recovery playbook and reports what
the engine **would have done**, step by step.

**The playbook:**

- up to **4 attempts** inside a loop window
- backoff of **1 → 5 → 15 → 45 minutes** instead of blind restarts
- 2+ crashes inside an hour is treated as a **loop**, not bad luck
- past the attempt cap it **escalates to the owner** rather than spinning forever
- if the bot comes back on its own before the backoff expires, the restart is
  **cancelled** — no point restarting something that already recovered

Each replay produces a timeline: `detect` → `restart` → `skip` / `escalate`, with
the reasoning attached to every step.

---

## Why the demo is trustworthy

Both features are **pure read-only projections**. The demo runs on the account's
real uptime buckets and real crash events, so the numbers are honest — but nothing
is started, stopped, restarted or written.

There are tests that assert exactly this: the bot array is serialised before and
after calling `forecast()` and `autoheal()`, and the two strings must be identical.
A bot that was `running` before the demo is still `running` after it.

The UI says so too — every demo panel opens with a banner:
> *Simulation — this is a projection from your real history. Nothing was started, stopped or restarted.*

---

## Files

| File | Role |
|---|---|
| `lib/releases.js` | the whole engine: catalog, gating, scoring, replay |
| `public/js/roadmap.js` | the `#/roadmap` page and both demo panels |
| `public/css/roadmap.css` | card, panel and admin styles |
| `test/releases.test.js` | 86 checks |
| `app.js` | 6 routes (3 user, 3 admin) |

---

## Tests

```bash
npm run test:releases
```

**86 checks, 0 failures.** Coverage:

- exactly two features, both dated 2027
- locked by default; `isEnabled` false; public view shows no data
- activation defaults to demo; live is explicit; deactivation re-locks
- `activatedBy` / `activatedAt` recorded; history grows and is attributed
- the two features are independent — turning one on leaves the other locked
- unknown feature id throws a 404
- public projection leaks no `activatedBy`, admin username or `history` key
- forecast: healthy scores 0, collapsing scores ≥34 with a named trend driver,
  stopped is critical, no-data is low confidence, crashes decay after 24h,
  risk is clamped to 0–100, memory reads from `res` buckets
- fleet view is scoped to the owner and sorts worst-first
- autoheal: idle does nothing, one crash = one restart, a loop escalates,
  restarts are capped, backoff steps are ordered, self-recovery cancels a restart
- demo performs no writes (before/after serialisation comparison)
- no payload ever contains a bot's `sessionId`
- countdown arithmetic across year boundaries and bad input

---

## Try it

1. Sign in as an admin (`Ntando`) → `#/admin` → **Roadmap** → **2027 releases**
2. Both start **Locked**. Click **Activate (demo)** on either.
3. Sign in as a normal user → `#/roadmap` → **▶ Open demonstration**

The demo account already has seeded uptime history with a 3-hour dip and one crash,
so the forecast shows a real risk score (~25, moderate) with the crash and the
uptime drift as named drivers, and Auto-Heal replays the crash as
`detect → restart → cancelled (recovered by itself)`.
