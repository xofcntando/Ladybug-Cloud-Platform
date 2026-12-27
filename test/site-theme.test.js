/** Site themes: presets, auto season, contrast warnings, countdown targets, client wiring. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-theme-'));
const theme = require('../lib/theme');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0;
const ok = (n, fn) => { fn(); pass++; console.log('  \u2713 ' + n); };
const at = (d) => Date.parse(d + 'T12:00:00Z');

console.log('\nPresets');
ok('has 15 presets including the new ones', () => {
  for (const id of ['ladybug', 'ocean', 'neon', 'sakura', 'easter', 'lunar', 'diwali', 'summer']) assert.ok(theme.PRESETS[id], id);
  assert.ok(Object.keys(theme.PRESETS).length >= 15);
});
ok('every preset passes WCAG AA readability', () => {
  for (const [id, p] of Object.entries(theme.PRESETS)) assert.deepStrictEqual(theme.checkContrast(p.vars), [], id);
});
ok('every effect a preset uses is a known effect', () => {
  for (const p of Object.values(theme.PRESETS)) for (const k of Object.keys(p.effects)) assert.ok(theme.EFFECTS.includes(k), k);
});
ok('contrast check flags unreadable colours', () => {
  assert.strictEqual(theme.checkContrast({ text: '#222222', bg: '#1a1a1a' }).length, 1);
  assert.ok(theme.contrast('#000000', '#ffffff') > 20.9);
});

console.log('\nAuto season');
ok('calendar picks the right season', () => {
  const m = { '2026-12-27': 'newyear', '2027-01-02': 'newyear', '2026-12-10': 'christmas', '2026-11-27': 'blackfriday', '2026-04-04': 'easter', '2026-10-28': 'halloween', '2027-02-10': 'valentine', '2026-06-01': null };
  for (const [d, e] of Object.entries(m)) assert.strictEqual(theme.autoSeason(at(d)), e, d);
});
ok('auto mode is opt-in and falls back to the chosen preset', () => {
  assert.strictEqual(theme.resolved(at('2026-12-10')).preset, 'default');
  theme.update({ preset: 'ocean', auto: { enabled: true } });
  assert.strictEqual(theme.resolved(at('2026-12-10')).preset, 'christmas');
  assert.strictEqual(theme.resolved(at('2026-06-01')).preset, 'ocean');
  theme.update({ auto: { enabled: false } });
  assert.strictEqual(theme.resolved(at('2026-12-10')).preset, 'ocean');
});

console.log('\nUpdates');
ok('new effects are accepted, unknown ones ignored', () => {
  theme.update({ effects: { fireworks: true, petals: true, evil: true } });
  const e = theme.resolved().effects;
  assert.strictEqual(e.fireworks, true); assert.strictEqual(e.petals, true); assert.strictEqual(e.evil, undefined);
});
ok('admin() reports readability warnings for bad colours', () => {
  theme.update({ vars: { text: '#2a2a2a' } });
  assert.ok(theme.admin().warnings.length > 0);
  theme.reset();
  assert.deepStrictEqual(theme.admin().warnings, []);
});
ok('countdown targets exist for Easter and Black Friday', () => {
  theme.update({ preset: 'easter' });
  const t = theme.resolved(at('2026-03-01')).target;
  assert.strictEqual(new Date(t.ts).toISOString().slice(0, 10), '2026-04-05');
  theme.update({ preset: 'blackfriday' });
  assert.strictEqual(new Date(theme.resolved(at('2026-10-01')).target.ts).toISOString().slice(0, 10), '2026-11-27');
  theme.reset();
});

console.log('\nClient wiring');
ok('theme.js handles light mode, new effects and avoids needless rebuilds', () => {
  const js = read('public/js/theme.js');
  for (const k of ['fireworks', 'petals', 'lanterns', 'bubbles', 'MutationObserver', 'lastSig', 'ACCENT']) assert.ok(js.includes(k), k);
});
ok('bundle contains the new effect styles and the service worker was bumped', () => {
  assert.ok(read('public/css/bundle.css').includes('fxRise'));
  assert.ok(/ladybug-v6\d-themes/.test(read('public/sw.js')));
});
console.log('\n' + pass + ' passed');
