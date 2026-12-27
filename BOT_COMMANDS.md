# 🐞 Ladybug Mini — simple mode

Ladybug Mini ships with the **full command library** loaded, so `.menu` shows every command in the bot.

- `.menu` lists every category and every loaded command (210 commands in 15 sections); `.menu all` is the compact index, `.menu <section>` one section, `.menu search <term>` finds a command.
- All commands in `bots/ladybug/commands/` are loaded: general, group admin, media and downloaders, AI, stickers and textmakers, games, fun, economy, anime, info, owner settings and more.
- Want a lighter bot that loads only the everyday commands (music and video downloads, AI chat and pictures, stickers, text to voice, translate, weather, calc, reminders, group admin tools, owner settings)? Set `LADYBUG_SIMPLE=1` in the bot's environment variables and restart.
- Every reply uses one plain style: a bold title and `label: value` lines. No boxes, no frames, no link-preview brand card (`LADYBUG_BRAND=1` brings the card back). Shared themed replies end with a short `— 🐞 Ladybug Mini` signature.
- Replies are plain: `.ping` starts with `🏓 Pong! 3ms` and adds live event-loop, uptime and memory diagnostics.
- The "Sent by Ladybug Mini" premium watermark is off by default (`.micro mark on` turns it back on).

The reference below still documents each command in the full library.

---

# 🐞 Ladybug Mini — chat commands

Everything below runs inside WhatsApp. The default prefix is `.` and the owner can change
it with `.setprefix`. Commands work the same in a group and in a direct chat unless the
table says otherwise.

## 🎨 `.img` — draw a picture from words

```
.img a ladybug on a green leaf, macro photo
.img a neon city at night --wide
.img a sticker of a smiling bee --square --seed=7
```

Aliases: `.image` `.imagine` `.draw` `.art` `.pic` `.gen` `.magic` `.aiimage` `.generate`

| Flag | What it does |
| --- | --- |
| `--square` | 1:1, 1024×1024 (default) |
| `--wide` | 16:9, 1344×768 |
| `--tall` | 9:16, 768×1344 |
| `--seed=N` | repeat the same picture |
| `--nologo` | ask the provider to drop its watermark |

The bot paints a placeholder, replaces it with the finished picture, and reacts ✅ when it
lands (❌ if every provider failed). Prompts are capped at 900 characters and downloads at
8 MB, and the bytes are checked by magic number — an HTML error page is never sent to a
chat as if it were a photo.

### Where the pictures come from

`.img` walks a short chain and stops at the first success:

1. **Your own endpoint** — set these on the bot's environment and nothing leaves your server:

   ```
   LADYBUG_IMG_URL=https://api.openai.com/v1/images/generations
   LADYBUG_IMG_KEY=sk-...
   LADYBUG_IMG_MODEL=dall-e-3
   ```

   Any OpenAI-compatible `/images/generations` endpoint works. A plain GET endpoint works
   too: `LADYBUG_IMG_URL=https://your-host/gen?prompt={prompt}&w={width}` (`{prompt}`,
   `{width}` and `{height}` are filled in).

2. **Pollinations** — key-free, no signup, so `.img` works out of the box. Anonymous
   callers get one image every 45 seconds per IP, so the command waits and retries once
   when it is asked to. On a shared hosting IP that wait is common; a free token from
   pollinations.ai, set as `LADYBUG_IMG_KEY` **without** `LADYBUG_IMG_URL`, removes the
   queue and the small credit watermark.

3. **PrinceTech Flux** — the endpoint the old `.imagine` used, kept as a last resort.

`LADYBUG_IMG_FREE=0` forbids the public services entirely: with no `LADYBUG_IMG_URL` the
command then answers that image generation is switched off. That is the setting to use if
your customers' prompts must never touch a third party.

## 🎧 `.shazam` — name that song

```
.shazam                      # reply to a voice note, audio or video
.shazam 30                   # listen from second 30 of the clip
.shazam https://site/clip.mp3
.shazam status               # is the Shazam service configured?
```

Aliases: `.whatsong` `.findsong` `.identify` `.songid` `.recognize`

The bot trims the clip to 20 seconds, sends it to the Ladybug API
(`POST /v1/shazam/recognize` on `lbapi.ntando.bbroot.com`) and replies with the title, artist,
album, genre, release year and Shazam / Spotify / Apple Music links, plus the cover art.
Files over 50 MB are refused. Set these on the bot's environment:

