/**
 * Two-factor authentication for Ladybug Cloud — TOTP (RFC 6238) plus one-time
 * backup codes, "remember this browser" devices and short-lived login challenges.
 *
 * Everything here is dependency-free on purpose: the platform already runs on a
 * Render free instance, and adding `otplib` + `speakeasy` for 60 lines of HMAC
 * arithmetic would be a poor trade. The maths below is the RFC's own reference
 * algorithm, checked against the published test vectors in
 * `test/security-audit.test.js`.
 *
 * Design notes
 *   - Secrets live on the user record (`user.twoFactor.secret`) and therefore in
 *     db.json / MongoDB with the rest of the account. Nothing is sent anywhere:
 *     codes are verified locally, so a stolen phone number alone is not enough
 *     to sign in.
 *   - A code can only be used once. The time step it was accepted in is stored
 *     as `lastStep`, so replaying the same six digits inside the 30-second
 *     window fails. The same guard stops two concurrent logins from both
 *     succeeding with one code.
 *   - Backup codes are stored as SHA-256 hashes, are shown exactly once and are
 *     burned on use. Ten are issued, which is the usual compromise between
 *     "I lost my phone" and "I keep them in a drawer".
 *   - Trusted devices are also hashed: the browser keeps a random token in an
 *     httpOnly cookie, the server keeps only the digest and a human label, so a
 *     database leak cannot be replayed as a login.
 *   - Challenges are HMAC-signed with a key that lives beside the session
 *     secret. They are stateless (nothing to garbage-collect), expire in ten
 *     minutes and are bound to the user id, so a stolen challenge cannot be
 *     pointed at another account.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const db = require('./store');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

const STEP = 30;                 // seconds per code (RFC 6238 default)
const DIGITS = 6;
const WINDOW = 1;                // accept the previous and the next step
const SECRET_BYTES = 20;         // 160-bit secret, 32 base32 characters
const BACKUP_COUNT = 10;
const BACKUP_LEN = 10;           // 5-5, e.g. "K7F2Q-9XMA4"
const CHALLENGE_TTL = 10 * 60 * 1000;
const DEVICE_TTL = 30 * 86400000; // 30 days
const DEVICE_COOKIE = 'lb_td';
const MAX_DEVICES = 12;
const MAX_FAILS = 5;             // wrong codes before the account cools down
const FAIL_COOLDOWN = 15 * 60 * 1000;

/* ------------------------------------------------------------------ base32 */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/* --------------------------------------------------------------------- totp */

/** The six digits for a given counter (time step). Exported for the tests. */
function hotp(secret, counter) {
  const key = Buffer.isBuffer(secret) ? secret : base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const digest = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code = ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(code % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** Current code for a secret — used by the tests and by "send me a code" tools. */
function totp(secret, at = Date.now()) {
  return hotp(secret, Math.floor(at / 1000 / STEP));
}

function stepFor(at = Date.now()) {
  return Math.floor(at / 1000 / STEP);
}

/** Strip spaces/dashes people paste from their authenticator app. */
function normaliseCode(input) {
  return String(input == null ? '' : input).replace(/[^0-9]/g, '').slice(0, DIGITS);
}

/**
 * Verify a TOTP code.
 * Returns { ok, step } — `step` is the accepted time step, so the caller can
 * record it and refuse a replay.
 */
function verifyTotp(secret, code, { at = Date.now(), window = WINDOW, lastStep = 0 } = {}) {
  const want = normaliseCode(code);
  if (want.length !== DIGITS || !secret) return { ok: false };
  const centre = stepFor(at);
  for (let d = -window; d <= window; d += 1) {
    const step = centre + d;
    if (step <= lastStep) continue; // already used (or older than the last accepted step)
    const candidate = hotp(secret, step);
    // constant-time compare so the response time cannot be used as an oracle
    if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(want))) return { ok: true, step };
  }
  return { ok: false };
}

/* -------------------------------------------------------------- backup codes */

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1

function randomBackupCode() {
  let raw = '';
  for (let i = 0; i < BACKUP_LEN; i += 1) raw += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

const hashCode = (code) => crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');

function makeBackupCodes() {
  const plain = [];
  const stored = [];
  while (plain.length < BACKUP_COUNT) {
    const code = randomBackupCode();
    if (plain.includes(code)) continue;
    plain.push(code);
    stored.push({ hash: hashCode(code), usedAt: null });
  }
  return { plain, stored };
}

/** Burn a backup code. Returns true when it was valid and unused. */
function consumeBackupCode(tf, code) {
  const want = String(code || '').trim().toUpperCase();
  if (!want) return false;
  const digest = hashCode(want);
  const entry = (tf.backupCodes || []).find((b) => b.hash === digest && !b.usedAt);
  if (!entry) return false;
  entry.usedAt = Date.now();
  return true;
}

const backupCodesLeft = (tf) => (tf && tf.backupCodes ? tf.backupCodes.filter((b) => !b.usedAt).length : 0);

/* ---------------------------------------------------------------- challenges */

let cachedKey = null;

function challengeKey() {
  if (cachedKey) return cachedKey;
  if (process.env.TWO_FACTOR_KEY) {
    cachedKey = Buffer.from(process.env.TWO_FACTOR_KEY, 'hex');
    if (cachedKey.length === 32) return cachedKey;
  }
  const file = path.join(DATA_DIR, '.2fa-key');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length === 64) {
      cachedKey = Buffer.from(existing, 'hex');
      return cachedKey;
    }
  } catch (e) { /* first boot */ }
  const key = crypto.randomBytes(32);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  } catch (e) {
    console.error('[2fa] could not persist challenge key:', e.message);
  }
  cachedKey = key;
  return key;
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function sign(payload) {
  return crypto.createHmac('sha256', challengeKey()).update(payload).digest();
}

