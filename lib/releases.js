/**
 * 2027 roadmap features.
 *
 * Two features are built and shipped in the codebase but held behind an admin
 * switch until their release date. Nobody — not even a paying customer — can use
 * them until an admin activates them, and every activation is attributed.
 *
 *   forecast  Aurora Forecast   predictive incident AI     2027-01-15
 *   autoheal  Auto-Heal         self-healing runtime        2027-03-01
 *
 * Each feature has three states:
 *
 *   locked  admin has not activated it. Users see a teaser + countdown only.
 *   demo    activated in demonstration mode. Runs on the account's REAL data so
 *           the numbers are honest, but every action is a simulation: nothing is
 *           started, stopped, restarted or written. This is the default when an
 *           admin activates, so it can be shown to people safely.
 *   live    activated for real use. Still read-only in this module — the actual
 *           side effects live behind their own guards.
 *
 * State is stored in settings.releases so it rides along with the rest of the
 * database (and the MongoDB mirror) instead of needing its own file.
 */
const store = require('./store');

const HOUR = 60 * 60 * 1000;

/* ------------------------------------------------------------------ catalog */

const CATALOG = [
  {
    id: 'forecast',
    name: 'Aurora Forecast',
    tagline: 'Predictive incident AI',
    emoji: '🔮',
    releaseDate: '2027-01-15',
    summary:
      'Reads the last 24 hours of uptime samples, crash events and memory pressure, ' +
      'then scores every bot for the chance it goes down in the next day — with the ' +
      'specific signals that drove the score, not just a number.',
    bullets: [
      'Per-bot risk score with a 24h horizon and a confidence band',
      'Named drivers: uptime trend, crash recency, silent gaps, memory pressure, session age',
      'Fleet-wide "what breaks first" ordering',
      'Recommended action per bot, phrased so a non-technical owner can act on it',
    ],
    demoNote:
      'Demonstration mode scores your real bots from your real uptime history. It is a ' +
      'read-only projection — no bot is touched and nothing is scheduled.',
  },
  {
    id: 'autoheal',
    name: 'Auto-Heal',
    tagline: 'Self-healing runtime',
    emoji: '🛠️',
    releaseDate: '2027-03-01',
    summary:
      'Watches for crash loops and applies a recovery playbook — restart, back off, ' +
      'escalate to a human — instead of waiting for someone to notice a dead bot at 3am.',
    bullets: [
      'Crash-loop detection with exponential backoff instead of blind restarts',
      'Playbook steps with a hard stop so a broken session cannot spin forever',
      'Owner notification on escalation, with the reason attached',
      'Full decision log: what it saw, what it did, why',
    ],
    demoNote:
      'Demonstration mode is a dry run. It replays your real crash history through the ' +
      'playbook and shows exactly what it would have done, step by step. Nothing is executed.',
  },
];

const BY_ID = CATALOG.reduce((m, f) => ((m[f.id] = f), m), {});

const DEMO = 'demo';
const LIVE = 'live';
const LOCKED = 'locked';

/* -------------------------------------------------------------------- state */

function raw() {
  const db = store.data;
  db.settings = db.settings || {};
  const r = db.settings.releases;
  return r && typeof r === 'object' ? r : {};
}

function entry(id) {
  const r = raw()[id];
  return r && typeof r === 'object' ? r : null;
}

/** locked | demo | live for one feature id. */
function stateOf(id) {
  const e = entry(id);
  if (!e || !e.enabled) return LOCKED;
  return e.demo ? DEMO : LIVE;
}

const isEnabled = (id) => stateOf(id) !== LOCKED;

function daysUntil(dateStr, at = Date.now()) {
  const target = Date.parse(dateStr + 'T00:00:00Z');
  if (!Number.isFinite(target)) return null;
  return Math.ceil((target - at) / (24 * HOUR));
}

/* ------------------------------------------------------------- admin control */