```
LB_API_KEY=...                         # required (X-API-Key)
LB_API_URL=https://lbapi.ntando.bbroot.com     # optional, this is the default
```

## 🤖 `.chatgpt` — ask GPT-4o

```
.chatgpt what is a ladybug's lifespan?
.chatgpt --web who won the last F1 race?     # live web access
.chatgpt --model=gpt-4o-mini write a haiku
```

Reply to any message with `.chatgpt <question>` to ask about that message.
Aliases: `.gpt` `.gpt4` `.gpt4o` `.openai`. (`.ai` and `.ask` still use the older provider.)
Uses `POST /v1/chatgpt42/chat`; if the Ladybug API is out of quota the bot falls back to the older provider.

## 📝 `.lyrics` — song lyrics (Genius)

```
.lyrics Blinding Lights The Weeknd
```

Sends the cover art, album and release date, then the full lyrics in chunks. Uses
`GET /v1/genius/lyrics`, with the older providers as fallback.

## 🔎 `.yts` — search YouTube

```
.yts lofi hip hop        # top 5
.yts 10 lofi hip hop     # up to 10
```

Aliases: `.ytsearch` `.youtubesearch` `.yt`. Shows title, duration, views and link for each
result; download with `.song <link>` or `.video <link>`. Uses `GET /v1/yt/search`.

## 🐞 `.bug` — report something broken

```
.bug .sticker crashes when the video is over 2 minutes
```
…or reply to the message that broke and send `.bug` on its own — the quoted text is
captured for you.

Aliases: `.reportbug` `.report` `.issue` `.broken`

The customer gets a reference like `BUG-3F2A`, and the report goes two places: a JSON file
next to the bot's data (`reports.json`) and the platform, where it appears in the owner's
Activity feed. The owner can also read it in chat with `.reports`.

## 💡 `.feature` — ask for something new

```
.feature a reminder command that pings me at 8am
```

Aliases: `.suggest` `.idea` `.request` `.featurerequest` `.wish` — references are tagged
`REQ-…`.

## 💬 `.feedback` — say how it is going

```
.feedback the new img command is fast
```

Alias: `.review` — references are tagged `FBK-…`. (`.rate` is now its own command, below.)

## ⭐ `.rate` — rate us from 1 to 5 stars

```
.rate 5
.rate 4 fast replies, but the menu is long
.rate ⭐⭐⭐⭐⭐ love it
.rate great bot 5
```

Aliases: `.rateus` `.rating` `.stars`

What happens when someone rates:

1. The rating is stored as kind `rating` with a reference `RTG-…`, in the bot's `reports.json` and in the
   owner's platform inbox, and shows up in the web console Activity feed as *Rating 4/5*.
2. The owner gets a WhatsApp message straight away (`New rating RTG-…`, stars, who, where, comment), so a
   1-star rating is seen the minute it happens.
3. The bot **answers the person automatically**, based on the score. 5 stars: thanks. 4 stars: thanks plus
   "tell me what would make it a 5". 3 stars: asks what to change. 1-2 stars: apologises and points to
   `.feedback` / `.bug` so the owner can follow up.
4. The reply shows the running average, e.g. `3.5/5 from 2`.

Optional: set `LADYBUG_REVIEW_URL` on the bot (a Google Maps / Facebook / Trustpilot review link) and 4-5 star
raters are also invited to leave a public review. Low scores never get the link.

`.rate` with no score explains how it works and shows the current average. One person can rate once
every 30 seconds. The owner reads results with `.reports rating`; the inbox header also shows the average.

## 📥 `.reports` — the owner's inbox (owner only)

```
.reports                 # everything, newest first
.reports bug             # only bugs
.reports feature         # only requests
.reports rating          # only star ratings
.reports clear           # empty the inbox
.reports clear bug       # empty one kind
```

Aliases: `.bugs` `.requests` `.inbox`. Shows counts per kind, the reference, the text, who
sent it and from which group.

## 🧭 `.help` — the manual the menu promised

```
.help            # the full menu
.help img        # one command: description, usage, aliases, who may use it
```

Aliases: `.h` `.howto`. A typo gets a suggestion (`.help stikcer` → “Did you mean
`.sticker`?”).

## 📊 `.poll` — a real WhatsApp poll

```
.poll Pizza or burgers | Pizza | Burgers | Tacos
```