/** A stateless "password was right, now prove you have the phone" token. */
function issueChallenge(userId, { at = Date.now() } = {}) {
  const payload = b64url(JSON.stringify({ u: userId, e: at + CHALLENGE_TTL, n: crypto.randomBytes(8).toString('hex') }));
  return `${payload}.${b64url(sign(payload))}`;
}

/** Returns { userId, exp } for a valid token, or null. */
function readChallenge(token, { at = Date.now() } = {}) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, mac] = parts;
  const expected = b64url(sign(payload));
  if (mac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  let body;
  try {
    body = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch (e) {
    return null;
  }
  if (!body || !body.u || !body.e) return null;
  if (body.e <= at) return null;
  return { userId: body.u, exp: body.e };
}

/* ------------------------------------------------------------------ devices */

function deviceHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function listDevices(user, currentToken) {
  const tf = user && user.twoFactor;
  if (!tf) return [];
  const now = Date.now();
  const currentHash = currentToken ? deviceHash(currentToken) : null;
  return (tf.devices || [])
    .filter((d) => !d.expiresAt || d.expiresAt > now)
    .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
    .map((d) => ({
      id: d.id,
      label: d.label || 'Browser',
      createdAt: d.createdAt,
      lastUsedAt: d.lastUsedAt || null,
      expiresAt: d.expiresAt || null,
      current: !!(currentHash && d.hash === currentHash),
    }));
}

/** Issue a new trusted-device token. Returns { token, device }. */
function trustDevice(user, label, { at = Date.now() } = {}) {
  const tf = user.twoFactor || (user.twoFactor = {});
  tf.devices = Array.isArray(tf.devices) ? tf.devices : [];
  // keep the list bounded: drop the oldest expired/extra entries first
  tf.devices = tf.devices.filter((d) => !d.expiresAt || d.expiresAt > at).slice(-(MAX_DEVICES - 1));
  const token = crypto.randomBytes(32).toString('hex');
  const device = {
    id: crypto.randomBytes(6).toString('hex'),
    hash: deviceHash(token),
    label: String(label || 'Browser').slice(0, 60),
    createdAt: at,
    lastUsedAt: at,
    expiresAt: at + DEVICE_TTL,
  };
  tf.devices.push(device);
  return { token, device };
}

/** Match a cookie token against the stored digests. */
function matchDevice(user, token, { at = Date.now() } = {}) {
  const tf = user && user.twoFactor;
  if (!tf || !token || !Array.isArray(tf.devices)) return null;
  const digest = deviceHash(token);
  const device = tf.devices.find((d) => d.hash === digest && (!d.expiresAt || d.expiresAt > at));
  if (!device) return null;
  device.lastUsedAt = at;
  return device;
}

/**
 * Forget a remembered browser. Pass a device id, or the string 'all' to sign
 * every browser out ("Sign out everywhere else").
 */
function revokeDevice(user, id) {
  const tf = user && user.twoFactor;
  if (!tf || !Array.isArray(tf.devices)) return false;
  const before = tf.devices.length;
  if (String(id) === 'all') tf.devices = [];
  else tf.devices = tf.devices.filter((d) => d.id !== id);
  const changed = tf.devices.length !== before;
  if (changed) db.save();
  return changed;
}

/* -------------------------------------------------------------- account API */

const isEnabled = (user) => !!(user && user.twoFactor && user.twoFactor.enabled && user.twoFactor.secret);

function status(user) {
  const tf = (user && user.twoFactor) || {};
  return {
    enabled: isEnabled(user),
    enabledAt: tf.enabledAt || null,
    backupCodesLeft: backupCodesLeft(tf),
    backupCodesTotal: (tf.backupCodes || []).length,
    devices: listDevices(user),
    deviceDays: Math.round(DEVICE_TTL / 86400000),
    issuer: ISSUER,
    digits: DIGITS,
    period: STEP,
  };
}

const ISSUER = process.env.TWO_FACTOR_ISSUER || 'Ladybug Cloud';

/** otpauth:// URI for authenticator apps (manual entry or QR by the user). */
function otpauthUrl(user, secret) {
  const label = encodeURIComponent(`${ISSUER}:${user.username}`);
  const params = new URLSearchParams({
    secret,
    issuer: ISSUER,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * Start enrolment: generate a secret and keep it *pending* on the user record.
 * Nothing is enforced until `enable()` confirms a code, so a user who closes the
 * tab half-way through is not locked out of their own account.
 */
function begin(user) {
  const secret = base32Encode(crypto.randomBytes(SECRET_BYTES));
  const tf = user.twoFactor || {};
  user.twoFactor = {
    ...tf,
    pendingSecret: secret,
    pendingAt: Date.now(),
  };
  db.save();
  return { secret, otpauth: otpauthUrl(user, secret), digits: DIGITS, period: STEP, issuer: ISSUER };
}

/**
 * Finish enrolment. Returns { ok, backupCodes } or { ok:false, error }.
 * The backup codes are returned in plain text exactly once.
 */
function enable(user, code, { at = Date.now() } = {}) {
  const tf = user.twoFactor || {};
  const secret = tf.pendingSecret;
  if (!secret) return { ok: false, error: 'Start the setup again — the secret has expired.', code: 'no-pending' };
  const check = verifyTotp(secret, code, { at, lastStep: 0 });
  if (!check.ok) return { ok: false, error: 'That code is not right. Check the clock on your phone and try the newest code.', code: 'bad-code' };
  const { plain, stored } = makeBackupCodes();
  user.twoFactor = {
    enabled: true,
    secret,
    enabledAt: at,
    lastStep: check.step,
    backupCodes: stored,
    devices: Array.isArray(tf.devices) ? tf.devices : [],
    fails: 0,
    lockedUntil: 0,
  };
  delete user.twoFactor.pendingSecret;
  delete user.twoFactor.pendingAt;
  db.save();
  return { ok: true, backupCodes: plain };
}

function disable(user) {
  user.twoFactor = { enabled: false };
  db.save();
  return { ok: true };
}

function regenerateBackupCodes(user) {
  const { plain, stored } = makeBackupCodes();
  user.twoFactor.backupCodes = stored;
  db.save();
  return plain;
}

/**
 * Verify a login code (TOTP or backup code) with a small brute-force guard.
 * Returns { ok, method } | { ok:false, error, code, lockedUntil }.
 */
function verify(user, input, { at = Date.now() } = {}) {
  const tf = user.twoFactor || {};
  if (!isEnabled(user)) return { ok: false, error: 'Two-factor is not switched on for this account.', code: 'not-enabled' };
  if (tf.lockedUntil && tf.lockedUntil > at) {
    return {
      ok: false,
      error: `Too many wrong codes. Try again in ${Math.ceil((tf.lockedUntil - at) / 60000)} minute(s).`,
      code: 'locked',
      lockedUntil: tf.lockedUntil,
    };
  }

  const typed = String(input == null ? '' : input).trim();
  // A backup code has a dash; anything else is treated as six digits.
  if (typed.includes('-') || typed.length > DIGITS) {
    if (consumeBackupCode(tf, typed)) {
      tf.fails = 0;
      db.save();
      return { ok: true, method: 'backup', left: backupCodesLeft(tf) };
    }
  } else {
    const check = verifyTotp(tf.secret, typed, { at, lastStep: tf.lastStep || 0 });
    if (check.ok) {
      tf.lastStep = check.step;
      tf.fails = 0;
      db.save();
      return { ok: true, method: 'totp' };
    }
  }

  tf.fails = (tf.fails || 0) + 1;
  if (tf.fails >= MAX_FAILS) {
    tf.fails = 0;
    tf.lockedUntil = at + FAIL_COOLDOWN;
    db.save();
    return { ok: false, error: 'Too many wrong codes. Two-factor is paused for 15 minutes.', code: 'locked', lockedUntil: tf.lockedUntil };
  }
  db.save();
  return { ok: false, error: 'That code is not right.', code: 'bad-code', attemptsLeft: MAX_FAILS - tf.fails };
}

module.exports = {
  // primitives (also used by the tests)
  base32Encode,
  base32Decode,
  hotp,
  totp,
  stepFor,
  verifyTotp,
  normaliseCode,
  hashCode,
  // enrolment
  isEnabled,
  status,
  begin,
  enable,
  disable,
  verify,
  regenerateBackupCodes,
  backupCodesLeft,
  otpauthUrl,
  // challenges
  issueChallenge,
  readChallenge,
  // devices
  trustDevice,
  matchDevice,
  revokeDevice,
  listDevices,
  DEVICE_COOKIE,
  DEVICE_TTL,
  CHALLENGE_TTL,
  // tuning constants, surfaced so callers and tests need not hard-code them
  STEP,
  DIGITS,
  WINDOW,
  MAX_FAILS,
  FAIL_COOLDOWN,
  BACKUP_COUNT,
};
