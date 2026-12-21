# Ladybug Bot Upgrade (v2.1)

This upgrade keeps every existing command working, fixes the four failing assertions in
`test/bot-commands.test.js`, improves hot-path performance and robustness, and adds a few
useful commands. The full project archive is `files/ladybug-cloud-upgraded.zip`.

## 1. Test fixes

`test/bot-commands.test.js` now passes all 193 assertions (previously 189 passed / 4 failed).

| Failing assertion | Fix |
| --- | --- |
| `.img` caption is signed | `utils/ladybugTheme.js` `signature()` now returns `— 🐞 Ladybug Mini` instead of an empty string. |
| `.reports feature` shows `FEATURE REPORTS` | `theme.header()` now uppercases the heading, so `theme.header('feature reports')` → `*FEATURE REPORTS*`. |
| `.define` shows `SERENDIPITY` | Same `theme.header()` fix. |
| `.wiki` shows `ZIMBABWE` | Same `theme.header()` fix. |

No test file was weakened or edited.

## 2. Performance and robustness

- **New `bots/ladybug/utils/jsonStore.js`**: short-TTL, mtime-checked JSON cache with
  write-through saves and cloned reads/writes. Removes repeated synchronous disk reads and
  full-file JSON parses from per-message paths.
- **`bots/ladybug/database.js`**: uses `jsonStore`, adds a 2-second per-group settings cache
  invalidated on `updateGroupSettings`, and avoids re-reading/re-writing `groups.json` on
  every message. Exposes `clearCache()`.
- **`bots/ladybug/utils/groupstats.js`**: in-memory stats cache with 750 ms debounced writes
  and `flush()` / `beforeExit` flush, instead of rewriting `groupStats.json` on every group
  message.
- **`bots/ladybug/utils/economy.js`**: cached JSON load/save via `jsonStore`; `linkJids()`
  only writes when aliases actually change; `tryAutoLevelUp()` returns early when there is
  no user record or no level-up to apply.
- **`bots/ladybug/utils/afk.js`, `pmblocker.js`, `autoread.js`, `runtimeConfig.js`**:
  cached reads with write-through saves; AFK/PM-blocker per-message checks no longer touch
  the disk. Data paths honour `BOT_DATA_DIR` where appropriate.
- **`bots/ladybug/utils/commandLoader.js`**: 30-second command registry cache,
  `invalidateCommandsCache()`, `clearCommandRequireCache()`, and new simple-mode commands.
- **`bots/ladybug/utils/customCommands.js`**: throttled file stat (750 ms) in the custom
  command lookup path.
- **`bots/ladybug/handler.js`**:
  - Removed per-message `delete require.cache[config]` + re-require; runtime overrides now
    refresh at most every 3 seconds without disk access per message.
  - Group settings fetched once per message (`msgGroupSettings`) and reused.
  - Auto-level-up checks throttled to once per sender per 15 seconds, bounded map.
  - LID mapping lookup uses one `readFileSync` instead of `existsSync` + read, cache bounded.
  - Added exported `reloadCommands()` used by `.reload` (previously missing).
- **`bots/ladybug/commands/general/translate.js`**: 5-minute / 200-entry translation cache,
  4,000-character input limit, exported helpers; `commands/utility/translate.js` delegates
  to it to avoid duplicate implementations.

## 3. New and upgraded commands

### New
- `commands/general/status.js` — `.status` / `.settings` / `.botstatus` / `.config`:
  bot overview and `.status group` current-chat toggle summary.
- `commands/ai/summarize.js` — `.summarize` / `.summary` / `.tldr` / `.brief`:
  AI summary of typed text or a replied message, with fallback and clear errors.
- `commands/general/download.js` — `.download` / `.dl` / `.downloader` / `.media`:
  detects YouTube/TikTok/Instagram/Facebook/X/Pinterest links and routes to the existing
  downloader command (`.song` with `audio`), or prints the downloader cheat-sheet.

### Upgraded
- `commands/general/ping.js` — keeps `🏓 Pong! <ms>` first line, adds verdict, event-loop
  lag, uptime and memory.
