/**
 * Bot-runner lease (lib/leader.js).
 *
 * Two Ladybug Cloud instances on one MongoDB (Render + the X Systems panel) both
 * used to start the same WhatsApp session, so WhatsApp answered
 * "Stream Errored (conflict)" and both bots reconnect-looped forever. The lease
 * makes exactly one instance the runner.
 *
 * The Mongo path needs a live cluster, so these checks cover the parts that decide
 * behaviour on a single host: no MongoDB (always the runner), RUN_BOTS=off
 * (never the runner), the status shape, and the guard in bots.start().
 */
const assert = require('assert');
const path = require('path');
const { execFileSync } = require('child_process');

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  \u2713 ' + name); };

const root = path.join(__dirname, '..');

/** Run a snippet in a child process with a clean environment. */
function inChild(code, env = {}) {
  const base = { PATH: process.env.PATH, HOME: process.env.HOME };
  const out = execFileSync(process.execPath, ['-e', code], {
    cwd: root,
    env: { ...base, ...env },
    encoding: 'utf8',
    timeout: 30000,
  });
  return out.trim();
}

console.log('\nBot-runner lease');

ok('without MongoDB the instance is the runner (single-host installs keep working)', () => {
  const out = inChild(`
    const leader = require('./lib/leader');
    leader.start().then((s) => {
      console.log(JSON.stringify({ leader: leader.isLeader(), enabled: s.enabled, reason: s.reason }));
    });
  `);
  const r = JSON.parse(out.split('\n').pop());
  assert.strictEqual(r.leader, true);
  assert.strictEqual(r.enabled, false, 'no MongoDB means the lease is not used');
  assert.match(r.reason, /single instance/);
});

ok('RUN_BOTS=off forces standby mode', () => {
  const out = inChild(`
    const leader = require('./lib/leader');
    leader.start().then(() => {
      const s = leader.status();
      console.log(JSON.stringify({ leader: leader.isLeader(), reason: s.reason, forcedOff: s.forcedOff }));
    });
  `, { RUN_BOTS: 'off' });
  const r = JSON.parse(out.split('\n').pop());
  assert.strictEqual(r.leader, false);
  assert.strictEqual(r.forcedOff, true);
  assert.match(r.reason, /RUN_BOTS=off/);
});

ok('status carries the lease timings and this instance id', () => {
  const out = inChild(`
    const leader = require('./lib/leader');
    console.log(JSON.stringify(leader.status()));
  `, { LEADER_RENEW_MS: '5000', LEADER_LEASE_MS: '20000', BOT_RUNNER_PRIORITY: '10' });
  const s = JSON.parse(out.split('\n').pop());
  assert.strictEqual(s.renewMs, 5000);
  assert.strictEqual(s.leaseMs, 20000);
  assert.strictEqual(s.priority, 10);
  assert.ok(s.me && s.me.length > 5, 'instance id');
});

ok('a lease shorter than two renewals is clamped up', () => {
  const out = inChild(`
    const leader = require('./lib/leader');
    console.log(JSON.stringify(leader.status()));
  `, { LEADER_RENEW_MS: '10000', LEADER_LEASE_MS: '1000' });
  const s = JSON.parse(out.split('\n').pop());
  assert.ok(s.leaseMs >= s.renewMs * 2, 'lease must outlive a missed renewal');
});

ok('bots.start() refuses to open a socket on a standby instance', () => {
  const out = inChild(`
    const bots = require('./lib/bots');
    const r = bots.start({ id: 'probe', name: 'Probe', sessionId: 'Ladybug!x', status: 'running' });
    console.log(JSON.stringify(r));
  `, { RUN_BOTS: 'off' });
  const r = JSON.parse(out.split('\n').pop());
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.standby, true);
  assert.match(r.error, /another Ladybug Cloud instance/i);
});

ok('the watchdog and resume paths are gated on the lease', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(src, /function botWatchdog\(\) \{\s*\n\s*if \(!leader\.isLeader\(\)\) return;/, 'watchdog not gated');
  assert.match(src, /if \(!leader\.isLeader\(\)\) \{ console\.log\('\[boot\] no longer the bot runner/, 'resume loop not gated');
  assert.match(src, /onLose:[\s\S]{0,200}bots\.stopAll\(\)/, 'losing the lease must stop the bots here');
});

ok('the lease is released on shutdown so a standby can take over', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(src, /leader\.release\(\)/);
});

ok('admin stats expose who is running the bots', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(src, /botRunner: leader\.status\(\)/);
});

ok('an unreachable lease DB means standby, never "I am the only instance"', () => {
  // The panel's link to Atlas is slow. Treating a timeout as "no MongoDB" would make it
  // start the bots while Render is still running them: the conflict loop all over again.
  const out = inChild(`
    process.env.LEADER_MONGO_TIMEOUT_MS = '3000';
    const leader = require('./lib/leader');
    leader.start().then(() => {
      const s = leader.status();
      console.log(JSON.stringify({ leader: s.leader, connected: s.connected, reason: s.reason }));
      return leader.release();
    }).then(() => process.exit(0));
  `, { MONGODB_URI: 'mongodb://127.0.0.1:1/none', ENABLE_MONGO: '1' });
  const r = JSON.parse(out.split('\n').pop());
  assert.strictEqual(r.leader, false, 'must not claim leadership');
  assert.strictEqual(r.connected, false);
  assert.match(r.reason, /cannot reach MongoDB/);
  assert.match(r.reason, /standby/);
});

ok('a failed connection is not cached, so the next tick can still join', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(root, 'lib/leader.js'), 'utf8');
  assert.ok(!/if \(!URI \|\| client\) return/.test(src), 'the old client cache bug is back');
  assert.match(src, /try \{ await c\.close\(\); \} catch \(x\)/, 'a failed client must be closed');
  assert.match(src, /connecting = null/, 'the in-flight guard must be cleared');
  assert.match(src, /function scheduleRetry\(\)/, 'a failed connect must be retried soon');
});

ok('the connection timeout is generous enough for a slow panel link', () => {
  const out = inChild(`
    const leader = require('./lib/leader');
    console.log(JSON.stringify(leader.status()));
  `, { MONGODB_URI: 'mongodb://127.0.0.1:1/none', ENABLE_MONGO: '1' });
  const s = JSON.parse(out.split('\n').pop());
  assert.ok(s.connectTimeoutMs >= 15000, 'connect timeout is ' + s.connectTimeoutMs + 'ms');
  assert.strictEqual(s.connected, false);
});

ok('an admin can force this instance to become the bot runner', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(root, 'lib/leader.js'), 'utf8');
  assert.match(src, /async function takeover\(\)/, 'takeover missing');
  assert.match(src, /module\.exports = \{[^}]*takeover/, 'takeover not exported');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(app, /app\.post\('\/api\/admin\/bot-runner\/takeover', requireAdmin/);
});

ok('a stale heartbeat lets a standby take over despite clock skew', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(root, 'lib/leader.js'), 'utf8');
  assert.match(src, /heartbeatAt: \{ \$lt: new Date\(Date\.now\(\) - LEASE_MS \* 2\) \}/);
});

console.log(`\n${pass} checks passed`);