Aliases: `.vote` `.survey`. Up to 12 options, one choice per person. The part before the
first `|` is the question.

## 📖 `.define` — dictionary lookup

```
.define serendipity
```

Aliases: `.dict` `.meaning` `.dictionary`. Definitions come from Wiktionary, so they are
free, key-less and reachable from a plain server. Up to three senses with part of speech
and an example.

## 🌍 `.wiki` — a Wikipedia summary

```
.wiki Coccinellidae
```

Aliases: `.wikipedia` `.wik`. Handles ambiguous titles by saying so, and links the article
for the full read.

## 🪪 `.id` — the identifiers you need for support

```
.id
```

Aliases: `.jid` `.chatid` `.whoami`. Prints the chat JID, the chat type, your own JID and
number, the group name and member count, and the participant of the message you replied
to. This is what to paste when asking for help with a group.

## 🎵 `.weekly` — one song a week

```
.weekly                 this week's pick
.weekly love            this week's pick from the love list
.weekly zim             Zimbabwe 🇿🇼 — sungura, chimurenga, Zimdancehall
.weekly next            what lands next Monday
.weekly all             the eight categories
.weekly on              post a new song here every week
.weekly off             stop the weekly drop
.weekly status          who is following (owner)
.weekly send            deliver this week's song now (owner)
```

Aliases: `.songoftheweek` `.weeklysong` `.drop` `.sotw`

Eight categories ship with the bot — **love**, **zim**, **gospel**, **amapiano**, **afro**,
**reggae**, **hiphop**, **oldies** — each with a dozen real, well-known recordings and one
line about why it is worth four minutes. Nothing to configure: no API key, no playlist, no
cron entry.

The pick is driven by the **ISO week number**, so it is the same all week, it survives a
restart, and it moves on by itself every Monday. A call with no category rotates the
category too, so a chat that never passes an argument still gets variety instead of twelve
love songs in a row. Inside a category the list advances one song per week, with a
per-category offset so the eight lists do not all turn over together.

What arrives is a card: title, artist, year, the reason, and two search links (YouTube and
Spotify). Audio is deliberately not attached — `.song <title>` already downloads it, and a
weekly broadcast that depended on eight third-party download APIs would fail half the time.

`.weekly on` is what makes it *weekly*. The bot keeps a small subscriber list in
`weekly-songs.json` next to its data, and a timer started when the socket opens posts the
new pick to every chat that has not had it yet. A chat is marked as served per week, so a
restart cannot double-post; a chat that fails is retried on the next pass and reported in
`.weekly status`. In a group only an admin (or the owner) can switch it on or off.

The timer is started from `index.js` on `connection.open`, checks every 20 minutes, and
only acts while the socket is open. It never keeps the process alive on its own.

## 🐞 `.ladybugfact` — the old `.bug`

The random ladybug fact that used to live at `.bug` is now `.ladybugfact`
(aliases `.bugfact` `.ladybugfacts` `.fact`), so `.bug` could become the report command.

## 🚀 v2.1 upgrades — new and improved commands

### 🔁 `.restart` — safely restart the bot (owner only)

```
.restart            # shows what will happen and asks for confirmation
.restart confirm    # restarts now
```

Aliases: `.reboot` `.restartserver` `.restartbot` (the old `.reload` alias was removed so it
no longer shadows the hot-reload `.reload` command). Only the bot owner may use it: the
handler's `ownerOnly` gate runs first, and the command checks `extra.isOwner` again as a
second guard. Non-owners are refused without touching the process.

A bare `.restart` never restarts anything — it replies with the current mode (hosted or
standalone) and the exact confirmation command. `.restart confirm` replies first, then:

- **Hosted on Ladybug Cloud** — sends the parent host an IPC message
  `{ type: 'wa', event: 'restart' }`. `lib/bots.js` restarts only this bot (not every bot on
  the host), logs the request and records it in the owner's Activity feed. If an older host
  does not handle the message, a 5-second fallback exits cleanly with code 0 so the
  supervisor's auto-restart revives the bot.
- **Standalone** — flushes state and exits with code 0 after a short delay so PM2, nodemon,
  systemd, Render or a panel can start it again. It never runs `pm2 restart all` or any
  other shell command, so unrelated processes are safe.

The command logs only the action and actor number, never tokens, session keys or message
content.

### 🧭 `.status` / `.settings` — current bot and group state

