# Automatic disk cleaner

`lib/disk-cleaner.js` clears the disk on its own. On the panel the container gets a small,
hard disk quota (10 GB on `ladybugapi`), and when it fills every write starts failing with
`ENOSPC` — sessions stop saving, bots stop reconnecting, and the platform looks "down" when it
is really just out of space. The cleaner keeps that from happening without anyone watching.

It runs in two places:

1. **At boot** — `panel-start.js` runs one sweep before the platform loads, so every restart
   starts from a clean scratch state and the result is the first line in the panel console.
2. **On a timer** — `app.js` arms it, 20 seconds after boot and then every 30 minutes
   (`DISK_CLEAN_INTERVAL_MIN`).

## What a normal sweep removes

Stale scratch only: bot video/yt-dlp temp files and pairing folders in the OS temp dir (2h+),
per-bot temp folders (2h+), unfinished Drive uploads (1h+), session write temps, npm logs
(24h+), panel npm logs (24h+), panel scratch in `~/.tmp` (24h+), package caches older than
three days, and app log files older than seven days.

## What a deep sweep adds

A deep sweep runs when the disk is **>= 85% full** (`DISK_CLEAN_HIGH_PCT`), when **free space
drops under 512 MB** (`DISK_CLEAN_FREE_MB`, only on volumes larger than 2 GB so a tiny overlay
filesystem cannot trigger it constantly), or when an admin asks for one. It drops the scratch
window to 10 minutes and deletes the package caches outright:

- `~/.npm/_cacache` and `~/.npm-cache/_cacache` — the npm download caches
- `node_modules/.cache` and `bots/ladybug/node_modules/.cache`
- `~/.cache` and `~/.tmp`

All of these rebuild themselves; none of them are data.

## Never touched

`db.json`, login sessions, bot sessions and data, the chat ledger, and everything in a user's
Drive (`storage/u`). Those are real data, and the test suite asserts they survive both sweeps.

## Console output

```
[panel-start] disk auto-clear: 214.6 MB freed (37 item(s), deep sweep), 8% used, 9412 MB free
[disk] auto-clear armed: every 30 min, deep sweep at 85% used or under 512 MB free, boot sweep in 20s
[disk] sweep (timer): freed 0.0 MB, 0 item(s), disk 8% used, 9412 MB free
```

## Admin API

`GET /api/admin/disk` returns the status, the thresholds, the disk usage and the last run
(including a per-location breakdown of what was freed). `POST /api/admin/disk/clean` runs a
deep sweep immediately.

## Env

| Variable | Default | Meaning |
|---|---|---|
| `DISK_CLEAN` | on | `off` disables the cleaner entirely |
| `DISK_CLEAN_INTERVAL_MIN` | `30` | minutes between sweeps (minimum 5) |
| `DISK_CLEAN_HIGH_PCT` | `85` | used-percent that triggers a deep sweep |
| `DISK_CLEAN_FREE_MB` | `512` | free-MB floor that triggers a deep sweep |
| `DISK_CLEAN_BOOT` | `1` | sweep 20 s after boot (`0` to skip) |
| `DISK_CLEAN_QUIET` | off | `1` logs only when something was actually freed |

Tests: `npm run test:disk` (11 checks).
