/**
 * Panel backup boot behaviour (lib/panel-sync.js) against a fake panel.
 *
 * The production symptom was `panelBackup.ready:false` with
 * `lastError: "panel GET files/list -> 504"`: the panel's proxy hiccuped once while
 * the daemon was busy, the old code treated that as fatal, and the backup stayed off
 * for the rest of the run - so the next redeploy had nothing to restore from.
 *
 * These checks run a real HTTP server that answers like a Pterodactyl/Hydrodactyl
 * panel and prove that:
 *   - a single 5xx is retried and the boot restore still succeeds,
 *   - a panel that is down at boot leaves the app running and is retried in the
 *     background until it answers (never "off until restart"),
 *   - a 4xx (bad key) is not retried pointlessly,
 *   - a hung request times out with status 0 instead of hanging the boot,
 *   - a 5xx on the listing is never mistaken for "file missing".
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-boot-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.BOT_DIR = path.join(tmp, 'bot');
process.env.PANEL_DIR = '/ladybug-boot';
process.env.PANEL_TIMEOUT_MS = '1000';
process.env.PANEL_RETRIES = '3';
process.env.PANEL_RETRY_DELAYS = '50,100';
process.env.PANEL_LOOP_MS = '100000';
process.env.PANEL_FIRST_TICK_MS = '150';
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

let pass = 0;
const ok = async (name, fn) => { await fn(); pass++; console.log('  \u2713 ' + name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------ fake panel */
let mode = 'ok'; // ok | flaky | down | auth | hang
let listCalls = 0;
let flakyLeft = 0;
const REMOTE = {
  '/ladybug-boot/db.json': JSON.stringify({ meta: { savedAt: Date.now() + 60000 }, users: [{ id: 'u1' }], bots: [{ id: 'b1' }] }),
  '/ladybug-boot/sessions.json': JSON.stringify({ sessions: { abc: { cookie: {} } }, secret: 's3cret', at: Date.now() }),
};

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type });
    res.end(body === undefined ? '' : body);
  };

  if (u.pathname.startsWith('/dl/')) {
    const file = decodeURIComponent(u.pathname.slice(3));
    if (!REMOTE[file]) return send(404, 'no');
    return send(200, REMOTE[file], 'application/octet-stream');
  }
  if (u.pathname === '/up') return send(204);

  if (!u.pathname.startsWith('/api/client/servers/wings/srv1/')) return send(404, '{}');
  const route = u.pathname.split('/').pop();

  if (route === 'create-folder') return send(204);
  if (route === 'upload') return send(200, JSON.stringify({ attributes: { url: `http://127.0.0.1:${server.address().port}/up` } }));

  if (route === 'list') {
    listCalls++;
    if (mode === 'hang') return; // never answers: exercises the per-request timeout
    if (mode === 'down') return send(504, 'gateway timeout');
    if (mode === 'auth') return send(401, '{"errors":[]}');
    if (mode === 'flaky' && flakyLeft > 0) { flakyLeft--; return send(504, 'gateway timeout'); }
    const dir = u.searchParams.get('directory') || '/';
    const files = Object.keys(REMOTE)
      .filter((f) => path.posix.dirname(f) === dir)
      .map((f) => ({ attributes: { name: path.posix.basename(f), is_file: true, size: REMOTE[f].length } }));
    return send(200, JSON.stringify({ data: files }));
  }
  if (route === 'download') {
    const file = u.searchParams.get('file');
    if (!REMOTE[file]) return send(404, '{}');
    return send(200, JSON.stringify({ attributes: { url: `http://127.0.0.1:${server.address().port}/dl${file}` } }));
  }
  send(404, '{}');
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.PANEL_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.PANEL_API_KEY = 'test-key';
  process.env.PANEL_SERVER_ID = 'srv1';
  process.env.PANEL_DAEMON = 'wings';

  const ps = require('../lib/panel-sync');

  console.log('\nPanel backup boot');

  await ok('one 504 from the panel proxy is retried, not fatal', async () => {
    mode = 'flaky';
    flakyLeft = 1;
    listCalls = 0;
    const s = await ps.restore();
    assert.strictEqual(s.ready, true, 'restore should recover: ' + s.lastError);
    assert.ok(listCalls >= 2, 'the listing should have been retried (calls: ' + listCalls + ')');
    assert.strictEqual(s.attempts, 0, 'a recovered restore clears the attempt counter');
  });

  await ok('the restored db.json comes from the panel', async () => {
    const db = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'db.json'), 'utf8'));
    assert.strictEqual(db.users[0].id, 'u1');
    assert.deepStrictEqual(ps.status().restored, { users: 1, bots: 1 });
  });

  await ok('a 4xx is not retried three times', async () => {
    mode = 'auth';
    listCalls = 0;
    const s = await ps.restore();
    assert.strictEqual(s.ready, false);
    assert.ok(/401/.test(s.lastError), 'lastError should name the status: ' + s.lastError);
    assert.strictEqual(listCalls, 1, 'a bad key must fail fast (calls: ' + listCalls + ')');
  });

  await ok('a panel that is down at boot does not throw and does not give up', async () => {
    mode = 'down';
    const s = await ps.restore();
    assert.strictEqual(s.ready, false, 'not ready while the panel is down');
    assert.ok(s.attempts >= 1, 'the failure is counted');
    assert.ok(/504/.test(s.lastError), 'lastError names the 504: ' + s.lastError);
    assert.ok(s.lastErrorAt > 0, 'lastErrorAt is stamped');
    assert.strictEqual(s.dir, '/ladybug-boot');
  });

  await ok('the background loop reconnects on its own once the panel answers', async () => {
    mode = 'ok';
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && !ps.status().ready) await sleep(50);
    const s = ps.status();
    assert.strictEqual(s.ready, true, 'the loop should have reconnected');
    assert.strictEqual(s.attempts, 0, 'a successful retry resets the counter');
    assert.strictEqual(s.lastError, null);
  });

  await ok('a hung request times out with status 0 instead of hanging the boot', async () => {
    mode = 'hang';
    const started = Date.now();
    let err = null;
    try { await ps.exists('/ladybug-boot/db.json'); } catch (e) { err = e; }
    const took = Date.now() - started;
    assert.ok(err, 'a hung panel must surface as an error');
    assert.strictEqual(err.status, 0, 'timeouts carry status 0 so they stay retryable');
    assert.ok(/timeout after 1000ms/.test(err.message), 'message names the timeout: ' + err.message);
    assert.ok(took < 6000, 'the boot is not held hostage (took ' + took + 'ms)');
    mode = 'ok';
  });

  await ok('status() always reports the shape the admin panel reads', async () => {
    const s = ps.status();
    for (const k of ['enabled', 'ready', 'lastPushAt', 'lastRestoreAt', 'restored', 'lastError', 'lastErrorAt', 'attempts', 'dir']) {
      assert.ok(k in s, 'status is missing ' + k);
    }
    assert.strictEqual(typeof s.ready, 'boolean');
  });

  await ok('exists() treats a 5xx as an error, never as "file missing"', async () => {
    mode = 'down';
    let threw = null;
    try { await ps.exists('/ladybug-boot/db.json'); } catch (e) { threw = e; }
    assert.ok(threw, 'a 504 on the listing must throw');
    assert.strictEqual(threw.status, 504);
    mode = 'ok';
  });

  await ok('exists() returns false only for a real 404', async () => {
    assert.strictEqual(await ps.exists('/ladybug-boot/nothing-here.json'), false);
    assert.strictEqual(await ps.exists('/ladybug-boot/db.json'), true);
  });

  await ps.close();
  server.close();
  console.log(`\n${pass} passed, 0 failed\n`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch (x) { /* ignore */ }
  process.exit(1);
});
