/**
 * Tests for the Command Center insights engine (lib/insights.js).
 *
 *   - healthScore()      weighted factors, grade bands, missing-data handling
 *   - hourlySeries()     aggregation across bots, gaps stay gaps
 *   - activitySeries()   day bucketing
 *   - overview()         shape, no secrets, alerts ordering, honest empties
 *
 * Runs against a throwaway DATA_DIR so db.json never touches the repo.
 *
 * Run: node test/insights.test.js
 */
const os = require('os');
const path = require('path');
const fs = require('fs');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ladybug-insights-test-'));
process.env.DATA_DIR = DATA;

const db = require('../lib/store');
const insights = require('../lib/insights');

let passed = 0;
const failures = [];

function ok(name, cond, detail) {
  if (cond) { passed += 1; return; }
  failures.push(`${name}${detail ? ` → ${detail}` : ''}`);
}
function eq(name, got, want) {
  ok(name, got === want, `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}
function section(t) { console.log(`\n— ${t}`); }

const HOUR = 60 * 60 * 1000;

/* --------------------------------------------------------------- healthScore */

section('healthScore: perfect fleet');
{
  const h = insights.healthScore({
    fleet: [
      { running: true, hasSession: true, uptime24: 100 },
      { running: true, hasSession: true, uptime24: 100 },
    ],
    crashes24h: 0,
    memMB: 120,
    twoFactor: true,
  });
  eq('score is 100', h.score, 100);
  eq('grade is A+', h.grade, 'A+');
  eq('six factors', h.factors.length, 6);
  ok('every factor is full marks', h.factors.every((f) => f.score === 1));
}

section('healthScore: dead fleet');
{
  const h = insights.healthScore({
    fleet: [{ running: false, hasSession: false, uptime24: 0 }],
    crashes24h: 5,
    memMB: 900,
    twoFactor: false,
  });
  ok('score is low', h.score < 30, `score ${h.score}`);
  eq('grade is E', h.grade, 'E');
  const uptime = h.factors.find((f) => f.id === 'uptime');
  eq('uptime factor is zero', uptime.score, 0);
}

section('healthScore: no data yet is not a failure');
{
  const h = insights.healthScore({ fleet: [], crashes24h: 0, memMB: null, twoFactor: false });
  ok('score is a number', typeof h.score === 'number');
  ok('score is not zero for a brand new account', h.score > 0, `score ${h.score}`);
  const up = h.factors.find((f) => f.id === 'uptime');
  ok('uptime says not sampled', /not sampled/i.test(up.note));
}

section('healthScore: grade bands');
{
  const band = (uptime, running, twoFactor) =>
    insights.healthScore({
      fleet: [{ running, hasSession: true, uptime24: uptime }],
      crashes24h: 0,
      memMB: 150,
      twoFactor,
    }).grade;
  ok('A band', ['A+', 'A'].includes(band(100, true, true)), band(100, true, true));
  ok('C or D band', ['C', 'D'].includes(band(70, false, false)), band(70, false, false));
}

/* --------------------------------------------------------------- series */

section('hourlySeries');
{
  const nowHour = Math.floor(Date.now() / HOUR);
  const bots = [
    { uptime: { [nowHour]: [30, 60] } },
    { uptime: { [nowHour]: [60, 60] } },
  ];
  const s = insights.hourlySeries(bots);
  eq('24 buckets', s.length, 24);
  const last = s[s.length - 1];
  eq('aggregated 90 of 120 minutes', last.pct, 75);
  ok('earlier buckets are null, not zero', s[0].pct === null);
}

section('activitySeries');
{
  const s = insights.activitySeries('nobody', 14);
  eq('14 buckets', s.length, 14);
  ok('all empty for an unknown user', s.every((x) => x.n === 0));
  ok('buckets are ordered oldest first', s[0].t < s[13].t);
}

/* --------------------------------------------------------------- overview */

section('overview: shape');
{
  const user = {
    id: 'u_insight',
    username: 'insight',
    isAdmin: false,
    plan: 'free',
    coins: 40,
    createdAt: new Date().toISOString(),
    trialEndsAt: Date.now() + 5 * 86400000,
  };
  db.data.users.push(user);
  db.data.bots.push({
    id: 'bot_insight_1',
    userId: user.id,
    name: 'Test Bot',
    sessionId: 'Ladybug!supersecretvalue',
    createdAt: Date.now(),
    status: 'stopped',
  });

  const out = insights.overview(user);

  ok('has health', out.health && typeof out.health.score === 'number');
  ok('has totals', out.totals && out.totals.bots === 1);
  ok('has series', out.series && out.series.uptime.length === 24 && out.series.activity.length === 14);
  ok('has alerts array', Array.isArray(out.alerts));
  ok('has fleet array', Array.isArray(out.fleet) && out.fleet.length === 1);
  eq('fleet entry carries no session id', Object.prototype.hasOwnProperty.call(out.fleet[0], 'sessionId'), false);
  ok('payload never leaks the session string', JSON.stringify(out).indexOf('supersecretvalue') === -1);
  ok('usage is present or null', out.usage === null || typeof out.usage === 'object');
}

section('overview: alerts are prioritised');
{
  const user = db.data.users[db.data.users.length - 1];
  const out = insights.overview(user);
  const rank = { critical: 0, warn: 1, info: 2 };
  let ordered = true;
  for (let i = 1; i < out.alerts.length; i++) {
    if (rank[out.alerts[i].severity] < rank[out.alerts[i - 1].severity]) ordered = false;
  }
  ok('critical before warn before info', ordered);
  ok('stopped bot is flagged', out.alerts.some((a) => /stopped/i.test(a.title)));
  ok('2FA off is flagged', out.alerts.some((a) => a.id === '2fa'));
  ok('every alert has an action link', out.alerts.every((a) => typeof a.href === 'string' && a.href.startsWith('#')));
}

section('overview: missing session is critical');
{
  const user = {
    id: 'u_nosession',
    username: 'nosession',
    plan: 'free',
    coins: 0,
    createdAt: new Date().toISOString(),
  };
  db.data.users.push(user);
  db.data.bots.push({ id: 'bot_nosession', userId: user.id, name: 'Ghost', createdAt: Date.now() });
  const out = insights.overview(user);
  const a = out.alerts.find((x) => x.id === 'session:bot_nosession');
  ok('session alert exists', !!a);
  eq('session alert is critical', a && a.severity, 'critical');
}

/* ------------------------------------------------------------------ report */

fs.rmSync(DATA, { recursive: true, force: true });

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
}
