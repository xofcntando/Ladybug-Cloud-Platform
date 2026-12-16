/**
 * Cookie security mode (lib/cookies.js).
 *
 * The panel deployment was unreachable in a way that looked like a wrong
 * password: NODE_ENV=production + COOKIE_SECURE=true marked the session cookie
 * `Secure`, so the browser threw it away over http://195.123.189.239:25589 and
 * every request after the login came back "Not authenticated".
 *
 * The fix is a per-request decision: `auto` (the new default) only sets Secure
 * when the request itself arrived over TLS, which keeps the panel IP, a LAN
 * address and the Cloudflare/Render HTTPS path all working from one build.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  \u2713 ' + name); };

const root = path.join(__dirname, '..');
const MODULE = require.resolve('../lib/cookies');

/** Load lib/cookies.js with a specific COOKIE_SECURE value. */
function load(value) {
  if (value === undefined) delete process.env.COOKIE_SECURE;
  else process.env.COOKIE_SECURE = value;
  delete require.cache[MODULE];
  return require(MODULE);
}

/** A request as express hands it over, optionally behind a proxy. */
function req({ secure = false, proto } = {}) {
  const headers = {};
  if (proto !== undefined) headers['x-forwarded-proto'] = proto;
  return { secure, headers };
}

console.log('\nCookie security mode');

ok('the default is auto', () => {
  const c = load(undefined);
  assert.strictEqual(c.mode(), 'auto');
});

ok('auto: plain http is not secure', () => {
  const c = load(undefined);
  assert.strictEqual(c.isSecureRequest(req()), false);
});

ok('auto: a direct TLS request is secure', () => {
  const c = load(undefined);
  assert.strictEqual(c.isSecureRequest(req({ secure: true })), true);
});

ok('auto: X-Forwarded-Proto https is secure (Render / Cloudflare)', () => {
  const c = load(undefined);
  assert.strictEqual(c.isSecureRequest(req({ proto: 'https' })), true);
});

ok('auto: only the first hop of a forwarded chain counts', () => {
  const c = load(undefined);
  assert.strictEqual(c.isSecureRequest(req({ proto: 'https, http' })), true);
  assert.strictEqual(c.isSecureRequest(req({ proto: 'http, https' })), false);
});

ok('auto: the header is case and space tolerant', () => {
  const c = load(undefined);
  assert.strictEqual(c.isSecureRequest(req({ proto: ' HTTPS ' })), true);
});

ok('auto: an http forwarded proto stays insecure', () => {
  const c = load(undefined);
  assert.strictEqual(c.isSecureRequest(req({ proto: 'http' })), false);
});

ok('auto: a missing request is not secure rather than throwing', () => {
  const c = load(undefined);
  assert.strictEqual(c.isSecureRequest(null), false);
  assert.strictEqual(c.isSecureRequest(undefined), false);
  assert.strictEqual(c.isSecureRequest({}), false);
});

ok('true / always / 1 / yes force Secure even over http', () => {
  for (const v of ['true', 'always', '1', 'yes', 'TRUE', 'Always']) {
    const c = load(v);
    assert.strictEqual(c.mode(), 'always', v + ' should mean always');
    assert.strictEqual(c.isSecureRequest(req()), true, v);
    assert.strictEqual(c.isSecureRequest(null), true, v);
  }
});

ok('false / never / 0 / no drop Secure even over https', () => {
  for (const v of ['false', 'never', '0', 'no', 'FALSE', 'Never']) {
    const c = load(v);
    assert.strictEqual(c.mode(), 'never', v + ' should mean never');
    assert.strictEqual(c.isSecureRequest(req({ secure: true, proto: 'https' })), false, v);
  }
});

ok('an unknown value falls back to auto instead of guessing', () => {
  for (const v of ['', 'maybe', 'on', 'off']) {
    const c = load(v);
    assert.strictEqual(c.mode(), 'auto', JSON.stringify(v));
  }
});

ok('forwardedProto reads the raw header', () => {
  const c = load(undefined);
  assert.strictEqual(c.forwardedProto(req({ proto: 'https' })), 'https');
  assert.strictEqual(c.forwardedProto({ headers: {} }), '');
  assert.strictEqual(c.forwardedProto(null), '');
});

ok('app.js uses the shared module and keeps no private copy', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.ok(/require\('\.\/lib\/cookies'\)/.test(app), 'app.js should require lib/cookies');
  assert.ok(!/function isSecureRequest\s*\(/.test(app), 'app.js should not define its own isSecureRequest');
  assert.ok(!/const COOKIE_SECURE\s*=/.test(app), 'app.js should not read COOKIE_SECURE itself');
});

ok('the session cookie is decided per request, not frozen at boot', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.ok(/secure:\s*false/.test(app), 'the static cookie config must not force Secure');
  assert.ok(/req\.session\.cookie\.secure\s*=\s*isSecureRequest\(req\)/.test(app));
});

ok('the remember-this-browser cookie follows the same rule', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const fn = app.split('function setCookie')[1].split('function clearCookie')[0];
  assert.ok(/isSecureRequest\(req\)/.test(fn), 'setCookie must consult isSecureRequest');
  assert.ok(/HttpOnly/.test(fn) && /SameSite=Lax/.test(fn));
});

ok('.env.example documents the three modes', () => {
  const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  assert.ok(/COOKIE_SECURE=auto/.test(env), '.env.example should default to auto');
  assert.ok(/COOKIE_SECURE=true/.test(env) && /COOKIE_SECURE=false/.test(env));
});

console.log(`\n${pass} passed, 0 failed\n`);
