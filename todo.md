# Business AI Agent — $7/month, auto-kick after setup

## 1. Billing & pass
- [x] `lib/billing.js`: `bizagent` feature (`bizagentUntil`), `BIZAGENT_PRICE_USD` (7) / `BIZAGENT_DAYS` (30)
- [x] `lib/payments.js`: price row for the pass
- [x] `app.js`: add `bizagent` to `PAY_ITEMS` and the purchase label map
- [x] `app.js`: `bizagentUntil` in the user view; `lib/accountdata.js`: "Business AI Agent" in the passes list

## 2. The agent engine (`lib/bizagent.js`)
- [x] Per-bot record in `db.data.bizagent.agents[botId]` with validated config
- [x] Config: agent name, business name, what you do, hours, location, contact, services + prices, FAQs, tone, escalation number, greeting/sign-off/away text
- [x] `passFor` / `canStart` / `setup` / `update` / `remove` / `view` / `stats`
- [x] Auto-kick: completing setup switches the agent on and turns on the bot's AI auto-respond with the generated business brief
- [x] Keyless rules engine: hours (open/closed now), services + prices, location, contact, what-we-do, greeting, thanks, goodbye, human hand-off, FAQ fuzzy match
- [x] AI mode when a provider key exists: business system prompt, rules as fallback on any provider error
- [x] Transcript ring buffer + counters so the owner can read what it said

## 3. Wiring
- [x] `lib/bots.js` `answerAiRequest`: route to the business agent when it is on for that bot (checked before the provider, because it needs no key)
- [x] `app.js` routes: `GET/POST /api/bots/:id/bizagent`, `PATCH`, `POST .../enabled`, `POST .../test`, `DELETE .../transcript`, `GET /api/bizagent`
- [x] Pass gate returns 402 with the price, like Parental Guide / Business Guard

## 4. Frontend
- [x] `public/js/wa-bizagent.js`: setup wizard (name the agent + basics), live test box, transcript, on/off
- [x] Rail entry in `wa-features.js`, launcher tile in `appmode.js`, module init + `TOOL` map in `app.js`
- [x] `index.html` script tag, CSS block, `sw.js` precache + version bump (`ladybug-v30`)
- [x] Bug found in the browser: console ctx `base` is `/api/bots/<id>/web`, so the panel was calling `/web/bizagent` and showing "Not found". Fixed by building the root from `C.bot.id`, same as `wa-agent.js`.

## 5. Tests, docs, ship
- [x] `test/bizagent.test.js`: validation, pass gate, auto-kick, rules answers, hours logic, FAQ match, hand-off, transcript — 104 checks
- [x] Wire into `npm test` (+ `npm run test:bizagent`), whole suite green (22 suites)
- [x] `BUSINESS_AGENT.md` + README section
- [x] `test/app-shell.test.js`: 28 → 29 tools, `WABIZAGENT: 'wa-bizagent'` in the module map
- [x] End-to-end against a real server: 402 gate → pitch → `#/pay?buy=bizagent` preselected → payment approved → pass active → first-time save → "Answering customers" → test box → pause/resume
- [x] Commit and push to `xofcntando/Ladybug-Cloud-Platform` (`3fb6dce`, main in sync)
