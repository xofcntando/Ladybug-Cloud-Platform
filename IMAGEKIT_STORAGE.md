# ImageKit storage

Split of responsibilities:

| What | Where |
| --- | --- |
| users, bots, coins, subscriptions, login sessions, chat history/ledger | MongoDB (unchanged) |
| WhatsApp media (photos, voice notes, videos, documents) | ImageKit `<root>/wamedia/<botId>/` |
| Bot session keys + bot data backups (zip) | ImageKit `<root>/botstate/<botId>.zip` |
| Ladybug Drive files | ImageKit `<root>/drive/<userId>/<path>` |

## Setup

Set on the host (Render): `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_URL_ENDPOINT`
(from imagekit.io/dashboard/developer/api-keys). Optional: `IMAGEKIT_ROOT` (default `ladybug`),
`IMAGEKIT_MAX_FILE_MB` (Drive files above this stay local only, default 100), `DRIVE_SYNC_MS`.
Without the keys everything behaves as before (MongoDB GridFS for media/bot state, local disk for Drive).

## How it works

- `lib/imagekit.js` - small REST client (upload, download, list, delete). No SDK.
- `lib/persist.js` - a cloud layer picks ImageKit when configured, GridFS otherwise.
  Works even without MongoDB.
- `lib/drive-cloud.js` - Drive stays a normal folder tree on disk; uploads/renames/deletes are mirrored in the
  background, a 5 min reconcile uploads anything missing, and on boot every user's drive is refilled from ImageKit.
- `/healthz` shows `imagekit` status (`enabled`, counters, `lastError`).

Existing media that is only in MongoDB is not migrated automatically; it keeps working only while GridFS is
used. Files already present on the local disk are uploaded to ImageKit by the first sync pass.
