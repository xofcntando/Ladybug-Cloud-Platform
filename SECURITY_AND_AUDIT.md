# 🛡 Ladybug Shield — two-factor, audit trail and data rights

Ladybug Shield is the account-security pack: a dependency-free TOTP implementation, an
append-only audit log with CSV export, and the data rights a user is entitled to (a full export
and a real deletion).

Nothing here needs a native module, a database or a paid service. It runs on the same JSON store
as the rest of the platform.

---

## 1. Two-factor authentication

`lib/twofactor.js` implements **RFC 6238 TOTP** by hand — about 470 lines, no `speakeasy`, no
`otplib`.

### What is implemented

| Piece | Detail |
| --- | --- |
| Base32 | RFC 4648 alphabet `A–Z2–7`, encode and decode, tolerant of spaces and lowercase |
| HOTP | RFC 4226, HMAC-SHA1, dynamic truncation, 6 digits |
| TOTP | `floor(ms / 1000 / 30)`, ±1 step window |
| Replay guard | `lastStep` is stored per account, so a code cannot be used twice |
| Comparison | `crypto.timingSafeEqual` on every code check |
| Backup codes | 10 codes, `ABCDE-FGHJK` from an alphabet with **no I, O, 0 or 1**, stored as SHA-256 hashes, burned on use |
| Lockout | 5 wrong codes → 15-minute pause |
| Challenges | HMAC-signed, 10-minute expiry, tied to a user id, tamper-evident |
| Trusted devices | 32-byte tokens, stored hashed, 30-day expiry, labelled, revocable one-by-one or all at once |

The base32 alphabet excludes `0`, `1`, `8` and `9`, and backup codes exclude `I`, `O`, `0` and `1`,
so nothing a user has to type is ambiguous. The setup screen says so out loud: *"an O is always the
letter O, never a zero."*

### Enrolment

1. `POST /api/account/2fa/setup` returns a fresh secret and an `otpauth://` URI. **Nothing is
   enforced yet** — closing the tab cannot lock anyone out.
2. The user scans or pastes the key and types a code.
3. `POST /api/account/2fa/enable` verifies the code, switches 2FA on and returns the ten backup
   codes **once**. They are never shown again.

### Sign-in

`POST /api/auth/login` returns `{ twoFactorRequired: true, challenge, expiresInSec, methods }`
instead of a session. The client shows a six-digit field and a *Remember this browser for 30 days*
checkbox, then posts to `POST /api/auth/login/2fa` with `{ challenge, code, remember }`.

The challenge is HMAC-signed and expires in ten minutes, so a stolen form cannot be replayed later.
A trusted browser gets an `lb_td` cookie; while that cookie matches a stored hash, the account skips
the code step.

### Managing it

| Route | Purpose |
| --- | --- |
| `GET /api/account/security` | 2FA status, backup codes left, trusted devices, deletion state |
| `POST /api/account/2fa/setup` | Start enrolment |
| `POST /api/account/2fa/enable` | Confirm and switch on |
| `POST /api/account/2fa/disable` | Password **and** a live code required |
| `POST /api/account/2fa/backup-codes` | Issue a fresh set (old ones stop working) |
| `GET /api/account/devices` | List remembered browsers |
| `DELETE /api/account/devices/:id` | Forget one browser, or `all` |

The page itself is `#/security` (`public/js/lb-security.js`).

---

## 2. Audit trail

`lib/audit.js` keeps an append-only log in `db.data.audit`, capped at **5,000 entries** and trimmed
250 at a time so the file never grows without bound.

### What gets recorded

About 33 action ids across six groups — authentication, two-factor, sessions and devices, bots,
billing and coins, account and data. Every entry carries: id, timestamp, action, actor id, actor
name, target type / id / label, a scrubbed detail string, the IP, and up to eight metadata fields.

Recording is a one-liner in a route:

```js
audit.fromReq(req, 'auth.2fa.enabled', {
  targetType: 'user', targetId: req.user.id, targetLabel: req.user.username,
  detail: 'TOTP enrolment confirmed',
});
```

