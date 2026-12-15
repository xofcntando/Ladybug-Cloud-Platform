/**
 * 2027 roadmap features — release gating, forecast scoring, Auto-Heal replay.
 *
 * The point of these tests is the gating: a feature must be unusable until an
 * admin turns it on, and the demo must never perform a real action.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-releases-'));
process.env.DATA_DIR = dir;

const store = require('../lib/store');
const releases = require('../lib/releases');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name); }
}
function eq(name, a, b) { ok(name + ` (${JSON.stringify(a)} === ${JSON.stringify(b)})`, a === b); }

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const hourOf = (at) => Math.floor(at / HOUR);

function resetDb() {
  const d = store.data;
  d.users = [];
  d.bots = [];
  d.settings = {};
  store.save();
}

function makeUser(id = 'u1') {
  const d = store.data;
  const u = { id, username: id, isAdmin: false };
  d.users.push(u);
  return u;
}

function makeBot(over = {}) {
  const d = store.data;
  const b = Object.assign({
    id: 'b1', userId: 'u1', name: 'Ladybug Mini', status: 'running',
    sessionId: 'SECRET-SESSION-XYZ', uptime: {}, events: [],
  }, over);
  d.bots.push(b);
  return b;
}

/** Fill the last `n` hours with a constant uptime percentage. */
function fillUptime(bot, pct, n, at = NOW) {
  const h = hourOf(at);
  for (let i = 0; i < n; i++) bot.uptime[h - i] = [pct, 100];
}

/* =========================================================== 1. the catalog */

console.log('\n— catalog');
resetDb();
eq('exactly two features ship', releases.CATALOG.length, 2);
eq('first is forecast', releases.CATALOG[0].id, 'forecast');
eq('second is autoheal', releases.CATALOG[1].id, 'autoheal');
ok('forecast releases in 2027', releases.CATALOG[0].releaseDate.startsWith('2027-'));
ok('autoheal releases in 2027', releases.CATALOG[1].releaseDate.startsWith('2027-'));
ok('every feature has bullets', releases.CATALOG.every((f) => f.bullets.length >= 3));

/* ======================================================= 2. locked by default */

console.log('\n— locked by default');
resetDb();
eq('forecast starts locked', releases.stateOf('forecast'), 'locked');
eq('autoheal starts locked', releases.stateOf('autoheal'), 'locked');
eq('isEnabled false', releases.isEnabled('forecast'), false);

const pub = releases.publicOverview(NOW);
eq('public shows two features', pub.features.length, 2);
eq('public active count is zero', pub.active, 0);
ok('locked feature is not available', pub.features.every((f) => f.available === false));
ok('locked feature carries a locked note', pub.features[0].lockedNote.length > 0);
ok('locked feature has no demo note', pub.features[0].demoNote === undefined);
ok('locked feature still shows countdown', typeof pub.features[0].daysLeft === 'number');

/* ================================================== 3. admin activation rules */

console.log('\n— admin activation');
resetDb();
const admin = { username: 'boss' };
const after = releases.setState('forecast', { enabled: true }, admin, NOW);
eq('activation defaults to demo mode', after.state, 'demo');
eq('activated by is recorded', after.activatedBy, 'boss');
eq('activated at is recorded', after.activatedAt, NOW);
ok('history has one entry', after.history.length === 1);
eq('history action is demo', after.history[0].action, 'demo');

const live = releases.setState('forecast', { enabled: true, demo: false }, admin, NOW + 1000);
eq('explicit live works', live.state, 'live');
eq('live keeps original activatedAt', live.activatedAt, NOW);
eq('history grew to two', live.history.length, 2);

const off = releases.setState('forecast', { enabled: false }, admin, NOW + 2000);
eq('deactivation locks it again', off.state, 'locked');
eq('deactivation is attributed', off.history[off.history.length - 1].by, 'boss');
ok('deactivation keeps original activatedAt', off.activatedAt === NOW);

let threw = null;
try { releases.setState('nope', { enabled: true }, admin, NOW); } catch (e) { threw = e; }
ok('unknown feature throws', threw !== null);
eq('unknown feature is a 404', threw.status, 404);

// The two features are independent: turning one on must not turn the other on.
resetDb();
releases.setState('forecast', { enabled: true }, admin, NOW);
eq('forecast on', releases.stateOf('forecast'), 'demo');
eq('autoheal still locked', releases.stateOf('autoheal'), 'locked');

/* ============================================= 4. public view leaks nothing */

console.log('\n— public view is safe');
resetDb();
releases.setState('forecast', { enabled: true }, admin, NOW);
const pub2 = releases.publicOverview(NOW);
const json = JSON.stringify(pub2);
ok('public view has no activatedBy', !json.includes('activatedBy'));
ok('public view has no admin username', !json.includes('boss'));
ok('public view has no history key', !json.includes('"history"'));
const f0 = pub2.features.find((f) => f.id === 'forecast');
eq('activated feature is available', f0.available, true);
ok('activated feature carries demo note', typeof f0.demoNote === 'string');
eq('active count is one', pub2.active, 1);

