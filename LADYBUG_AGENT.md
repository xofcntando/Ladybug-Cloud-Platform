# 🐞 Ladybug Agent — the platform assistant, bound to one bot

Ladybug Agent is a support assistant that lives inside the WhatsApp console. It answers questions
about Ladybug Cloud itself — plans, coins, sessions, the console, the Brain, flows, the API,
security, billing, storage, teams — using the platform's own documentation as its source of truth.

It is **linked to exactly one bot**. That is a hard rule enforced in three places, not a setting a
user can flip.

---

## The one-bot rule

The bot it is bound to is fixed by a constant:

```js
// lib/ladybug-agent.js
const LINKED_BOT_ID = String(process.env.AGENT_BOT_ID || 'db4ca5cb354a0d93ef').trim();
```

That id — `db4ca5cb354a0d93ef` — is the bot at
`https://lbcloud.remotewire.net/#/web?bot=db4ca5cb354a0d93ef`. Everything else follows from it:

| Layer | What it does |
| --- | --- |
| `isLinked(botId)` | String comparison against `LINKED_BOT_ID`. Nothing else counts. |
| `agentBot(req, res)` middleware | `ownBot()` first (so you still need access to the bot), then `isLinked()`. Any other bot id gets **404**, with `linkedBotId` in the body so a caller can see why. |
| `answer({ user, bot, question })` | Throws a 403 if `!isLinked(bot.id)`, so even a direct call cannot answer for another bot. |
| `botContext(bot, user)` | Reads **only** the linked bot's own record. There is no code path that reads another bot. |
| `public/js/wa-agent.js` | Calls `GET /api/bots/<id>/agent` on load and only adds the rail button when `linked` is true. On any other bot the button never appears. |

You can move it to a different bot by setting `AGENT_BOT_ID` in the environment — that is the only
supported way, and it is a deployment decision, not a user one.

---

## What it can see, and what it cannot

When the agent answers, the model is given a small, deliberately narrow block of facts about the
linked bot:

- the bot's **name**, id and creation date
- whether **auto-restart** is on, and whether it is a **guardian** (parental / business) bot
- its **role** for the person asking (`owner`, `admin`, `viewer`…)
- its **live status**: running or stopped, restart count, last error, uptime, and the WhatsApp
  number **with the middle digits masked**
- the number of messages on record (`ledger.count`), as a **count only**
- the account's **plan**, trial / subscription end, coins, bot limit, and which add-ons are on
  (extra env vars, crash alerts, uptime monitor, API pass)
- this month's **usage meters**: messages used / limit, AI replies used / limit
- how many people are on the **team**

It cannot see, and will say so if asked:

- the **content of any message** — not one word of a customer conversation
- any **other bot** on the account
- your **session ID**, API keys, passwords, 2FA secret or backup codes
- anything about **another user's** account

It also cannot **change** anything. It has no write path: it cannot start a bot, change a plan,
delete a chat or edit a setting. It tells you where to click instead.

---

## Answers with no AI key

Most installs have no AI provider configured, and the agent is useful anyway. It carries a
**curated knowledge base of 38 entries** — one per topic, each with a title, tags, the page it
belongs to and a written answer — plus a retriever that chunks the 15 markdown guides in the repo
(README, `AI_AND_FLOWS.md`, `LADYBUG_BRAIN.md`, `BOT_COMMANDS.md`, `TEAM_ACCESS.md`,
`PARENTAL_GUIDE.md`, `BUSINESS_GUARD.md`, `EMAIL.md`, `HUB_AND_MOBILE.md`, `APP_PLUS.md`,
`ANDROID_APP.md`, `INSTALLED_APP.md`, `DISK_CLEANER.md`, `FEATURES_WHATSAPP_WEB.md`,
`FEATURES_SITE_WIDE.md`) by heading — about 156 chunks.

Retrieval is plain, readable scoring, not a vector database:

- tokens are lowercased, stopwords dropped, and a synonym map expands the question
  (`price → plan, cost, pricing, usd, pay`; `2fa → two, factor, authenticator, totp`)
