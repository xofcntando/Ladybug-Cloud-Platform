/** Disk cleaner: removes only stale scratch files and never touches real data. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { create } = require('../lib/disk-cleaner');

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  \u2713 ' + name); };

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-test-'));
const tmp = path.join(root, 'tmp'); const data = path.join(root, 'data'); const home = path.join(root, 'home');
const storage = path.join(data, 'storage');
for (const d of [tmp, data, home, path.join(storage, '.tmp'), path.join(storage, 'u', '1'), path.join(data, 'sessions'), path.join(data, 'ledger', 'b1'), path.join(home, '.npm', '_logs'), path.join(home, '.npm', '_cacache'), path.join(home, '.npm-cache', '_cacache'), path.join(home, '.npm-cache', '_logs'), path.join(home, '.cache'), path.join(home, '.tmp'), path.join(data, 'logs')]) fs.mkdirSync(d, { recursive: true });

const write = (p, ageHours, size = 1000) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, Buffer.alloc(size, 1));
  const t = new Date(Date.now() - ageHours * 3600 * 1000);
  fs.utimesSync(p, t, t);
  // a folder's own mtime follows its newest change, so age the folders we created too
  let d = path.dirname(p);
  while (d.startsWith(root) && d !== root && !fs.readdirSync(d).some((n) => path.join(d, n) !== p && !fs.statSync(path.join(d, n)).isDirectory() && Date.now() - fs.statSync(path.join(d, n)).mtimeMs < ageHours * 3600 * 1000 - 1000)) { fs.utimesSync(d, t, t); d = path.dirname(d); if (d === tmp || d === data || d === home || d === storage) break; }
};

console.log('\nDisk cleaner');
write(path.join(tmp, 'ytv-1.mp4'), 5);              // stale scratch -> removed
write(path.join(tmp, 'ytv-2.mp4'), 0.01);           // fresh scratch -> kept
write(path.join(tmp, 'ytdlp-abc', 'a.part'), 5);    // stale folder -> removed
write(path.join(tmp, 'ladybug-yt-cookies.txt'), 99); // not a scratch pattern -> kept
write(path.join(tmp, 'unrelated.log'), 99);          // not ours -> kept
write(path.join(tmp, 'ladybug_b1', 'old.bin'), 5);   // per-bot stale -> removed
write(path.join(tmp, 'ladybug_b1', 'new.bin'), 0.01);// per-bot fresh -> kept
write(path.join(storage, '.tmp', 'upload.bin'), 5);  // stale upload -> removed
write(path.join(storage, 'u', '1', 'my-file.pdf'), 999); // USER DATA -> kept
write(path.join(data, 'db.json'), 999);              // DB -> kept
write(path.join(data, 'sessions', 'abc.json'), 999); // login session -> kept
write(path.join(data, 'sessions', 'abc.json.tmp'), 5);// stale write temp -> removed
write(path.join(data, 'ledger', 'b1', 'chat.jsonl'), 999); // chat ledger -> kept
write(path.join(home, '.npm', '_logs', 'x.log'), 48);// stale npm log -> removed
write(path.join(home, '.npm', '_cacache', 'blob'), 1);// npm cache -> kept unless disk is full
write(path.join(home, '.npm-cache', '_cacache', 'blob2'), 1);      // panel npm cache -> same rule
write(path.join(home, '.npm-cache', '_logs', 'y.log'), 48);        // panel npm log -> removed
write(path.join(home, '.cache', 'node-gyp', 'hdr'), 96);           // panel build cache -> 3d+ goes
write(path.join(home, '.cache', 'fresh', 'hdr'), 1);               // fresh cache -> kept
write(path.join(home, '.tmp', 'scratch.bin'), 48);                 // panel scratch -> 24h+ goes
write(path.join(data, 'logs', 'old.log'), 24 * 10);                // app log 10d old -> removed
write(path.join(data, 'logs', 'today.log'), 1);                    // app log 1h old -> kept

let pct = 40;
const cleaner = create({ dataDir: data, tmpDir: tmp, homeDir: home, storageDir: storage, highPct: 85,
  diskInfo: () => ({ totalBytes: 100, freeBytes: 100 - pct }) });
const has = (p) => fs.existsSync(p);

ok('normal sweep removes stale scratch only', () => {
  const r = cleaner.clean();
  assert.strictEqual(r.deep, false);
  assert.ok(!has(path.join(tmp, 'ytv-1.mp4')));
  assert.ok(!has(path.join(tmp, 'ytdlp-abc')));
  assert.ok(!has(path.join(tmp, 'ladybug_b1', 'old.bin')));
  assert.ok(!has(path.join(storage, '.tmp', 'upload.bin')));
  assert.ok(!has(path.join(data, 'sessions', 'abc.json.tmp')));
  assert.ok(!has(path.join(home, '.npm', '_logs', 'x.log')));
  assert.ok(r.freedBytes >= 6000, 'freed ' + r.freedBytes);
});
ok('fresh scratch and unrelated files are kept', () => {
  assert.ok(has(path.join(tmp, 'ytv-2.mp4')));
  assert.ok(has(path.join(tmp, 'ladybug_b1', 'new.bin')));
  assert.ok(has(path.join(tmp, 'ladybug-yt-cookies.txt')));
  assert.ok(has(path.join(tmp, 'unrelated.log')));
});
ok('user data, database, sessions and ledger are never touched', () => {
  assert.ok(has(path.join(storage, 'u', '1', 'my-file.pdf')));
  assert.ok(has(path.join(data, 'db.json')));
  assert.ok(has(path.join(data, 'sessions', 'abc.json')));
  assert.ok(has(path.join(data, 'ledger', 'b1', 'chat.jsonl')));
});
ok('npm cache survives a normal sweep', () => assert.ok(has(path.join(home, '.npm', '_cacache', 'blob'))));
ok('panel caches: stale build cache, panel scratch and old logs go; fresh ones stay', () => {
  assert.ok(!has(path.join(home, '.npm-cache', '_logs', 'y.log')));
  assert.ok(!has(path.join(home, '.cache', 'node-gyp')));
  assert.ok(has(path.join(home, '.cache', 'fresh')));
  assert.ok(!has(path.join(home, '.tmp', 'scratch.bin')));
  assert.ok(!has(path.join(data, 'logs', 'old.log')));
  assert.ok(has(path.join(data, 'logs', 'today.log')));
});
ok('a nearly full disk triggers a deep sweep (fresher scratch + npm cache)', () => {
  pct = 92;
  write(path.join(tmp, 'ytv-3.mp4'), 0.5); // 30 min old
  const r = cleaner.clean();
  assert.strictEqual(r.deep, true);
  assert.ok(!has(path.join(tmp, 'ytv-3.mp4')));
  assert.ok(!has(path.join(home, '.npm', '_cacache')));
  assert.ok(has(path.join(storage, 'u', '1', 'my-file.pdf')));
});
ok('the last 10 minutes of scratch is still protected in a deep sweep', () => {
  assert.ok(has(path.join(tmp, 'ytv-2.mp4')));
});
ok('a deep sweep drops every package cache, including the panel ones', () => {
  assert.ok(!has(path.join(home, '.npm-cache', '_cacache')));
});
ok('the low-free-space trigger is ignored on a tiny volume (unit tests, overlays)', () => {
  const tiny = create({ dataDir: data, tmpDir: tmp, homeDir: home, storageDir: storage, highPct: 99,
    freeMb: 512, diskInfo: () => ({ totalBytes: 100, freeBytes: 60 }) });
  assert.strictEqual(tiny.clean().deep, false);
});
ok('the low-free-space trigger fires on a real volume', () => {
  const big = create({ dataDir: data, tmpDir: tmp, homeDir: home, storageDir: storage, highPct: 99,
    freeMb: 512, diskInfo: () => ({ totalBytes: 10 * 1024 ** 3, freeBytes: 100 * 1024 ** 2 }) });
  const r = big.clean();
  assert.strictEqual(r.deep, true);
  assert.strictEqual(r.reason, 'timer');
});
ok('status reports disk usage and the last run', () => {
  const s = cleaner.status();
  assert.strictEqual(s.disk.usedPct, 92);
  assert.ok(s.last && s.last.deep === true);
});

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} passed, 0 failed`);