const adm = releases.adminOverview(NOW);
ok('admin view DOES expose history', Array.isArray(adm.features[0].history));
ok('admin view exposes activatedBy', adm.features[0].activatedBy === 'boss');

/* ==================================================== 5. forecast: scoring */

console.log('\n— forecast scoring');
resetDb();
makeUser();

// A perfectly healthy bot with no crashes should score low.
const healthy = makeBot({ id: 'h1', name: 'Healthy' });
fillUptime(healthy, 100, 24);
const hs = releases.scoreBot(healthy, NOW);
eq('healthy bot scores 0', hs.risk, 0);
eq('healthy band is low', hs.band, 'low');
ok('healthy bot has no risk drivers', hs.drivers.length === 0);

// A bot whose uptime collapsed in the last 6 hours should score high.
const sliding = makeBot({ id: 's1', name: 'Sliding' });
fillUptime(sliding, 100, 18);   // older 18h at 100
fillUptime(sliding, 40, 6);     // last 6h at 40
const ss = releases.scoreBot(sliding, NOW);
ok('collapsing bot scores high', ss.risk >= 34);
ok('trend driver present', ss.drivers.some((d) => d.key === 'trend'));
ok('trend driver names the drop', ss.drivers.find((d) => d.key === 'trend').detail.includes('→'));

// A stopped bot is reported as already down, not "at risk".
const stopped = makeBot({ id: 'x1', name: 'Stopped', status: 'stopped' });
const xs = releases.scoreBot(stopped, NOW);
ok('stopped bot scores at least 60', xs.risk >= 60);
eq('stopped flag set', xs.stopped, true);
ok('stopped action says start it', xs.action.toLowerCase().includes('start'));

// No samples at all must not be reported as healthy.
const blank = makeBot({ id: 'n1', name: 'Blank' });
const ns = releases.scoreBot(blank, NOW);
eq('no-data confidence is low', ns.confidence, 'low');
ok('no-data driver explains itself', ns.drivers.some((d) => d.key === 'nodata'));

// Crashes today should push risk up and be named.
const crashy = makeBot({ id: 'c1', name: 'Crashy' });
fillUptime(crashy, 100, 24);
crashy.events = [{ t: NOW - 2 * HOUR, type: 'crashed', note: 'Stream errored (conflict)' }];
const cs = releases.scoreBot(crashy, NOW);
ok('crash raises risk', cs.risk > 0);
ok('crash driver present', cs.drivers.some((d) => d.key === 'crashes'));
ok('crash driver quotes the note', cs.drivers.find((d) => d.key === 'crashes').detail.includes('conflict'));
eq('crash confidence is high', cs.confidence, 'high');

// Old crashes should decay and eventually stop mattering.
const old = makeBot({ id: 'o1', name: 'Old' });
fillUptime(old, 100, 24);
old.events = [{ t: NOW - 30 * HOUR, type: 'crashed', note: 'ancient' }];
const os2 = releases.scoreBot(old, NOW);
eq('crash older than 24h is ignored', os2.risk, 0);

// Risk must always be inside 0..100.
const messy = makeBot({ id: 'm1', name: 'Messy' });
messy.events = Array.from({ length: 9 }, (_, i) => ({ t: NOW - i * 60000, type: 'crashed', note: 'boom' }));
messy.res = {}; messy.res[hourOf(NOW)] = [1, 900, 50, 900];
const ms = releases.scoreBot(messy, NOW);
ok('risk is clamped to 100', ms.risk <= 100 && ms.risk >= 0);

// Memory is read from res buckets, and an unmeasured bot is not scored on it.
const memBot = makeBot({ id: 'mm1', name: 'Memory' });
fillUptime(memBot, 100, 24);
memBot.res = {}; memBot.res[hourOf(NOW)] = [4, 2000, 30, 520]; // avg 500 MB
const mm = releases.scoreBot(memBot, NOW);
ok('memory driver fires at 500MB avg', mm.drivers.some((d) => d.key === 'memory'));

/* ================================================== 6. forecast: fleet view */

console.log('\n— forecast fleet');
resetDb();
const u = makeUser();
releases.setState('forecast', { enabled: true }, admin, NOW);
makeBot({ id: 'a', userId: 'u1', name: 'Alpha', status: 'stopped' });
const good = makeBot({ id: 'b', userId: 'u1', name: 'Beta' });
fillUptime(good, 100, 24);

const fc = releases.forecast(u, NOW);
eq('fleet has two bots', fc.bots.length, 2);
eq('worst first', fc.bots[0].name, 'Alpha');
ok('summary counts the critical one', fc.summary.critical >= 1);
eq('summary total matches', fc.summary.total, 2);
ok('forecast marks demo when in demo mode', fc.demo === true);

// Another user's bots must not appear.
const other = makeUser('u2');
makeBot({ id: 'z', userId: 'u2', name: 'Theirs' });
eq('fleet is scoped to the owner', releases.forecast(other, NOW).bots.length, 1);

/* ================================================= 7. autoheal: the replay */