- `commands/general/uptime.js` — adds heap %, command count, prefix and Node version.
- `commands/ladybug/speed.js` — optional 2–5 sample count.
- `commands/general/help.js` — category browsing (`.help general`) and `.help search`.
- `commands/utility/remind.js` — persistent storage, IDs, `.remind list`, `.remind cancel
  [id]`, `.remind snooze <id> <time>`, `.remind clear`, restart rescheduling, 500-item cap.
- `commands/general/translate.js` — caching, length limit, clearer output.
- `commands/general/status.js` etc. added to `SIMPLE_COMMANDS`, plus documented commands
  (`id`, `poll`, `report`, `rate`, `diag`, `lbstatus`, `note`, `owner/reports`) so simple
  mode loads them.

### `.restart` — safe owner-only restart (follow-up upgrade)

- `bots/ladybug/commands/owner/restart.js` rewritten:
  - `ownerOnly: true` plus a second `extra.isOwner` guard in `execute()`.
  - Requires `.restart confirm` (aliases `.reboot`, `.restartserver`, `.restartbot`); a bare
    `.restart` only explains what will happen and how to confirm.
  - Hosted mode sends `{ type: 'wa', event: 'restart' }` to the parent process with a
    fallback clean exit; standalone mode exits with code 0 for the process manager.
  - Removed the old `pm2 restart all` shell call (it could restart unrelated processes) and
    the conflicting `reload` alias.
  - Logs the action and actor number only — no secrets, tokens or chat text.
- `lib/bots.js` handles the `restart` IPC event: logs it, writes an Activity feed entry and
  restarts only the requesting bot after a short delay.
- `test/restart-command.test.js` added (40 assertions) and wired into `npm test`.

## 4. Documentation

- `BOT_COMMANDS.md` updated with a v2.1 upgrades section covering every new/upgraded
  command and the performance/robustness changes; simple-mode notes updated for the shared
  signature and ping diagnostics.
- This `BOT_UPGRADE.md` added.

## 5. Changed / added files (relative to project root)

Added:
- `BOT_UPGRADE.md`
- `bots/ladybug/utils/jsonStore.js`
- `bots/ladybug/commands/general/status.js`
- `bots/ladybug/commands/general/download.js`
- `bots/ladybug/commands/ai/summarize.js`
- `test/restart-command.test.js`

Modified:
- `BOT_COMMANDS.md`
- `bots/ladybug/handler.js`
- `bots/ladybug/database.js`
- `bots/ladybug/utils/ladybugTheme.js`
- `bots/ladybug/utils/commandLoader.js`
- `bots/ladybug/utils/customCommands.js`
- `bots/ladybug/utils/economy.js`
- `bots/ladybug/utils/groupstats.js`
- `bots/ladybug/utils/afk.js`
- `bots/ladybug/utils/pmblocker.js`
- `bots/ladybug/utils/autoread.js`
- `bots/ladybug/utils/runtimeConfig.js`
- `bots/ladybug/commands/general/ping.js`
- `bots/ladybug/commands/general/uptime.js`
- `bots/ladybug/commands/general/help.js`
- `bots/ladybug/commands/general/translate.js`
- `bots/ladybug/commands/utility/translate.js`
- `bots/ladybug/commands/utility/remind.js`
- `bots/ladybug/commands/ladybug/speed.js`
- `bots/ladybug/commands/owner/restart.js`
- `lib/bots.js`
- `package.json`

## 6. Verification

- `node --check` passed on every changed/added JavaScript file.
- `node test/bot-commands.test.js` — **193 passed, 0 failed**.
- `node test/report-inbox.test.js` — **59 passed, 0 failed**.
- `node test/weekly-songs.test.js` — **573/573 passed**.
- `node test/ladybug-brain.test.js` — **240 passed, 0 failed**.
- `node test/wa-features.test.js` — **57 passed, 0 failed**.
- `node test/wa-ai-flows.test.js` — **99 passed, 0 failed**.
- `node test/ai-media.test.js` — **69 passed, 0 failed**.
- `node test/restart-command.test.js` — **40 passed, 0 failed**.
