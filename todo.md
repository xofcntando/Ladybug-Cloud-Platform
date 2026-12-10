# Ladybug Shield — account security, audit trail & data rights

## 1. Two-factor authentication (TOTP)
- [x] `lib/twofactor.js`: base32, RFC 6238 TOTP, ±1 step window, replay guard
- [x] Backup codes (10, hashed, single use), regenerate flow
- [x] Trusted devices ("remember this browser", 30 days, revocable)
- [x] Signed login challenge tokens (10 min, single use)
- [x] Routes: status / setup / enable / disable / backup-codes / devices / login step 2
- [x] Login flow returns `twoFactorRequired` instead of a session when enabled

## 2. Audit trail
- [x] `lib/audit.js`: capped log, filters, CSV, stats, `fromReq()` helper
- [x] Record admin + security events (users, payments, installer, keys, logins, 2FA, deletion)
- [x] `GET /api/admin/audit`, `/api/admin/audit.csv`, `/api/admin/audit/stats`
- [x] Admin → Security → Audit log tab with search, filters, pagination, CSV

## 3. Data rights (export & deletion)
- [x] `lib/accountdata.js`: full JSON export with every secret stripped
- [x] Deletion request with 7-day grace, cancel, purge on boot + daily sweep
- [x] `GET /api/account/export`, `POST /api/account/delete`, `POST /api/account/delete/cancel`

## 4. Frontend
- [x] `public/js/lb-security.js` → `#/security` page (2FA, devices, export, delete)
- [x] Two-factor step on the login form (code + remember device)
- [x] Nav link, admin tab wiring, index.html script tag

## 5. Tests, docs, ship
- [x] `test/security-audit.test.js` (TOTP vectors, backup codes, challenges, devices, audit, export, deletion) — 132 passed, 0 failed
- [x] Wire into `npm test`, run the whole suite green
- [x] `SECURITY_AND_AUDIT.md` + README section + sw.js bump
- [x] Commit, then push to the new git remote with the token the user provides — pushed to `xofcntando/Ladybug-Cloud-Platform` (`62ecdfb`), old head archived at `archive/before-shield-agent`

---

# Ladybug Agent — platform assistant bound to one bot

## 6. Backend
- [x] `lib/ladybug-agent.js` with `LINKED_BOT_ID` (env `AGENT_BOT_ID`, default `db4ca5cb354a0d93ef`)
- [x] `isLinked()` / `linkedBot()` and a 403 inside `answer()` for any other bot
- [x] Curated knowledge base: 38 entries (plans, coins, sessions, console, Brain, flows, API, security, billing)
- [x] Doc retrieval: 15 markdown guides split by heading into ~156 chunks, cached
- [x] Token scoring with synonym expansion, stopwords, heading-match filter, dedupe
- [x] `botContext()` — narrow, scoped facts only; no message bodies, no other bots, no session IDs
- [x] Per-user history bucket (`db.data.agent`), 40-turn cap, 8 turns sent to the model
- [x] Offline answer path + optional bring-your-own-key provider with graceful fallback
- [x] Routes: `GET /api/bots/:id/agent`, `POST /api/bots/:id/agent/chat`, `DELETE .../history`, `GET /api/agent`
- [x] `agentBot()` guard → 404 for any bot that is not the linked one; 20 req/min rate limit

## 7. Frontend
- [x] `public/js/wa-agent.js` → `window.WAAGENT` console panel (open/close/send/isLinked)
- [x] `wa-agent.js` script tag in `index.html`, module init loop, `TOOL.agent` map entry
- [x] Rail button in `wa-features.js` and launcher tile in `appmode.js`
- [x] Styles in `style.css` (panel, bubbles, typing dots, chips, light theme, mobile)
- [x] Panel hidden on every bot except the linked one; `pwa-install` pill suppressed while open

## 8. Tests, docs, ship
- [x] `test/agent-smoke.js` — 20 passed, 0 failed
- [x] `test/app-shell.test.js` updated (28 console tools, `WAAGENT` module)
- [x] `test/seed-ui.js` demo dataset for browser verification
- [x] `LADYBUG_AGENT.md` + README section + sw.js bump (v28, precaches `wa-agent.js`, `lb-security.js`)
- [x] Commit, then push to the new git remote with the token the user provides — pushed to `xofcntando/Ladybug-Cloud-Platform` (`62ecdfb`), old head archived at `archive/before-shield-agent`