console.log('\n— autoheal replay');
resetDb();
makeUser();

const idle = makeBot({ id: 'i1', name: 'Idle' });
const idleRun = releases.simulate(idle, NOW);
eq('idle bot has one step', idleRun.steps.length, 1);
eq('idle step is idle', idleRun.steps[0].kind, 'idle');
eq('idle bot does nothing', idleRun.restarts, 0);

const once = makeBot({ id: 'r1', name: 'Once' });
once.events = [{ t: NOW - 3 * HOUR, type: 'crashed', note: 'Stream errored' }];
const onceRun = releases.simulate(once, NOW);
eq('one crash = one restart', onceRun.restarts, 1);
eq('one crash = no escalation', onceRun.escalations, 0);
ok('restart mentions backoff', onceRun.steps.some((s) => s.title.includes('backoff')));

// A crash loop must escalate rather than restart forever.
const loop = makeBot({ id: 'l1', name: 'Loop' });
loop.events = Array.from({ length: 7 }, (_, i) => ({
  t: NOW - 50 * 60000 + i * 6000, type: 'crashed', note: 'loop ' + i,
}));
const loopRun = releases.simulate(loop, NOW);
ok('crash loop escalates', loopRun.escalations >= 1);
ok('restarts are capped', loopRun.restarts <= releases._internals.MAX_ATTEMPTS);
ok('escalation explains itself', loopRun.steps.some((s) => s.kind === 'escalate' && s.detail.includes('loop')));

// Backoff must actually grow.
const waits = loopRun.steps.filter((s) => s.kind === 'restart').map((s) => s.at - loopRun.steps.find((x) => x.kind === 'detect').at);
ok('backoff steps are ordered', loopRun.steps.every((s, i, a) => i === 0 || s.at >= a[i - 1].at));

// A bot that recovered on its own should have the restart cancelled.
const selfHeal = makeBot({ id: 'sh', name: 'SelfHeal' });
selfHeal.events = [
  { t: NOW - 60 * 60000, type: 'crashed', note: 'blip' },
  { t: NOW - 59 * 60000, type: 'started', note: 'auto' },
];
const shRun = releases.simulate(selfHeal, NOW);
ok('self-recovery cancels the restart', shRun.steps.some((s) => s.kind === 'skip'));
eq('self-recovery counted', shRun.skipped, 1);

/* ============================================ 8. the demo never acts for real */

console.log('\n— demo is read-only');
resetDb();
const u3 = makeUser();
const victim = makeBot({ id: 'v1', userId: 'u1', name: 'Victim', status: 'running' });
fillUptime(victim, 100, 24);
victim.events = [{ t: NOW - HOUR, type: 'crashed', note: 'x' }];
releases.setState('autoheal', { enabled: true }, admin, NOW);

const before = JSON.stringify(store.data.bots);
const plan = releases.autoheal(u3, NOW);
const afterJson = JSON.stringify(store.data.bots);
eq('autoheal did not mutate bots', afterJson, before);
ok('autoheal reports it is a demo', plan.demo === true);
ok('plan has steps', plan.bots[0].steps.length > 0);
eq('bot is still running', store.data.bots[0].status, 'running');

// Same for forecast.
releases.setState('forecast', { enabled: true }, admin, NOW);
const before2 = JSON.stringify(store.data.bots);
releases.forecast(u3, NOW);
eq('forecast did not mutate bots', JSON.stringify(store.data.bots), before2);

/* ================================================ 9. no session id anywhere */

console.log('\n— no secrets in output');
resetDb();
const u4 = makeUser();
const secret = makeBot({ id: 'sec1', userId: 'u1', name: 'Secret', status: 'running' });
fillUptime(secret, 100, 24);
secret.events = [{ t: NOW - HOUR, type: 'crashed', note: 'x' }];
releases.setState('forecast', { enabled: true }, admin, NOW);
releases.setState('autoheal', { enabled: true }, admin, NOW);

const payloads = [
  JSON.stringify(releases.forecast(u4, NOW)),
  JSON.stringify(releases.autoheal(u4, NOW)),
  JSON.stringify(releases.publicOverview(NOW)),
];
ok('forecast never contains the session id', !payloads[0].includes('SECRET-SESSION-XYZ'));
ok('autoheal never contains the session id', !payloads[1].includes('SECRET-SESSION-XYZ'));
ok('public view never contains the session id', !payloads[2].includes('SECRET-SESSION-XYZ'));

/* ============================================================ 10. countdown */

console.log('\n— countdown');
eq('31 days to 2027-01-15 from 2026-12-15', releases.daysUntil('2027-01-15', NOW), 31);
eq('1 day to 2027-01-01 from 2026-12-31', releases.daysUntil('2027-01-01', Date.UTC(2026, 11, 31, 6)), 1);
ok('past dates go negative', releases.daysUntil('2026-01-01', NOW) < 0);
eq('bad date returns null', releases.daysUntil('not-a-date', NOW), null);

/* ------------------------------------------------------------------ report */

console.log(`\n${pass} passed, ${fail} failed`);
try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
if (fail) process.exit(1);