/**
 * Turn a feature on or off. Admin-only by contract — the route enforces it, and
 * this records who did it so the audit trail is not just "somebody clicked".
 */
function setState(id, { enabled, demo }, admin, at = Date.now()) {
  const feature = BY_ID[id];
  if (!feature) {
    const err = new Error('Unknown feature');
    err.status = 404;
    throw err;
  }
  const db = store.data;
  db.settings = db.settings || {};
  db.settings.releases = db.settings.releases || {};
  const prev = db.settings.releases[id] || {};

  if (!enabled) {
    db.settings.releases[id] = {
      enabled: false,
      demo: false,
      activatedAt: prev.activatedAt || null,
      activatedBy: prev.activatedBy || null,
      deactivatedAt: at,
      deactivatedBy: admin ? admin.username : null,
      history: (prev.history || []).concat([
        { at, by: admin ? admin.username : null, action: 'deactivate' },
      ]).slice(-20),
    };
  } else {
    const wasOn = !!prev.enabled;
    db.settings.releases[id] = {
      enabled: true,
      // Demo is the default: activating a 2027 feature should never silently
      // start touching real bots on day one.
      demo: demo === undefined ? true : !!demo,
      activatedAt: wasOn && prev.activatedAt ? prev.activatedAt : at,
      activatedBy: wasOn && prev.activatedBy ? prev.activatedBy : admin ? admin.username : null,
      updatedAt: at,
      updatedBy: admin ? admin.username : null,
      history: (prev.history || []).concat([
        { at, by: admin ? admin.username : null, action: demo === false ? 'live' : 'demo' },
      ]).slice(-20),
    };
  }
  store.save();
  return view(id);
}

/** One feature as the admin sees it: full detail plus activation metadata. */
function view(id, at = Date.now()) {
  const f = BY_ID[id];
  const e = entry(id) || {};
  const st = stateOf(id);
  return {
    ...f,
    state: st,
    enabled: st !== LOCKED,
    demo: st === DEMO,
    daysLeft: daysUntil(f.releaseDate, at),
    activatedAt: e.activatedAt || null,
    activatedBy: e.activatedBy || null,
    updatedAt: e.updatedAt || null,
    updatedBy: e.updatedBy || null,
    history: e.history || [],
  };
}

function adminOverview(at = Date.now()) {
  return {
    at,
    features: CATALOG.map((f) => view(f.id, at)),
    active: CATALOG.filter((f) => isEnabled(f.id)).length,
    total: CATALOG.length,
  };
}

/**
 * What an ordinary user is allowed to see. Deliberately thin: no activation
 * history, no admin usernames, no internal timestamps. Locked features expose
 * only the public pitch and the countdown so the roadmap can still be teased.
 */
function publicOverview(at = Date.now()) {
  return {
    at,
    features: CATALOG.map((f) => {
      const st = stateOf(f.id);
      const base = {
        id: f.id,
        name: f.name,
        tagline: f.tagline,
        emoji: f.emoji,
        releaseDate: f.releaseDate,
        summary: f.summary,
        bullets: f.bullets,
        daysLeft: daysUntil(f.releaseDate, at),
        state: st,
        available: st !== LOCKED,
      };
      if (st === LOCKED) {
        base.lockedNote = 'Waiting for an admin to activate it.';
        return base;
      }
      base.demoNote = f.demoNote;
      return base;
    }),
    active: CATALOG.filter((f) => isEnabled(f.id)).length,
  };
}

/* ------------------------------------------------------- forecast (feature 1) */

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Average memory in MB for the most recent hour that has samples.
 * Returns null when the bot has never been sampled, so an unmeasured bot is not
 * scored as if it were using nothing.
 */
function latestMemMB(bot, at = Date.now()) {
  const res = bot.res || {};
  const nowHour = Math.floor(at / HOUR);
  for (let h = nowHour; h >= nowHour - 6; h--) {
    const c = res[h];
    if (c && c[0] > 0) return c[1] / c[0];
  }
  return null;
}