```
.status                 # bot overview: prefix, mode, uptime, commands, memory
.status group           # this group's antilink, welcome, chatbot, autosticker toggles
.settings               # alias of .status
```

Aliases: `.settings` `.botstatus` `.config`. Read-only, fast (uses the cached command
registry and cached group settings) and works in both simple and full mode.

### 📝 `.summarize` — shorten long text or a replied message

```
.summarize <long text>
.summarize              # reply to a message to summarize it
```

Aliases: `.summary` `.tldr` `.brief`. Uses the Ladybug API chat endpoint with the older AI
provider as fallback, caps input at 6,000 characters and returns 3–5 short bullet points in
the same language. Fails cleanly with a readable message when both providers are down.

### 📥 `.download` — one entry point for the media downloaders

```
.download https://youtu.be/...          # routes to .video
.download https://youtu.be/... audio    # routes to .song
.download https://tiktok.com/...        # routes to .tiktok
.download                                # shows the downloader cheat-sheet
```

Aliases: `.dl` `.downloader` `.media`. Detects YouTube, TikTok, Instagram, Facebook,
X/Twitter and Pinterest links and delegates to the existing downloader command; unknown
links get a clear supported-services message instead of a silent failure.

### ⏰ `.remind` — persistent reminders with snooze

```
.remind 10m drink water
.remind 1h call mom
.remind list
.remind snooze 3 10m
.remind cancel 3
.remind cancel            # cancel all in this chat
.remind clear             # same as cancel all
```

Reminders are saved to `$BOT_DATA_DIR/reminders.json` (falling back to `database/`), capped
at 500 entries and rescheduled after a restart when a live socket is available. Overdue
reminders are delivered as soon as the next command binds a socket.

### 🏓 `.ping`, `.uptime`, `.speed`, `.diag` — richer diagnostics

- `.ping` keeps the one-line `🏓 Pong! <ms>` reply and now also reports the event-loop lag,
  uptime and memory, with the latency verdict.
- `.uptime` now includes heap percentage, loaded command count, prefix and Node version in
  addition to the existing health bar and mood.
- `.speed` accepts an optional sample count (2–5, default 3) and still shows average,
  fastest, slowest, jitter and stability.
- `.diag` / `.health` / `.doctor` uses the cached command registry, so repeated health
  checks no longer rescan every command folder.

### 🌐 `.translate` — faster and safer

Short in-memory cache (5 minutes, 200 entries) for repeated phrases, a 4,000-character input
cap and provider fallback (Google → MyMemory → Siputzx → Dreaded) with clear errors. The
legacy `commands/utility/translate.js` is now a thin wrapper around the rich
`commands/general/translate.js` implementation so both load orders behave identically.

### 🧭 `.help` — categories and search

`.help <command>` is unchanged. `.help <category>` (for example `.help general` or
`.help admin`) lists every command in that category, and `.help search` jumps to
`.menu search <term>`. Typos still get a "Did you mean" suggestion.

### ⚡ Performance and robustness under the hood

- `utils/jsonStore.js` adds a short-TTL, mtime-checked JSON cache with write-through saves.
  It backs group settings, economy, AFK, PM blocker, runtime config, group stats and
  reminders, removing synchronous read+parse from the per-message hot path.
- `database.js` caches each group's settings for 2 seconds (invalidated on update) so a
  single group message no longer reads/writes `groups.json` several times.
- `groupstats.js` keeps stats in memory and debounces writes (750 ms) instead of rewriting
  the whole file for every group message.
- `handler.js` no longer deletes and re-requires `config.js` on every message; runtime
  overrides are refreshed at most every 3 seconds, auto-level checks are throttled per
  sender (15 s), LID mapping lookups avoid the extra `existsSync` call, and the command
  registry is cached by `commandLoader.js` for 30 seconds. `.reload` now calls the exported
  `reloadCommands()` to invalidate caches and rescan command files.
- Every new and upgraded command wraps its work in try/catch and replies with a clear
  `❌ … failed: <reason>` message rather than letting an exception escape.
- `commands/general/translate.js`, `ai/summarize.js`, `general/status.js`,
  `general/download.js`, `general/id.js`, `general/poll.js`, `general/report.js`,
  `general/rate.js`, `general/diag.js`, `general/lbstatus.js`, `utility/note.js` and
  `owner/reports.js` are loaded in simple mode as well, so the documented commands work
  without `LADYBUG_FULL=1`.