- a **title** hit is worth 20, a **tag** hit 7, a body hit 1.2 each (capped at 6)
- two title hits earn a bonus, and an exact title substring earns 25
- curated entries get a +4 head start over doc chunks
- a doc chunk only qualifies if its **heading contains a word the user actually typed** — synonyms
  are not allowed to drag in an unrelated guide. This is what stops "turn on 2fa" from answering
  with the MongoDB backup page.

With no provider, the reply is the top entry's text, trimmed at a sentence boundary, followed by
`Open #/plans to do this.` and a short **Related:** list. It is labelled
*From the documentation* and the panel says plainly that adding an AI key gives a conversational
answer instead.

If a provider **is** configured, the same retrieval output becomes the `REFERENCE` block in the
prompt, the bot facts become `LINKED BOT FACTS`, and the model is asked for two to five concrete
sentences that name real pages, buttons, prices and limits. If the provider fails, the agent falls
back to the documentation answer and returns a `warning` rather than an error.

---

## API

All routes require a signed-in session.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/agent` | Which bot the agent is linked to, whether it exists, whether you can reach it, whether an AI key is set, and the starter questions. |
| `GET` | `/api/bots/:id/agent` | Status for this bot plus the stored conversation. **404** unless `:id` is the linked bot. |
| `POST` | `/api/bots/:id/agent/chat` | `{ question }` → `{ reply, mode, model?, sources, suggestions, warning? }`. 400 on a blank question, 403/404 on the wrong bot, 20 requests/minute. |
| `DELETE` | `/api/bots/:id/agent/history` | Forget this conversation. |

`mode` is `ai` when a provider answered and `offline` when the documentation did.

```bash
curl -s -X POST https://your-host/api/bots/db4ca5cb354a0d93ef/agent/chat \
  -H 'Content-Type: application/json' -b cookies.txt \
  -d '{"question":"How much does the Pro plan cost?"}'
```

```json
{
  "reply": "Pro is $8 per 30 days: 3 bots, 60,000 messages, 6,000 AI replies, 90 days of history and the API pass included. Open #/plans to buy it.",
  "mode": "offline",
  "sources": [{ "title": "Plans and prices", "page": "#/plans" }],
  "suggestions": ["What is my bot doing right now?", "How do I turn on 2FA?"]
}
```

---

## In the console

The panel is a bottom-right sheet inside the WhatsApp console, opened from the 🐞 button in the
rail or from `#/web?bot=<id>&tool=agent`. It shows:

- a header with the linked bot's name, a **Clear** button and a close button
- the conversation, with each answer tagged *AI answer* or *From the documentation*
- a typing bubble while the provider is thinking, so a slow model never looks like a dead panel
- four starter questions as chips
- a note when no AI key is set, or a warning when the provider failed
- a textarea that grows to 120 px, **Enter** to send, **Shift+Enter** for a newline

Answers are rendered by a tiny in-house renderer: paragraphs, bullet lists, `` `code` ``,
`**bold**`, and any `#/route` becomes a real link that closes the panel and navigates.

Conversation history is stored per `(bot, user)` pair in `db.data.agent`, capped at 40 turns, and
only the last 8 turns are sent to the model.

---

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_BOT_ID` | `db4ca5cb354a0d93ef` | The one bot the agent is bound to. |
| *(AI provider)* | — | Set through the console's AI panel (`lib/wa-ai.js`). Without it, the agent answers from the documentation. |

Rate limit: 20 questions per minute per session. Question length: 800 characters.

---

## Tests

```bash
node test/agent-smoke.js     # 20 assertions, in-process, no network
```

The smoke test boots the real app on a throwaway data directory and checks, among other things,
that a chat on a **different bot returns 404**, that a blank question is 400, that an anonymous
request is 401, that the offline answer for "How much does the Pro plan cost?" contains `$8` and
`Pro`, and that history is recorded and can be cleared.

---

## Files

| File | Role |
| --- | --- |
| `lib/ladybug-agent.js` | The knowledge base, the retriever, the scoped context builder, the prompt, the offline answerer, the history store. |
| `app.js` | The four routes and the `agentBot()` guard. |
| `public/js/wa-agent.js` | The console panel (`window.WAAGENT`). |
| `public/js/appmode.js` | The *Ladybug assistant* tile in the installed app's sheet. |
| `public/js/wa-features.js` | The rail entry. |
| `test/agent-smoke.js` | End-to-end check, including the one-bot rule. |
