# Panel storage (X Systems / Hydrodactyl / Pterodactyl)

Ladybug Cloud can keep its data on a server of a Pterodactyl-compatible panel, so a wiped
Render disk is refilled on boot. It runs alongside the optional MongoDB backup.

## What is stored (in `PANEL_DIR`, default `/ladybug`)

| File | Content | When it is written |
| --- | --- | --- |
| `db.json` | users, bots, coins, subscriptions | 5 s after every change |
| `sessions.json` | login sessions + cookie secret | every 2 min, only when changed |
| `bots/<botId>.zip` | WhatsApp session keys + bot data (no media) | every 2 min, only when changed |

On boot the newer `db.json` wins (local vs. panel), login sessions are restored when missing,
and a bot's keys come back only as a complete set when `creds.json` is missing locally.

## Setup

1. In the X Systems dashboard create a bot server (Node.js, smallest RAM). Do not start an app on it.
2. In the panel open **Account > API credentials** and create a client API key.
3. Set on Render: `PANEL_URL`, `PANEL_API_KEY`, `PANEL_SERVER_ID` (the 8 character id in the server URL).
4. Redeploy. `/api/admin/...` system status shows `panelBackup.ready: true`.

`PANEL_DAEMON` defaults to `wings` (route family `/api/client/servers/wings/<id>/files/...`).
Use `elytra` if the server runs the Elytra daemon.

## Limits and risks

- A bot server is not object storage. If the server is suspended or deleted (credits, ToS), the backup goes with it.
  Keep MongoDB (`MONGODB_URI`) as the primary store and treat the panel as a second copy.
- Upload limit is 100 MB per file; bot state is capped by `PANEL_STATE_MAX_MB` (default 40).
- Media is not mirrored to the panel.
- Rotate the API key in the panel and update `PANEL_API_KEY` on Render if it leaks.

## When the panel is slow, restarting or rate-limiting

A Pterodactyl/Hydrodactyl panel is a proxy in front of the Wings daemon, and the daemon
gets busy: `files/list` and `files/contents` regularly answer `500`, `502`, `504` or just
hang for a while. The backup must survive that, so:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PANEL_TIMEOUT_MS` | `45000` | per-request timeout; a hung request becomes a retryable failure |
| `PANEL_RETRIES` | `3` | attempts for a **read** that failed with a timeout / 408 / 429 / 5xx |
| `PANEL_RETRY_DELAYS` | `1500,5000,12000` | backoff between those attempts, in ms |
| `PANEL_LOOP_MS` | `120000` | background sync interval |
| `PANEL_FIRST_TICK_MS` | `15000` | delay before the first background attempt |

What changed and why:

- **Reads are retried with backoff, writes are not.** A retried write could duplicate an
  upload, so `put()` retries only its signed-URL POST once, then creates the folder and
  retries once more.
- **A failed boot restore no longer switches the backup off.** The old code left
  `ready:false` for the rest of the run after a single `504`, so the next redeploy had
  nothing to restore from. Now `restore()` never throws, records `attempts`, `lastError`
  and `lastErrorAt`, and the background loop keeps calling `restoreOnce()` until the panel
  answers - it logs `[panel] backup connected after retry` when it does.
- **A `5xx` on the listing is never read as "file missing".** Only a real `404` means the
  folder is not there yet; anything else throws, because pretending a file is missing
  would silently skip a restore.
- **A `401`/`403` fails fast.** A rotated or wrong API key is not retried three times; it
  shows up in `panelBackup.lastError` straight away.

`/api/admin/stats` exposes the whole picture:

```json
"panelBackup": { "enabled": true, "ready": true, "attempts": 0, "lastError": null,
                 "lastErrorAt": null, "lastRestoreAt": 1737000000000, "dir": "/ladybug" }
```

If `ready` is `false`, read `lastError`: `-> 401` is the API key, `-> 404` is
`PANEL_SERVER_ID` or `PANEL_DAEMON`, and `timeout after 45000ms` is the daemon being
overloaded (raise `PANEL_TIMEOUT_MS` or `PANEL_RETRIES`).

Tests: `npm run test:panel-sync` (offline checks plus a live round-trip when the three
variables are set) and `npm run test:panel-boot` (a fake panel that answers 504, 401 and
hangs, proving the boot recovers on its own).