## For developers

Each command is a file under `bots/ladybug/commands/<category>/` exporting
`{ name, aliases, category, description, usage, ownerOnly?, adminOnly?, execute }` — or an
array of them, which is how `.bug`, `.feature` and `.feedback` share one file. Replies are
built with `utils/ladybugTheme.js` so every box has the same frame, icons and signature.

The image chain lives in `bots/ladybug/utils/imageGen.js` (`generate`, `parseArgs`,
`pollinationsUrl`, `customUrl`, `sniffImage`, `retryAfterMs`). The report store lives in
`bots/ladybug/utils/reports.js` and is mirrored on the platform by `lib/wa-book.js`
(`addReport`, `reportsView`, `markReport`, `clearReports`); `lib/bots.js` turns the
`{type:'wa', event:'report'}` IPC message into an activity-feed entry.

The weekly song drop lives in `bots/ladybug/utils/weeklySongs.js` (`pick`, `card`,
`subscribe`, `due`, `deliver`, `start`) and is mirrored on the platform by
`lib/bot-shims/weeklySongs.js`; `lib/installer.js` copies it into every bot and re-applies
the `index.js` start hook after an upstream download.

Tests: `node test/bot-commands.test.js`, `node test/report-inbox.test.js` and
`node test/weekly-songs.test.js`, all part of `npm test`.

## 👑 Permanent owners

`263779622401`, `263771629199` and `263778632104` are permanent owners of every bot on this platform. It is added to `ownerNumber` in
`bots/ladybug/config.js` whatever `OWNER_NUMBER` is set to, and a runtime override or an upstream update
cannot remove them. The linked WhatsApp account is still an owner too, and any numbers in `OWNER_NUMBER` are
added on top. To change the permanent list, edit `lib/bot-shims/permanent-owners.snippet.txt`; the installer
re-applies it to `config.js` after every install and update.

## 🎁 `.gift` — send coins, items and cards

Gifting moves value between two members of the same chat and records every transfer, so
the economy stays honest and the history is visible afterwards.

```
.gift @user 500          send 500 coins
.gift @user 2.5k         k / m / b / t suffixes work
.gift @user all          empty your wallet into theirs
.gift @user pizza        send a shop item you already own
.gifts                   the full catalogue
.giftcard @user Happy birthday!   a 1024×512 greeting card image
.giftbox                 what you sent and received here
```

Aliases: `.sendgift` `.give` `.giftcoins` for `.gift`; `.giftshop` `.giftlist`
`.giftcatalog` for `.gifts`; `.giftmsg` `.greetcard` `.giftnote` for `.giftcard`;
`.mygifts` `.giftlog` `.gifthistory` for `.giftbox`.

You can reply to a message instead of mentioning someone — the quoted author becomes the
recipient. Amounts accept `1k`, `2.5m`, `3b`, `1t`, `all` and plain numbers with commas.
The ceiling is 1 trillion coins per gift, the same as the bomb table, and self-gifting is
refused.

Coins go through `utils/economy.js` `transfer()`, so `.balance`, `.daily`, `.bet` and
`.pay` all see the same wallet. Items are moved between the two users' `inventory` maps:
one is removed from the sender and added to the receiver, and the sender is told how many
are left. If they own none, the reply points at `.buy <item>`.

`.giftcard` asks the Ladybug API (`https://lbapi.ntando.bbroot.com`, `X-API-Key` from
`LB_API_KEY`) for `/v1/cards/quote` with the message as the quote and the sender's name as
the author, and uses the recipient's profile picture as the card art when one is
available. If the API is unreachable or returns something that is not an image, the card
is sent as formatted text instead, so the gift never silently disappears.

The ledger lives in `database/gifts.json`, keyed by chat and capped at the last 40 entries
per chat. `.giftbox` reads it to show sent and received totals plus the most recent six of
each.

`.gift` and `.gifts` used to be aliases of the festive `.giftidea` command; those aliases
now belong to the gifting system and `.giftidea` keeps `.giftideas`.

## 📖 `.bible` — read scripture

The Bible reader talks to the Ladybug API's own Bible suite, so there is no third-party key
to configure and no extra quota to watch. It is served by `https://lbapi.ntando.bbroot.com` under
`/v1/bible` and `/v1/studybible`, which front the NIV text and a KJV study Bible.

