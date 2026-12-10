# 🏪 Business AI Agent — $7 per 30 days, one bot

A named assistant that answers your customers on **one** WhatsApp bot, from facts **you** type in. Fill the form once, give the agent a name, press save — and it is answering from that second. No AI key needed, no prompt writing, no model to pick.

```
GET    /api/bots/:id/bizagent              read the agent, the pass and the transcript
POST   /api/bots/:id/bizagent              set it up (this is the "auto kick")
PATCH  /api/bots/:id/bizagent              change the details later
POST   /api/bots/:id/bizagent/enabled      pause / resume
POST   /api/bots/:id/bizagent/test         ask it something, nothing is sent anywhere
DELETE /api/bots/:id/bizagent/transcript   clear what it has said
GET    /api/bizagent                       every agent you own
```

## The pass

| | |
|---|---|
| Price | **$7** per **30 days** (`BIZAGENT_PRICE_USD`, `BIZAGENT_DAYS`) |
| Covers | **one bot**. A second bot needs a second pass. |
| Field on the user | `bizagentUntil` |
| Feature key | `bizagent` in `lib/billing.js` |
| Payment item | `bizagent` in `PAY_ITEMS` → `#/pay?buy=bizagent` |

Without the pass the panel shows the pitch and a **Get the pass** button. Every write route returns `402` with `{ error, needPass: true, pass }`, exactly like Parental Guide and Business Guard, so the frontend can always link straight to checkout.

## What the owner fills in

Only the business name is required. Everything else makes the agent better.

| Field | What it does |
|---|---|
| **Agent's name** | How it introduces itself ("Hi, I'm Lara from Acme Repairs"). Defaults to `Assistant`. |
| **Business name** | Required. Used in every greeting and hand-off. |
| **What you do** | One or two sentences. Answers "what do you do?". |
| **Opens / Closes** | `08:00` / `17:00`. Typing `8`, `8.30`, `8am`, `5pm` all work. |
| **Open on** | Day checkboxes. At least one. |
| **Where you are** | Answers "where are you?". |
| **Phone / Email** | Answers "how do I reach you?". |
| **Hand over to** | A number for a real person. Used in hand-off replies. |
| **Services and prices** | Up to 20 rows of name + price. Answers "how much is X?". |
| **Questions you know** | Up to 20 question/answer pairs. Fuzzy-matched. |
| **How it should sound** | `friendly`, `professional`, `brief`. |

## The auto kick

`bizagent.setup()` does three things in one call:

1. Creates (or updates) `db.data.bizagent.agents[botId]` with the validated config.
2. Sets `enabled = true` on the record.
3. Turns on the bot's own auto-respond with a generated brief:

```js
waBook.setAuto(bot.id, {
  aiReply: {
    enabled: true,
    persona: 'professional',
    personaName: cfg.agentName,
    askWho: false,
    voiceReply: 'off',
    instructions: brief(cfg),   // <= 1500 chars, built only from the owner's facts
  },
});
```

`brief()` writes a short business description ending with:

> Your name is *X*. Tone: *Y*. Never invent a price, an hour or a promise that is not written above.

That is the whole "it just starts working" promise: the owner never touches the automation screen, and the bot process never sees an API key.

## How it answers

`answer(botId, text, opts)` runs in a fixed order:

1. **Rules first.** Deterministic, instant, free, and identical every time.
2. **AI second**, only if a provider key is configured *and* no rule matched.
3. **Honest fallback** if neither produced anything.

### Rules (no AI key needed)

| Intent | Triggers | Answer |
|---|---|---|
| `handoff` | human, agent, person, speak to, manager, complaint | "Let me get a person…" + `escalateTo` |
| `greeting` | hi, hello, hey, good morning | Greeting + open/closed state |
| `thanks` | thanks, thank you, appreciate | Short acknowledgement |
| `bye` | bye, goodbye, see you | Sign-off |
| `hours` | open, closed, hours, what time, sunday | `hoursText` + `nextOpenText` |
| `price` | price, cost, how much, charge | Services list with prices |
| `services` | service, do you do, repair, install | What-you-do + services |
| `location` | where, address, located, directions | `location` |
| `contact` | phone, call, email, whatsapp, reach | Phone / email / website |
| `identity` | who are you, your name, are you a bot | "I'm *X*, the assistant for *Y*" |
| `faq` | fuzzy match ≥ 0.6 and ≥ 2 shared words | The owner's written answer |

Opening hours handle overnight (`open > close`), 24-hour (`open === close`) and a time-zone offset (`tzOffsetMin`, default `+120`).

### AI mode

When the owner has a key in `lib/wa-ai.js`, the same facts become a system prompt:

> Answer only from the facts above. Never invent a price, a discount, a delivery time, stock or a promise. Under 90 words. No markdown. Reply in the language the customer used.

If the provider errors, times out or returns nothing, the rule answer is used instead — the customer never sees a stack trace.

### The fallback

When nothing matches, the agent does **not** guess:

> I don't have that detail on hand, so I've flagged it for the Acme Repairs team — someone will come back to you (or you can call +263 77 000 0000).

## Limits and counters

- `maxPerHour` (default 120) and `cooldownSec` (default 0) per bot.
- Transcript ring buffer of the last 200 exchanges: question, answer, intent, whether it handed over, timestamp.
- Counters: `replies`, `handoffs`, `today`, `byDay[YYYY-MM-DD]`, `lastAt`, plus per-intent `hits`.
- `preview()` runs the identical pipeline but writes **nothing** — that is what the "Test it" box uses.

## In the console

The panel lives at `#/web?bot=<id>&tool=bizagent`, reachable from the rail button, the feature rail (`wa-features.js`) and the launcher tile (`appmode.js`).

- **Pitch** — what it does, `$7 per 30 days, one bot`, Get the pass.
- **Setup form** — the fields above, dynamic service and FAQ rows, client-side guards for business name and at least one open day. The save button reads **Switch my agent on** the first time and **Save changes** afterwards.
- **Panel** — status pill (Answering customers / Paused, open now, next open), four stats, a **Test it** box that labels each answer *answered by the AI* or *answered from your facts*, the transcript, and Pause / Clear history / Edit details.

## Tests

`test/bizagent.test.js` — 104 checks, wired into `npm test`:

```
npm run test:bizagent
```

Covers the pass gate, every validation message, the auto-kick (record **and** the bot's `aiReply`), overnight and 24-hour opening logic, each rule intent, FAQ matching, the honest fallback, counters, transcript, `preview()` having no side effects, and one-agent-per-bot isolation.

## Safety notes

- The agent only ever repeats facts the owner typed. It cannot see other bots, other users, or the platform's own data.
- Prices and hours are never inferred; if they are missing, the agent says so and offers a hand-off.
- The owner can pause it instantly, and every answer it gave is readable in the transcript.
- Deleting the bot deletes the agent record with it.
