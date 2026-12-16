/** Drive storage must not block the event loop or accept uploads that would fill the disk. */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-guard-'));
process.env.DATA_DIR = tmp;
process.env.STORAGE_TOTAL_GB = '1';
process.env.STORAGE_USER_GB = '0.1';
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const storage = require('../lib/storage');
  ok(storage.MAX_FILE_MB === 100 || storage.MAX_FILE_MB === 2048, 'default max file size is set');
  const user = { id: 'u1', isAdmin: false };

  // lots of files: reads must be served from cache and never walk the tree twice in a row
  const dir = path.join(tmp, 'storage', 'u', 'u1', 'a', 'b');
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(dir, `f${i}.png`), Buffer.alloc(1000));
  const first = storage.userUsed('u1');
  ok(first === 300000, 'first read is exact: ' + first);
  fs.writeFileSync(path.join(dir, 'new.png'), Buffer.alloc(5000));
  ok(storage.userUsed('u1') === 300000, 'second read inside the TTL is cached (no re-walk)');
  const t0 = Date.now(); for (let i = 0; i < 2000; i++) { storage.userUsed('u1'); storage.breakdown('u1'); storage.platform(); }
  ok(Date.now() - t0 < 500, '6000 repeated reads stay cheap: ' + (Date.now() - t0) + 'ms');
  await wait(100);
  const bd = storage.breakdown('u1'); await wait(300);
  ok(storage.breakdown('u1').images >= 0, 'breakdown returns an object');
  ok(storage.userUsed('u1', true) === 300000, 'forced refresh returns the stale value immediately');
  await wait(300);
  ok(storage.userUsed('u1') === 305000, 'background refresh picked up the new file');

  // upload guard
  ok(storage.uploadBlocker(user, 1000) === null, 'small upload allowed');
  ok(/Not enough space/.test(storage.uploadBlocker(user, 200 * 1024 * 1024)), 'over-quota upload refused before writing');
  ok(/too large/.test(storage.uploadBlocker({ id: 'u1', isAdmin: true }, storage.MAX_FILE_MB * 1024 * 1024 * 25)), 'absurd upload refused');
  console.log(`storage-guard: ${pass} checks passed`);
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
