/**
 * Panel storage backup test. Pure checks always run; the live round-trip against a real
 * Pterodactyl/Hydrodactyl panel runs only when PANEL_URL, PANEL_API_KEY and PANEL_SERVER_ID are set.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-sync-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.BOT_DIR = path.join(tmp, 'bot');
process.env.PANEL_DIR = '/ladybug-test-' + Date.now();
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const live = !!(process.env.PANEL_URL && process.env.PANEL_API_KEY && process.env.PANEL_SERVER_ID);
let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const R = process.env.PANEL_DIR;

(async () => {
  if (!live) {
    ['PANEL_URL', 'PANEL_API_KEY', 'PANEL_SERVER_ID', 'HYDRO_API_KEY'].forEach((k) => delete process.env[k]);
    const ps = require('../lib/panel-sync');
    ok(!ps.enabled(), 'disabled without env');
    const s = await ps.restore();
    ok(s.enabled === false && s.ready === false, 'restore is a no-op when disabled');
    ps.pushDb('{}'); ok(true, 'pushDb is a no-op when disabled');
    console.log(`panel-sync: ${pass} checks passed (live round-trip skipped: no PANEL_* env)`);
    return;
  }

  const ps = require('../lib/panel-sync');
  ok(ps.enabled(), 'enabled with env');
  fs.writeFileSync(path.join(process.env.DATA_DIR, 'db.json'), JSON.stringify({ meta: { savedAt: 100 }, users: [], bots: [] }));
  const s = await ps.restore();
  ok(s.ready, 'restore marks ready: ' + s.lastError);

  const botId = 'testbot1';
  const sd = path.join(process.env.BOT_DIR, 'session_' + botId), dd = path.join(process.env.BOT_DIR, 'data_' + botId);
  fs.mkdirSync(sd, { recursive: true }); fs.mkdirSync(path.join(dd, 'media'), { recursive: true });
  fs.writeFileSync(path.join(sd, 'creds.json'), '{"k":1}');
  fs.writeFileSync(path.join(dd, 'groups.json'), '{"g":2}');
  fs.writeFileSync(path.join(dd, 'media', 'skip.dat'), 'x');
  ok(await ps.backupBot(botId, true), 'bot state uploaded');

  const db = { meta: { savedAt: Date.now() }, users: [{ id: 'u1' }], bots: [{ id: botId }] };
  ps.pushDb(JSON.stringify(db));
  await ps.flush();
  const remote = JSON.parse((await ps.get(R + '/db.json')).toString());
  ok(remote.users[0].id === 'u1', 'db.json round-trips');

  fs.rmSync(sd, { recursive: true }); fs.rmSync(dd, { recursive: true });
  ok((await ps.restoreBot(botId)) === 2, 'two files restored (media skipped)');
  ok(fs.readFileSync(path.join(sd, 'creds.json'), 'utf8') === '{"k":1}', 'session creds restored');
  ok(!fs.existsSync(path.join(dd, 'media')), 'media not zipped');
  ok((await ps.get(R + '/nope.bin')) === null, 'missing file -> null');

  await ps.put(R + '/o.txt', 'one'); await ps.put(R + '/o.txt', 'two');
  ok((await ps.get(R + '/o.txt')).toString() === 'two', 'overwrite replaces content');

  await ps.del(R + '/o.txt'); await ps.del(R + '/db.json'); await ps.del(R + '/bots/' + botId + '.zip');
  await ps.close();
  console.log(`panel-sync: ${pass} checks passed (live panel)`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