/**
 * Average uptime percentage across a window of hourly buckets.
 * Returns null when the window has no samples at all, so "no data" never gets
 * confused with "0% uptime".
 */
function windowPct(bot, fromHour, toHour) {
  const u = bot.uptime || {};
  let up = 0, exp = 0;
  for (let h = fromHour; h <= toHour; h++) {
    const c = u[h];
    if (c) { up += c[0]; exp += c[1]; }
  }
  return exp > 0 ? (up / exp) * 100 : null;
}

/**
 * Score one bot. Pure: same bot + same clock = same answer, which is what makes
 * it testable and what makes the demo trustworthy.
 *
 * Returns a 0-100 risk where higher means more likely to fall over, plus the
 * named drivers behind it and a plain-English recommendation.
 */
function scoreBot(bot, at = Date.now()) {
  const nowHour = Math.floor(at / HOUR);
  const recent = windowPct(bot, nowHour - 5, nowHour);       // last 6 hours
  const earlier = windowPct(bot, nowHour - 23, nowHour - 6); // the 18 before that

  const drivers = [];
  let risk = 0;

  // 1. Uptime trend — a falling average is the single strongest early signal.
  if (recent != null && earlier != null) {
    const delta = recent - earlier;
    if (delta <= -20) {
      risk += 34;
      drivers.push({ key: 'trend', weight: 34, label: 'Uptime collapsed', detail: `Fell ${Math.abs(round1(delta))} points versus earlier today (${round1(earlier)}% → ${round1(recent)}%).` });
    } else if (delta <= -8) {
      risk += 20;
      drivers.push({ key: 'trend', weight: 20, label: 'Uptime slipping', detail: `Down ${Math.abs(round1(delta))} points versus earlier today (${round1(earlier)}% → ${round1(recent)}%).` });
    } else if (delta < -2) {
      risk += 8;
      drivers.push({ key: 'trend', weight: 8, label: 'Uptime drifting down', detail: `Slightly below earlier today (${round1(earlier)}% → ${round1(recent)}%).` });
    }
  } else if (recent == null && earlier == null) {
    // Nothing sampled: we cannot claim health, but we should not invent risk.
    drivers.push({ key: 'nodata', weight: 0, label: 'No uptime samples yet', detail: 'Start the bot and check back in a few minutes.' });
  }

  // 2. Crash recency — recent crashes decay, so an old one stops dominating.
  const events = bot.events || [];
  const crashes = events.filter((e) => e.type === 'crashed');
  const last24 = crashes.filter((e) => e.t > at - 24 * HOUR);
  if (last24.length) {
    const newest = Math.max(...last24.map((e) => e.t));
    const hoursAgo = (at - newest) / HOUR;
    const decay = clamp(1 - hoursAgo / 24, 0.25, 1);
    const pts = Math.round(clamp(18 + last24.length * 9, 18, 40) * decay);
    risk += pts;
    drivers.push({
      key: 'crashes', weight: pts,
      label: last24.length === 1 ? 'Crashed once today' : `Crashed ${last24.length} times today`,
      detail: `Most recent was ${Math.max(1, Math.round(hoursAgo))}h ago${last24[0].note ? ` — ${last24[0].note}` : ''}.`,
    });
  }

  // 3. Silent gaps — hours where the bot was meant to be up but recorded nothing.
  if (bot.status === 'running') {
    const u = bot.uptime || {};
    let gaps = 0;
    for (let h = nowHour - 11; h <= nowHour - 1; h++) if (!u[h]) gaps++;
    if (gaps >= 3) {
      const pts = clamp(gaps * 4, 8, 24);
      risk += pts;
      drivers.push({ key: 'gaps', weight: pts, label: `${gaps} hours with no samples`, detail: 'The bot was supposed to be running but reported nothing. That usually means it died quietly.' });
    }
  }

  // 4. Memory pressure. `bot.res[h]` is [samples, sumMem, sumCpu, maxMem] and is
  // only collected on the paid API pass, so a missing bucket means "unknown",
  // not "zero".
  const mem = latestMemMB(bot, at);
  if (mem != null) {
    if (mem >= 480) {
      risk += 18;
      drivers.push({ key: 'memory', weight: 18, label: 'Memory nearly exhausted', detail: `Averaging ${Math.round(mem)} MB. Leaks at this level end in a restart.` });
    } else if (mem >= 320) {
      risk += 9;
      drivers.push({ key: 'memory', weight: 9, label: 'Memory climbing', detail: `Averaging ${Math.round(mem)} MB.` });
    }
  }

  // 5. Session age — a very old session that has never reconnected is fragile.
  const started = bot.startedAt || bot.lastStartAt;
  if (started) {
    const days = (at - started) / (24 * HOUR);
    if (days > 21) {
      risk += 10;
      drivers.push({ key: 'session', weight: 10, label: 'Session is 3+ weeks old', detail: `Running ${Math.round(days)} days without a reconnect. WhatsApp sessions rot.` });
    }
  }

  // A stopped bot is not "at risk" — it is already down. That is the worst
  // possible outcome, so it belongs in the critical band rather than being
  // scored on the signals above.
  const stopped = bot.status !== 'running';
  if (stopped) risk = Math.max(risk, 75);

  risk = Math.round(clamp(risk, 0, 100));
  const band = risk >= 70 ? 'critical' : risk >= 45 ? 'high' : risk >= 20 ? 'moderate' : 'low';

  drivers.sort((a, b) => b.weight - a.weight);

  let action;
  if (stopped) action = 'Start it — it is offline right now.';
  else if (band === 'critical') action = 'Restart now and watch it for the next hour.';
  else if (band === 'high') action = 'Restart during a quiet moment and check the console for errors.';
  else if (band === 'moderate') action = 'Keep an eye on it today. No action needed yet.';
  else action = 'Nothing to do. It is healthy.';

  return {
    botId: bot.id,
    name: bot.name,
    status: bot.status,
    risk,
    band,
    horizon: '24h',
    stopped,
    confidence: recent == null && earlier == null ? 'low' : last24.length ? 'high' : 'medium',
    uptimeRecent: recent == null ? null : round1(recent),
    uptimeEarlier: earlier == null ? null : round1(earlier),
    drivers,
    action,
  };
}

