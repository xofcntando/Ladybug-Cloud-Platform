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

Test: `npm run test:panel` (runs a live round-trip when the three variables are set).