### Scrubbing

Nothing sensitive is allowed into the log:

- `password=…`, `token=…`, `secret=…`, `api_key=…`, `authorization=…` are rewritten to `***`
- `Ladybug!…` session ids become `Ladybug!***`
- `lbk_…` API keys become `lbk_***`, `sk-…` provider keys become `sk-***`
- any 32+ character hex run, and any 40+ character opaque token, becomes `***`
- metadata filed under a credential-shaped key (`pass`, `secret`, `token`, `key`, `auth`,
  `cookie`, `session`) is stored as `***` without ever being looked at

### Reading it

`GET /api/admin/audit` accepts `q`, `action` (exact or a prefix such as `auth.2fa`), `group`,
`actorId`, `from`, `to`, `limit` (max 500) and `offset`, and returns
`{ items, total, limit, offset, actions, groups }` newest-first. `q` searches the action, actor,
target and detail fields.

`GET /api/admin/audit/stats` returns totals, the last 24 hours, security-event count, the cap, the
oldest and newest timestamps, the most frequent actions and the busiest actors.

`GET /api/admin/audit.csv` streams the same filtered rows as CSV.

### CSV safety

Every cell goes through `csvCell()`, which prefixes a leading `=`, `+`, `-`, `@`, tab or carriage
return with an apostrophe. Without that, a detail string beginning with `=` becomes a live formula
the moment an admin opens the file in Excel or Sheets. Cells containing a comma, quote or newline
are quoted, and embedded quotes are doubled.

### In the admin panel

*Admin → Security → Audit log* shows a stats row, a debounced search box, group / action / date
filters, a six-column table, pagination, a **Download CSV** button and a *Most frequent actions*
card. The same events appear on each user's own Activity page.

---

## 3. Data rights

`lib/accountdata.js`.

### Export

`GET /api/account/export` returns one JSON file: profile, bots, payments, support messages, saved
replies, activity, usage and security settings. **Passwords, WhatsApp session ids, API keys and
two-factor secrets are never included** — the builder strips them, and the test asserts it.

The response is `{ filename, document }`; `filename` is `ladybug-<username>-<stamp>.json`.

### Deletion

`POST /api/account/delete` starts a **7-day** countdown. During it:

- the account and its bots keep working
- the user can cancel from any device (`POST /api/account/delete/cancel`)
- the security page shows the days left

When the countdown ends, an hourly sweep (`deletionSweep()`) purges the account: the user record,
their bots, their messages, payments, snippets, usage counters, hub profile and ratings, per-bot
working directories, saved WhatsApp history and their storage folder. The purge itself is recorded
in the audit log.

`GET /api/account/delete` returns the pending state and the days left.

---

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `AUDIT_MAX` | `5000` | Entries kept before the log is trimmed |
| `DELETION_GRACE_DAYS` | `7` | Days before a scheduled deletion runs |

---

## Tests

```bash
node test/security-audit.test.js     # 132 assertions
```

The suite checks the **RFC 6238 test vectors** (all six), base32 round-trips, the ±1 step window,
replay rejection, backup-code single use, the 5-fail lockout and its expiry, challenge tampering and
expiry, trusted-device hashing and revocation, the audit filters, the CSV formula-injection defence,
secret scrubbing, the export's secret-stripping, and the full deletion lifecycle including the sweep.

---

## Files

| File | Role |
| --- | --- |
| `lib/twofactor.js` | TOTP, base32, backup codes, challenges, trusted devices |
| `lib/audit.js` | The log, the action catalog, scrubbing, filtering, CSV, stats |
| `lib/accountdata.js` | Export bundle, deletion request / cancel / purge / sweep |
| `app.js` | The 2FA login step, the account routes, the admin audit routes, the hourly sweep |
| `public/js/lb-security.js` | The `#/security` page |
| `public/js/app.js` | The 2FA sign-in step and the admin audit tab |
| `test/security-audit.test.js` | The suite above |