```
.bible                   a random verse
.bible john 3:16         one verse
.bible ps 23             a whole chapter
.bible 1 cor 13:4-7      a range of verses
.bible daily             the study Bible's verse of the day
.bible search love       full-text search
.bible books             the 66-book index
```

Aliases: `.verse` `.scripture` `.bibleverse` for `.bible`; `.random` `.today` for the
random and daily views; `.find` for search; `.list` for the book index.

The reference parser is deliberately forgiving. Book names are matched case-insensitively
and may be abbreviated, so `ps`, `jn`, `1 cor` and `song of solomon` all resolve. The
chapter number is required, the verse is optional, and a range is written with a hyphen or
an en dash. `3 john 1` and `1john 4:8` both parse as the third epistle of John, because the
leading numeral is captured as part of the book name rather than as a chapter. Anything
that does not look like a reference is rejected cleanly instead of being sent to the API.

A single verse and a whole chapter go through the same endpoint, `/v1/bible/verse` and
`/v1/bible/chapter` respectively, and the response carries a `verses` array with one entry
per verse, so a range renders as a numbered list while a single verse renders as one
paragraph. Chapters longer than thirty verses are truncated with a note pointing at the
reference so the message never exceeds the WhatsApp text limit. `renderText` in
`utils/ladybugApi.js` caps output at 3,800 characters and appends an ellipsis when the
content is longer, which keeps long chapters and search results from being rejected by the
gateway.

The search command hits `/v1/studybible/search`, which returns the total hit count plus the
first page of matches; the bot prints the count and the first few references so the user
knows the query worked even when there are hundreds of results. The daily reading comes
from `/v1/studybible/daily` and includes the study note when the API supplies one.

## 🐞 `.autobio` — the line under the bot's name

WhatsApp gives every account a short "about" line, capped at 139 characters. `.autobio`
turns that line into a rotating billboard: it keeps a pool of phrases and advances to the
next one on a timer, so the profile quietly advertises a different feature every few hours
without anyone touching the phone.

```
.autobio                 current state, pool and timer
.autobio status          same as bare .autobio
.autobio Type .menu      set the line right now
.autobio add .bible      add a phrase to the pool
.autobio list            the pool, with the live line marked
.autobio del 3           remove the third phrase
.autobio on              start rotating
.autobio off             stop, keeping the current line
.autobio every 30        rotate every 30 minutes
.autobio next            advance immediately
.autobio reset           restore the fifteen default phrases
.autobio clear           empty the pool
```

Aliases: `.setbio` `.botbio` for `.autobio`.

State lives in `database/autobio.json` as `{ enabled, pool, intervalMinutes, lastIndex,
lastAt }`. The engine is `utils/autobio.js`, which exports `load`, `save`, `next`, `apply`,
`tick`, `start`, `stop`, `status` and `due`. `next()` advances `lastIndex` modulo the pool
length and stamps `lastAt`, so rotation survives a restart and resumes where it left off
rather than starting over. `apply()` calls `sock.updateProfileStatus()` and truncates to 139
characters first; if the socket method is missing or throws, the failure is logged and the
tick is skipped instead of crashing the connection.

`start(sock)` is called once from `index.js` right after the weekly-song scheduler, and is
idempotent: calling it again on a reconnect clears the old interval and installs a fresh
one. The timer fires once a minute and calls `tick()`, which only writes when the configured
interval has actually elapsed, so a 30-minute setting does not mean thirty writes. The
interval is clamped between 5 minutes and 24 hours, and the pool is capped at 30 phrases so
the file stays small and the rotation stays meaningful.

The command is owner-only, because changing the bot's public profile is not something a
group member should be able to do. Every subcommand replies with the same boxed card, and
`.autobio list` marks the phrase currently on the profile with a `▶` so it is obvious
which one is live.

## 🎨 The beta menu — text first, buttons never

The menu used to be a `gifted-btns` sheet: a quick-reply button row plus a
`single_select` dropdown of categories. It looked modern on a linked device and fell apart
everywhere else. On a personal or companion-linked account the native flow is dropped by
WhatsApp and the client renders whatever plain text the library fell back to, which was
nothing useful. Worse, the dropdown rows were never actually routed: `handler.js` only
answered `btn_menu`, `btn_ping` and `btn_help`, so every `menu_cat_*` and `menu_page_*`
selection was silently discarded. The buttons were decoration on top of a dead end.

