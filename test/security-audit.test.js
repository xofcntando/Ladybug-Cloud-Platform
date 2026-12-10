/**
 * Tests for Ladybug Shield: two-factor authentication, the audit trail and
 * account data rights.
 *
 *   lib/twofactor.js    TOTP (RFC 6238), base32, challenges, trusted devices
 *   lib/audit.js        append-only log, filtering, CSV export, stats
 *   lib/accountdata.js  export bundle, deletion grace period, purge
 *
 * Everything runs against a throwaway DATA_DIR, so db.json never touches the repo.
 *
 * Run: node test/security-audit.test.js
 */
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ladybug-shield-test-'));
process.env.DATA_DIR = DATA;

const db = require('../lib/store');
const twofactor = require('../lib/twofactor');
const audit = require('../lib/audit');
const accountdata = require('../lib/accountdata');

let passed = 0;
const failures = [];

function ok(name, cond, detail) {
  if (cond) { passed += 1; return; }
  failures.push(`${name}${detail ? ` \u2192 ${detail}` : ''}`);
}
function eq(name, got, want) {
  ok(name, got === want, `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}
function section(t) { console.log(`\n\u2014 ${t}`); }

const DAY = 86400000;
const now = Date.now();

function mkUser(extra) {
  const u = {
    id: 'u_' + crypto.randomBytes(4).toString('hex'),
    username: 'user' + crypto.randomBytes(3).toString('hex'),
    email: null,
    passwordHash: 'x',
    plan: 'free',
    createdAt: new Date(now - 40 * DAY).toISOString(),
    ...extra,
  };
  db.data.users.push(u);
  return u;
}

/* ------------------------------------------------------------------ *
 * 1. base32
 * ------------------------------------------------------------------ */
section('base32');

const raw = crypto.randomBytes(20);
const b32 = twofactor.base32Encode(raw);
ok('base32 encodes to the RFC 4648 alphabet', /^[A-Z2-7]+$/.test(b32), b32);
ok('base32 round-trips', twofactor.base32Decode(b32).equals(raw));
eq('base32 output length for 20 bytes', b32.length, 32);
eq('base32 decode is case-insensitive', twofactor.base32Decode(b32.toLowerCase()).equals(raw), true);
eq('base32 decode tolerates spaces', twofactor.base32Decode(b32.replace(/(.{4})/g, '$1 ')).equals(raw), true);

/* ------------------------------------------------------------------ *
 * 2. TOTP against the RFC 6238 vectors
 *    Secret "12345678901234567890" (ASCII) = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
 * ------------------------------------------------------------------ */
section('TOTP (RFC 6238 test vectors, SHA-1, 8 digits)');

const RFC_SECRET = twofactor.base32Encode(Buffer.from('12345678901234567890', 'ascii'));
const VECTORS = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];
// hotp() emits DIGITS (6) digits; the RFC vectors are 8 digits, and the last six
// of an 8-digit HOTP value are exactly the 6-digit value modulo 10^6.
for (const [secs, want] of VECTORS) {
  const got = twofactor.hotp(RFC_SECRET, Math.floor(secs / 30));
  eq(`TOTP at ${secs}s (last 6 of the RFC vector)`, got, want.slice(-6));
}

/* ------------------------------------------------------------------ *
 * 3. verifyTotp: window, replay, formatting
 * ------------------------------------------------------------------ */
section('verifyTotp');

const secret = twofactor.base32Encode(crypto.randomBytes(20));
const at = 1700000000000;
const step = Math.floor(at / 30000);
const code = twofactor.totp(secret, at);

ok('a fresh code verifies', twofactor.verifyTotp(secret, code, { at }).ok);
ok('the same code is rejected on replay', !twofactor.verifyTotp(secret, code, { at, lastStep: step }).ok);
ok('the previous step is accepted inside the window', twofactor.verifyTotp(secret, twofactor.totp(secret, at - 30000), { at }).ok);
ok('two steps back is outside the window', !twofactor.verifyTotp(secret, twofactor.totp(secret, at - 60000), { at }).ok);
ok('a code from ten minutes ago is rejected', !twofactor.verifyTotp(secret, twofactor.totp(secret, at - 600000), { at }).ok);
ok('spaces in the code are tolerated', twofactor.verifyTotp(secret, code.slice(0, 3) + ' ' + code.slice(3), { at }).ok);
ok('an empty code is rejected', !twofactor.verifyTotp(secret, '', { at }).ok);
ok('a wrong-length code is rejected', !twofactor.verifyTotp(secret, '12345', { at }).ok);
eq('normaliseCode strips non-digits', twofactor.normaliseCode(' 12-34 56 '), '123456');
eq('stepFor is floor(ms/30000)', twofactor.stepFor(at), step);
eq('STEP is 30 seconds', twofactor.STEP, 30);
eq('DIGITS is 6', twofactor.DIGITS, 6);

/* ------------------------------------------------------------------ *
 * 4. Enrolment lifecycle
 * ------------------------------------------------------------------ */
section('enrolment');

const alice = mkUser();
ok('a new account has 2FA off', !twofactor.isEnabled(alice));
eq('status says off', twofactor.status(alice).enabled, false);

const begin = twofactor.begin(alice);
ok('begin returns a secret', typeof begin.secret === 'string' && begin.secret.length >= 32);
ok('begin returns an otpauth URI', begin.otpauth.startsWith('otpauth://totp/'));
ok('the otpauth URI carries the secret', begin.otpauth.includes(begin.secret));
ok('nothing is enforced before confirmation', !twofactor.isEnabled(alice));

const badEnable = twofactor.enable(alice, '000000');
ok('a wrong code does not enable 2FA', !badEnable.ok);
eq('the failure is labelled bad-code', badEnable.code, 'bad-code');
ok('2FA is still off after a bad code', !twofactor.isEnabled(alice));

const good = twofactor.enable(alice, twofactor.totp(begin.secret));
ok('a correct code enables 2FA', good.ok);
ok('2FA now reports on', twofactor.isEnabled(alice));
eq('ten backup codes are issued', good.backupCodes.length, twofactor.BACKUP_COUNT);
ok('backup codes are unique', new Set(good.backupCodes).size === good.backupCodes.length);
ok('the pending secret is cleared', !alice.twoFactor.pendingSecret);
ok('the secret is kept for future verifies', alice.twoFactor.secret === begin.secret);
ok('backup codes are stored hashed', alice.twoFactor.backupCodes.every((c) => c !== good.backupCodes[0]));
eq('backupCodesLeft counts them', twofactor.backupCodesLeft(alice.twoFactor), twofactor.BACKUP_COUNT);

/* ------------------------------------------------------------------ *
 * 5. Sign-in verification: TOTP, backup codes, lockout
 * ------------------------------------------------------------------ */
section('sign-in verification');

// enable() records the enrolment step, so sign-in uses the next step.
const t1 = Date.now() + 30000;
const fresh = twofactor.totp(alice.twoFactor.secret, t1);
ok('a live code verifies at sign-in', twofactor.verify(alice, fresh, { at: t1 }).ok);
ok('the same code cannot be used twice', !twofactor.verify(alice, fresh, { at: t1 }).ok);

const used = good.backupCodes[0];
ok('a backup code works once', twofactor.verify(alice, used).ok);
ok('the same backup code is refused the second time', !twofactor.verify(alice, used).ok);
eq('the backup code is consumed', twofactor.backupCodesLeft(alice.twoFactor), twofactor.BACKUP_COUNT - 1);
ok('a made-up backup code fails', !twofactor.verify(alice, 'ZZZZ-ZZZZ').ok);

// Lockout after MAX_FAILS consecutive misses.
const bob = mkUser();
const bobSecret = twofactor.begin(bob).secret;
twofactor.enable(bob, twofactor.totp(bobSecret));
const tb = Date.now() + 60000;
for (let i = 0; i < twofactor.MAX_FAILS; i += 1) twofactor.verify(bob, '000000', { at: tb });
eq('too many wrong codes lock the account', twofactor.verify(bob, twofactor.totp(bobSecret, tb), { at: tb }).code, 'locked');
ok('the lockout is time-boxed', bob.twoFactor.lockedUntil > tb);
ok('a correct code still fails during the lockout', !twofactor.verify(bob, twofactor.totp(bobSecret, tb + 30000), { at: tb + 30000 }).ok);
ok('a correct code works after the lockout expires', (() => {
  const later = bob.twoFactor.lockedUntil + 1000;
  return twofactor.verify(bob, twofactor.totp(bobSecret, later), { at: later }).ok;
})());

const regen = twofactor.regenerateBackupCodes(alice);
eq('regenerating issues a fresh set', regen.length, twofactor.BACKUP_COUNT);
ok('the old backup codes stop working', !twofactor.verify(alice, good.backupCodes[1]).ok);

/* ------------------------------------------------------------------ *
 * 6. Login challenges
 * ------------------------------------------------------------------ */
section('login challenges');

const ch = twofactor.issueChallenge(alice.id);
ok('a challenge is a signed string', typeof ch === 'string' && ch.split('.').length === 2);
eq('the challenge lives for ten minutes', Math.round(twofactor.CHALLENGE_TTL / 1000), 600);
eq('reading it back returns the user', twofactor.readChallenge(ch).userId, alice.id);
ok('a tampered payload is rejected', !twofactor.readChallenge(ch.slice(0, -2) + 'aa'));
ok('a tampered signature is rejected', !twofactor.readChallenge(ch.split('.')[0] + '.AAAA'));
ok('a garbage challenge is rejected', !twofactor.readChallenge('not-a-challenge'));
ok('an empty challenge is rejected', !twofactor.readChallenge(''));
ok('an expired challenge is rejected', !twofactor.readChallenge(ch, { at: Date.now() + twofactor.CHALLENGE_TTL + 1000 }));
ok('two challenges for the same user differ', twofactor.issueChallenge(alice.id) !== twofactor.issueChallenge(alice.id));

/* ------------------------------------------------------------------ *
 * 7. Trusted devices
 * ------------------------------------------------------------------ */
section('trusted devices');

const dev = twofactor.trustDevice(alice, 'Firefox on Linux');
ok('trustDevice returns a token', typeof dev.token === 'string' && dev.token.length > 20);
ok('the device token matches', twofactor.matchDevice(alice, dev.token));
ok('an unknown token does not match', !twofactor.matchDevice(alice, 'nope'));
ok('a token from another account does not match', !twofactor.matchDevice(bob, dev.token));
eq('the device is listed', twofactor.listDevices(alice, dev.token).length, 1);
eq('the current device is flagged', twofactor.listDevices(alice, dev.token)[0].current, true);
eq('the label is kept', twofactor.listDevices(alice, dev.token)[0].label, 'Firefox on Linux');
ok('the raw token is never stored', !JSON.stringify(alice.twoFactor.devices).includes(dev.token));

twofactor.revokeDevice(alice, dev.device.id);
ok('a revoked token stops matching', !twofactor.matchDevice(alice, dev.token));
eq('no devices remain', twofactor.listDevices(alice, null).length, 0);

const d1 = twofactor.trustDevice(alice, 'Phone');
const d2 = twofactor.trustDevice(alice, 'Laptop');
eq('two devices are listed', twofactor.listDevices(alice, d1.token).length, 2);
twofactor.revokeDevice(alice, 'all');
eq('revokeDevice("all") clears them', twofactor.listDevices(alice, null).length, 0);
ok('both tokens are dead', !twofactor.matchDevice(alice, d1.token) && !twofactor.matchDevice(alice, d2.token));

/* ------------------------------------------------------------------ *
 * 8. Disable
 * ------------------------------------------------------------------ */
section('disable');

twofactor.disable(alice);
ok('2FA reports off after disable', !twofactor.isEnabled(alice));
ok('the secret is gone', !alice.twoFactor.secret);
ok('the backup codes are gone', !alice.twoFactor.backupCodes);
ok('the devices are gone', !alice.twoFactor.devices || alice.twoFactor.devices.length === 0);

/* ------------------------------------------------------------------ *
 * 9. Audit trail
 * ------------------------------------------------------------------ */
section('audit trail');

const before = audit.list({ limit: 1 }).total;
const rec = audit.record({ action: 'auth.login', actorId: 'u_x', actor: 'alice', detail: 'Signed in', ip: '10.0.0.1' });
ok('record returns the entry', !!rec && typeof rec.id === 'string');
eq('the log grew by one', audit.list({ limit: 1 }).total, before + 1);

audit.record({ action: 'bot.created', actorId: 'u_x', actor: 'alice', targetType: 'bot', targetId: 'b1', targetLabel: 'Shop bot', detail: 'Created a bot' });
audit.record({ action: 'auth.2fa.enabled', actorId: 'u_y', actor: 'bob', targetType: 'user', targetId: 'u_y', targetLabel: 'bob', detail: 'TOTP on' });

const all = audit.list({ limit: 100 });
ok('list returns items', Array.isArray(all.items) && all.items.length >= 3);
ok('newest first', all.items[0].at >= all.items[all.items.length - 1].at);
ok('the action catalog is exposed', Array.isArray(all.actions) && all.actions.length > 10);
ok('the group list is exposed', Array.isArray(all.groups) && all.groups.length > 0);

eq('filtering by action', audit.list({ action: 'bot.created' }).items.every((i) => i.action === 'bot.created'), true);
eq('filtering by actorId', audit.list({ actorId: 'u_x' }).items.every((i) => i.actorId === 'u_x'), true);
ok('searching finds the target label', audit.list({ q: 'Shop bot' }).items.length >= 1);
ok('searching is case-insensitive', audit.list({ q: 'shop bot' }).items.length >= 1);
ok('searching for nonsense finds nothing', audit.list({ q: 'zzzz-no-such-thing' }).items.length === 0);
ok('from/to filter', audit.list({ from: Date.now() - 60000 }).items.length >= 1);
ok('a future from finds nothing', audit.list({ from: Date.now() + 60000 }).items.length === 0);

const p1 = audit.list({ limit: 1, offset: 0 });
const p2 = audit.list({ limit: 1, offset: 1 });
ok('pagination returns different rows', p1.items[0].id !== p2.items[0].id);
eq('offset is echoed', p2.offset, 1);

const st = audit.stats();
ok('stats counts the log', st.total >= 3);
ok('stats has a last-24h count', typeof st.last24 === 'number');
ok('stats has a cap', typeof st.cap === 'number');
ok('stats lists top actions', Array.isArray(st.top) && st.top.length >= 1);
ok('stats lists actors', Array.isArray(st.actors) && st.actors.length >= 1);

const mine = audit.forUser('u_x');
ok('forUser returns an array', Array.isArray(mine) && mine.length >= 2);
ok('forUser only returns that actor or target', mine.every((i) => i.actorId === 'u_x' || i.targetId === 'u_x'));

// Secrets must never reach the log.
audit.record({ action: 'auth.login', actorId: 'u_z', actor: 'eve', detail: 'password=hunter2 token=abc123', meta: { apiKey: 'sk-live-1', nested: { password: 'p' } } });
const leak = audit.list({ q: 'eve' }).items[0];
ok('passwords are scrubbed from the detail', !JSON.stringify(leak).includes('hunter2'), JSON.stringify(leak.detail));
ok('API keys are scrubbed from meta', !JSON.stringify(leak).includes('sk-live-1'));

/* ------------------------------------------------------------------ *
 * 10. CSV export
 * ------------------------------------------------------------------ */
section('CSV export');

const csv = audit.csv(audit.list({ limit: 100 }).items);
const lines = csv.split('\r\n').filter(Boolean);
ok('the header row is present', lines[0].split(',').length >= 6);
ok('there is a row per entry', lines.length === audit.list({ limit: 100 }).items.length + 1);
ok('the CSV contains the action id', csv.includes('bot.created'));
ok('a cell containing a comma is quoted', audit.csv([{ action: 'x', detail: 'a, b' }]).includes('"a, b"'));
ok('a cell containing a quote is escaped', audit.csv([{ action: 'x', detail: 'say "hi"' }]).indexOf('""hi""') !== -1);

// Formula injection: a detail starting with "=" must not become a live formula.
audit.record({ action: 'auth.login', actorId: 'u_f', actor: 'frank', detail: '=1+1' });
const evil = audit.csv(audit.list({ q: 'frank' }).items);
ok('a leading = is neutralised', !/,=1\+1/.test(evil), evil);
ok('the neutralised cell is quoted', evil.includes('"=1+1"') || evil.includes("'=1+1") || !evil.includes('=1+1'));

/* ------------------------------------------------------------------ *
 * 11. Data export
 * ------------------------------------------------------------------ */
section('data export');

const carol = mkUser({ email: 'carol@example.com' });
db.data.bots.push({ id: 'b_carol', userId: carol.id, name: 'Carol bot', sessionId: 'sess-secret', createdAt: new Date().toISOString() });
db.data.usage[carol.id + ':2026-01'] = { messages: 12, ai: 3 };
carol.twoFactor = { enabled: true, secret: 'ABCDEF', backupCodes: [{ hash: 'x' }], devices: [{ hash: 'y' }] };

const out = accountdata.exportFor(carol);
const bundle = out.document;
ok('the bundle names the account', bundle.account && bundle.account.username === carol.username);
ok('the bundle lists the bots', Array.isArray(bundle.bots) && bundle.bots.some((b) => b.id === 'b_carol'));
ok('the WhatsApp session id is stripped', !JSON.stringify(bundle).includes('sess-secret'));
ok('the 2FA secret is stripped', !JSON.stringify(bundle).includes('ABCDEF'));
ok('the password hash is stripped', !JSON.stringify(bundle).includes('passwordHash'));
ok('the bundle has a generated timestamp', !!bundle.about.generatedAt);
ok('the bundle carries a filename', out.filename.includes(carol.username) && out.filename.endsWith('.json'));
ok('the bundle is JSON-serialisable', (() => { try { JSON.parse(JSON.stringify(bundle)); return true; } catch (e) { return false; } })());

/* ------------------------------------------------------------------ *
 * 12. Deletion grace period
 * ------------------------------------------------------------------ */
section('account deletion');

const dave = mkUser({ email: 'dave@example.com' });
ok('no deletion is pending', !accountdata.deletionOf(dave));
const req = accountdata.requestDeletion(dave, { reason: 'Too expensive' });
ok('requestDeletion returns a purge date', !!req && !!req.purgeAt);
eq('requestDeletion reports the grace period', req.days, 7);
ok('the grace period is 7 days', accountdata.GRACE_DAYS === 7);
eq('daysLeft starts at the grace period', accountdata.daysLeft(dave), 7);
ok('the reason is stored', accountdata.deletionOf(dave).reason === 'Too expensive');
ok('the user is not due yet', !accountdata.dueUsers().some((u) => u.id === dave.id));

const cancelled = accountdata.cancelDeletion(dave);
ok('cancelDeletion reports success', !!cancelled);
ok('nothing is pending after cancel', !accountdata.deletionOf(dave));

// A user whose grace period has elapsed is due, and purge removes them.
const erin = mkUser({ email: 'erin@example.com' });
db.data.bots.push({ id: 'b_erin', userId: erin.id, name: 'Erin bot', sessionId: 's', createdAt: new Date().toISOString() });
accountdata.requestDeletion(erin);
erin.deletion.purgeAt = Date.now() - DAY;
ok('an elapsed account is due', accountdata.dueUsers().some((u) => u.id === erin.id));

const purged = accountdata.purge(erin);
ok('purge reports success', !!purged && purged.ok !== false);
ok('the user record is gone', !db.findUserById(erin.id));
ok('their bots are gone', !db.data.bots.some((b) => b.userId === erin.id));

const frank = mkUser();
accountdata.requestDeletion(frank);
frank.deletion.purgeAt = Date.now() - DAY;
const swept = accountdata.runDue();
ok('runDue sweeps due accounts', Array.isArray(swept) && swept.length >= 1);
ok('runDue removed frank', !db.findUserById(frank.id));

/* ------------------------------------------------------------------ *
 * Report
 * ------------------------------------------------------------------ */
console.log('');
if (failures.length) {
  console.log(`${passed} passed, ${failures.length} failed\n`);
  for (const f of failures) console.log('  FAIL ' + f);
  process.exit(1);
}
console.log(`${passed} passed, 0 failed`);
try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* ignore */ }
