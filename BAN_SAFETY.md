# WhatsApp ban safety & Android compatibility

Ladybug Mini runs on Baileys, an **unofficial** WhatsApp Web client. WhatsApp does not
officially allow bots on personal accounts, so any automated number carries a ban risk.
This note explains what the bot does to reduce that risk and how to keep it safe.

## What was causing Android display / no-response problems

- **Ad-card watermark on every plain reply.** The Micro defaults shipped with a
  `contextInfo.externalAdReply` badge on every text bubble (and the cloud installer shim
  had `pmEnabled: true`). Several Android builds either hide the text behind the card or
  drop the bubble entirely. The default is now a plain `{ text }` payload: the Micro
  watermark is **off by default**, legacy default watermarks are migrated off, the badge
  style is forced to plain text, and the premium mark is off unless the owner explicitly
  enables it (`.micro mark on` / `.human mark on`).
- **Internal flags leaking to Baileys.** Menu cards used `__noSplit`; it is now stripped in
  the humanize wrapper, autopilot and the final `utils/safeSend.js` layer, together with any
  other `_`-prefixed key. Non-media `caption` and non-interactive `footer` fields are also
  removed.
- **Android/LID senders.** Baileys v7 addresses many Android accounts by `@lid`. The handler
  now resolves the sender from `participantAlt` / `remoteJidAlt` / `senderPn` and the
  `signalRepository.lidMapping` (plus session mapping files), so owner/admin/sudo checks and
  command prefixes work for LID senders. Replies still go to the original `remoteJid`.
- **Old Baileys release candidate.** `@whiskeysockets/baileys` was `^v7.0.0-rc.9`; it is now
  `^7.3.0`, with v7 socket options (`shouldIgnoreJid`, timeouts, keep-alive, retry delay) and
  explicit reconnect handling for 401 (logged out), 515 (restart required), 409/428/440.

## Outbound safety layer (`utils/safeSend.js`)

- Never sends to `@broadcast`, `status@broadcast` or `@newsletter`.
- Per-chat pacing: 1.2–2 s jittered minimum gap, 20 messages/minute cap per chat, queued so
  bursts stay ordered. Override with `SAFE_SEND_MIN_GAP_MS`, `SAFE_SEND_MAX_GAP_MS`,
  `SAFE_SEND_CHAT_MAX_PER_MIN`.
- Global cap: 60 messages/minute per bot (`SAFE_SEND_GLOBAL_MAX_PER_MIN`).
- Duplicate suppression: an identical reply to the same chat within 60 s is dropped
  (`SAFE_SEND_DUP_WINDOW_MS`).
- Logs a warning as daily outbound volume grows (`SAFE_SEND_DAILY_WARN_EVERY`, default 1000).
- `.broadcast` is owner-only, capped at 25 groups and paced 3–5 s apart with a ban-risk
  warning (`BROADCAST_MAX_RECIPIENTS`, `BROADCAST_MIN_GAP_MS`, `BROADCAST_MAX_GAP_MS`).

## Defaults that stay off

`autoBio`, `autoRead`, `autoTyping`, `autoReact`, `autoSticker`, `autostatus` and the
autopilot/AI auto-reply features default off. The bot does not start conversations or send
anything on its own; it only answers messages it receives.

## Practical guidance

- Use a dedicated number, not your personal WhatsApp number.
- Keep broadcasts and mass mentions rare; prefer smaller groups.
- Do not run multiple bot instances on the same session (`409 conflict`).
- Keep `@whiskeysockets/baileys` updated when WhatsApp changes the protocol.
- Watch Render logs for `[connection] closed code=...`: `401` means logged out (new
  `SESSION_ID` needed), `515` means restart required (auto-restarts), `409/428/440` back off.
- If the bot stops responding, check for `Error loading command`, `[safe-send]` warnings and
  connection close codes in the Render logs.