So the menu is now a **text card**. No buttons, no dropdown, no interactive payload — one
beautifully typeset message that renders byte-identically on Android, iOS, Web, Desktop and
KaiOS, on linked and unlinked accounts alike. Nothing to negotiate with the client means
nothing to break.

The card is drawn with box characters rather than markdown tables, because box characters
survive every font WhatsApp ships. `╭────╮` opens and closes the masthead, `┏━ ❖ *SECTIONS*`
opens a block, `┃` carries each line and `┗━━━━` closes it. Inside that frame the markdown
that WhatsApp *does* guarantee is used deliberately: `*bold*` for command names and section
titles, `_italic_` for descriptions and asides, and backticks for anything the user should
copy — the prefix, a command, a number. The result reads like a printed index rather than a
chat message.

The masthead is generated at call time, so it is never stale:

```
╭──────────────────────────
│ 🐞 *LADYBUG MINI*
│ _beta channel · v2.1.0-beta_
╰──────────────────────────
```

Beneath it sits a two-column stats strip — prefix and command count, uptime and owner — then
the numbered section list. Sections are ordered for a newcomer rather than alphabetically:
General first, then Group Admin, Games, Fun, Festive, Prank, Ladybug, Premium, Media,
Utility, Economy, AI, Info, Download, Anime, Textmaker, Crush, Group, and Owner last. Each
row is `*01*  🧭  General  · 15`, so the number is the affordance and the count sets
expectations. A `✦ *Start here*` row follows, listing four commands that actually exist in
the loaded set — the list is filtered against the command registry, so it can never point at
a command that was renamed or removed.

### Reply with a number

The navigation that the old buttons pretended to offer now works, and it works by reply. Tap
and hold the card, hit reply, send `3`, and the Games section arrives. The handler checks for
this **before** the prefix check, because a bare number has no prefix, and it is deliberately
conservative about when it fires. In a direct message a bare number is enough. In a group the
number is ignored unless the message actually quotes the menu card, which is verified by
reading `contextInfo.stanzaId` off the quoted message across every content type WhatsApp
uses — extended text, image, video, document and plain conversation. Normal group chat is
therefore never hijacked by someone typing a number. Sending `0` from inside a section
returns to the home card, and when a section is long enough to overflow one card the card
grows a `more` row that pages forward.

Menu state lives in a `Map` keyed by chat id, holding the mode, the ordered section keys, the
current page, the card's message id and a timestamp. Entries expire after ten minutes and the
map is pruned at five hundred entries, so a busy bot cannot leak memory through it.

### The subcommands

`.menu` on its own is the home card, at 708 characters — short enough to read on a lock
screen. `.menu <section>` opens one section and lists every command in it with its
description on an indented `┃    _desc_` line, which is where the detail lives. `.menu all`
is the compact full index, every section and every command name with no descriptions. `.menu
beta` is the identity card. `.menu search <term>` matches against names, aliases and
descriptions and caps at forty hits with a `_+N more… narrow your search_` tail. `.menu page
<n>` exists for the rare case where the section list outgrows a single card.

Descriptions are trimmed by `shortDesc()`, which strips a trailing parenthetical aside, drops
any `— detail` tail, and truncates on a word boundary with an ellipsis, so a section card
stays scannable instead of turning into paragraphs.

The owner section is filtered out of the home list for non-owners, and `.menu owner` answers
`🔒 That section is for the bot owner only.` rather than showing a locked section and letting
someone try. `.list` no longer has its own design — it is a twenty-five-line delegate that
calls `menu.execute(sock, msg, ['all'], extra)`, so there is exactly one menu in the codebase
and one place to change it.

### The banner and the beta emblem

The banner is `utils/bot_image.jpg`, read by `localMenuImage()` in
`commands/general/menu.js`. Replacing that one file changes the banner everywhere, because
nothing else references it and no URL is involved — which also means the banner works when
the API is down. The artwork is a glossy 3D ladybug with its wings half open over
translucent amber underwings, seven black spots, a deep charcoal background with a dark-green
radial glow, the `LADYBUG` wordmark with `MINI` beneath it, and an amber `BETA` pill in the
corner. It is a 1024×1024 progressive JPEG at quality 88, which brought the file from 1.29 MB
down to 97 KB so it sends quickly on mobile data.