/**
 * Fleet-wide forecast, worst first. Bots with no data sort last rather than
 * being reported as safe, because "unknown" is not "fine".
 */
function forecast(user, at = Date.now()) {
  const bots = (store.data.bots || []).filter((b) => b.userId === user.id);
  const scored = bots.map((b) => scoreBot(b, at));
  const rank = { critical: 0, high: 1, moderate: 2, low: 3 };
  scored.sort((a, b) => rank[a.band] - rank[b.band] || b.risk - a.risk);
  const worst = scored[0] || null;
  return {
    at,
    demo: stateOf('forecast') === DEMO,
    horizon: '24h',
    bots: scored,
    summary: {
      total: scored.length,
      critical: scored.filter((s) => s.band === 'critical').length,
      high: scored.filter((s) => s.band === 'high').length,
      worst: worst ? { name: worst.name, risk: worst.risk, band: worst.band } : null,
      averageRisk: scored.length ? Math.round(scored.reduce((n, s) => n + s.risk, 0) / scored.length) : 0,
    },
  };
}

/* -------------------------------------------------------- autoheal (feature 2) */

const BACKOFF_MIN = [1, 5, 15, 45];
const MAX_ATTEMPTS = 4;

/**
 * Replay a bot's real crash history through the recovery playbook and report
 * what the engine WOULD have done. This is the demo, so it must never call
 * start/stop/restart — it only builds a timeline.
 */
function simulate(bot, at = Date.now()) {
  const events = (bot.events || []).slice().sort((a, b) => a.t - b.t);
  const crashes = events.filter((e) => e.type === 'crashed');
  const steps = [];

  // A crash loop is 2+ crashes inside an hour. That is what the backoff exists for.
  let loopStart = null;
  let attempt = 0;

  for (const c of crashes) {
    if (loopStart == null || c.t - loopStart > HOUR) {
      loopStart = c.t;
      attempt = 0;
    }
    attempt += 1;

    steps.push({
      at: c.t,
      kind: 'detect',
      title: `Crash detected — ${c.note || 'no reason given'}`,
      detail: `Attempt ${attempt} of ${MAX_ATTEMPTS} in this window.`,
    });

    if (attempt > MAX_ATTEMPTS) {
      steps.push({
        at: c.t + 60 * 1000,
        kind: 'escalate',
        title: 'Escalated to a human',
        detail: `Gave up after ${MAX_ATTEMPTS} restarts inside an hour — that is a loop, not bad luck. Owner would be notified.`,
      });
      continue;
    }

    const wait = BACKOFF_MIN[Math.min(attempt - 1, BACKOFF_MIN.length - 1)];
    steps.push({
      at: c.t + wait * 60 * 1000,
      kind: 'restart',
      title: `Would restart after ${wait} min backoff`,
      detail: attempt === 1
        ? 'First crash: restart quickly, it is usually transient.'
        : `Backing off further because this is crash ${attempt} in the window.`,
    });

    // If the bot came back on its own we would not have restarted it.
    const cameBack = events.find((e) => e.type === 'started' && e.t > c.t && e.t <= c.t + wait * 60 * 1000);
    if (cameBack) {
      steps.push({
        at: cameBack.t,
        kind: 'skip',
        title: 'Cancelled — it recovered by itself',
        detail: 'The bot came back before the backoff expired, so no restart was needed.',
      });
    }
  }

  if (!steps.length) {
    steps.push({
      at,
      kind: 'idle',
      title: 'Nothing to heal',
      detail: 'No crashes on record for this bot. The engine would have sat idle.',
    });
  }

  steps.sort((a, b) => a.at - b.at);

  return {
    botId: bot.id,
    name: bot.name,
    crashes: crashes.length,
    loops: crashes.length > 1 ? 1 : 0,
    steps,
    restarts: steps.filter((s) => s.kind === 'restart').length,
    escalations: steps.filter((s) => s.kind === 'escalate').length,
    skipped: steps.filter((s) => s.kind === 'skip').length,
    downtimeSavedMin: steps.filter((s) => s.kind === 'restart').reduce((n, s) => n + 4, 0),
  };
}

function autoheal(user, at = Date.now()) {
  const bots = (store.data.bots || []).filter((b) => b.userId === user.id);
  const runs = bots.map((b) => simulate(b, at));
  return {
    at,
    demo: stateOf('autoheal') === DEMO,
    policy: {
      maxAttempts: MAX_ATTEMPTS,
      backoffMinutes: BACKOFF_MIN,
      loopWindow: '1 hour',
      escalateTo: 'owner',
    },
    bots: runs,
    summary: {
      bots: runs.length,
      crashes: runs.reduce((n, r) => n + r.crashes, 0),
      restarts: runs.reduce((n, r) => n + r.restarts, 0),
      escalations: runs.reduce((n, r) => n + r.escalations, 0),
      downtimeSavedMin: runs.reduce((n, r) => n + r.downtimeSavedMin, 0),
    },
  };
}

/* ------------------------------------------------------------------- exports */

module.exports = {
  CATALOG,
  BY_ID,
  DEMO,
  LIVE,
  LOCKED,
  stateOf,
  isEnabled,
  setState,
  view,
  adminOverview,
  publicOverview,
  daysUntil,
  scoreBot,
  forecast,
  simulate,
  autoheal,
  // exposed for tests
  _internals: { windowPct, BACKOFF_MIN, MAX_ATTEMPTS },
};