The beta emblem is `assets/ladybug-beta-logo.png`, a 512×512 circular badge: an amber double
ring, a flat-vector top-down ladybug in red with seven black spots, black head and antennae,
`LADYBUG MINI` arced across the top, `BETA` arced across the bottom, and amber stars flanking
the sides on a black field. `.menu beta` — also `.menu logo` and `.menu about` — sends the
emblem as an image with the identity card as its caption: the prefix, the loaded command
count, the build label, the theme, and a short block on what beta actually means.

Captions are not free. WhatsApp truncates them, so `sendCard()` carries the text as the
banner's caption only when it fits inside a 950-character budget. Anything longer is sent as
two messages — the banner alone, then the text — so a long section is never silently cut off
mid-sentence. The beta card at 646 characters rides the caption; a full section card at
1,400–1,600 characters does not. If the banner file is missing the card is still sent as
text, so the view degrades rather than failing.

## 🧰 New utility commands (offline, no API keys)

| Command | What it does |
|---|---|
| `.strongpass [8-64] [nosymbols]` | Strong random password |
| `.base64 enc\|dec <text>` | Encode or decode Base64 |
| `.uuidgen [1-10]` | Random UUIDs |
| `.dice 2d6` / `.flip` | Roll dice or flip a coin |
| `.color #8b5cf6` | HEX, RGB and HSL conversion |
| `.worldtime london` | Current time in any city or zone |
| `.split 120 4 10` | Split a bill with a tip |
| `.countdown 2027-01-01` | Time left until a date |

## 🤖 New AI commands

| Command | What it does |
|---|---|
| `.transcribe` (reply to a voice note, audio or video) | Speech to text |
| `.vnsum` (reply to a voice note) | Transcript plus a short summary |
| `.rewrite [professional\|friendly\|short\|funny\|formal] <text>` | Rewrite in a tone (also works on a replied message) |
| `.proofread <text>` | Fix spelling and grammar |
| `.explain <topic>` | Explain in simple words |
| `.suggest` (reply to a message) | 3 reply options: friendly, professional, playful |
| `.code <request or code>` | Write, fix or explain code |
| `.ideas <topic>` | 7 brainstormed ideas |
| `.caption <post topic>` | 3 social captions with hashtags |
| `.draftmail <brief>` | Draft an email |
| `.bizname <business>` | Brand names and slogans |

Speech to text needs one key in the bot's Settings > Environment variables: `LADYBUG_STT_KEY`
(a free Groq key from console.groq.com/keys). `OPENAI_API_KEY` also works. Optional:
`LADYBUG_STT_BASE` and `LADYBUG_STT_MODEL` for another OpenAI-compatible provider.

## 🎁 Ntandomods Gift GIF pack

Free GIF commands, a thank-you from the Ntandomods team to everyone who uses Ladybug. Use them
with `@someone`, by replying to a message, or on their own; add a note after the command.
`.giftpack` lists them all.

`.ntgift` (surprise gift), `.thankyou`, `.congrats`, `.birthday`, `.goodmorning`, `.goodnight`,
`.cheerup`, `.welcomegif`, `.goodluck`, `.partytime`, plus the new reactions `.bonk`, `.glomp`,
`.lick`, `.awoo` and `.cringe`. Every GIF carries the line "A gift from the Ntandomods team".


---

# 🎁 Invite gifts and unlocks

`.invitebot` `.usecode` `.invitestats` `.invitegifts` `.invitetop` `.claimgift` `.unlocks` `.badges` `.ladybugcard` `.checkin` `.luckyspin` `.dailygift` `.settitle` `.mysterybox` `.legendcrate` `.botcontact`; owner: `.setinvite` `.invitebonus` `.contacts`. Details in [INVITES_AND_UNLOCKS.md](INVITES_AND_UNLOCKS.md).

# 💰 Economy+ commands

`.sell <item|all> [qty]` (60% back) · `.inventory` (items, diamonds, net worth) · `.exchange buy|sell <💎>` (buy 10,000 / sell 8,000 coins) · `.interest` (1% of bank daily, max 5,000, bank 1,000+) · `.slots <bet>` (10 to 100,000, about 93% return) · `.mug @user` (45% to take 10-30% of their wallet, max 50,000, fine if caught, 2h cooldown, bank is safe) · `.lottery [buy n]` (100 coins a ticket, 24h round, 10% of the pot burned, refund if fewer than 2 players).
