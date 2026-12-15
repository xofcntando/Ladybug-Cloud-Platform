/**
 * Insights — the numbers behind the Command Center.
 *
 * The platform already knows a lot: uptime is sampled every minute, usage is
 * metered per month, crashes are recorded per bot, resources are sampled every
 * 15s, and the activity log remembers what happened. None of it is assembled in
 * one place. This module folds all of it into a single, cheap, read-only payload
 * so the dashboard can draw a fleet health score, a 24-hour uptime sparkline, a
 * 14-day activity chart and a prioritised list of things worth fixing.
 *
 * Design notes
 *   - Pure read: nothing here writes to the database.
 *   - No secrets: session ids, env values and tokens never leave this module.
 *   - Cheap: one pass over the user's bots, no per-bot subprocess calls.
 *   - Honest: when there is no data yet, the score says so instead of guessing.
 */
const db = require('./store');
const uptime = require('./uptime');
const billing = require('./billing');
const usage = require('./usage');
const plans = require('./plans');
const activity = require('./activity');
const bots = require('./bots');

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const round1 = (n) => Math.round(n * 10) / 10;

/* ------------------------------------------------------------------ helpers */

/** Uptime % for one bot over the last 24 hours (null when never sampled). */
function uptime24(bot) {
  try {
    const r = uptime.report(bot, false);
    return r && r.last24h ? r.last24h.pct : null;
  } catch (e) {
    return null;
  }
}

/** Hourly uptime series across every bot, aggregated: [{ t, pct }] x 24. */
function hourlySeries(botList) {
  const nowHour = Math.floor(Date.now() / HOUR);
  const out = [];
  for (let i = 23; i >= 0; i--) {
    const h = nowHour - i;
    let up = 0;
    let exp = 0;
    for (const bot of botList) {
      const c = (bot.uptime || {})[h];
      if (c) { up += c[0]; exp += c[1]; }
    }
    out.push({ t: h * HOUR, pct: exp > 0 ? round1((up / exp) * 100) : null });
  }
  return out;
}

/** Count activity entries per day for the last `days` days: [{ t, n }]. */
function activitySeries(userId, days = 14) {
  let items = [];
  try {
    items = activity.list(userId, { limit: 100 }).items || [];
  } catch (e) {
    items = [];
  }
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const start = today.getTime();
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const from = start - i * DAY;
    const to = from + DAY;
    out.push({ t: from, n: items.filter((x) => x.t >= from && x.t < to).length });
  }
  return out;
}

/* -------------------------------------------------------------- health score */

/**
 * One number, 0-100, that answers "is my fleet healthy right now?".
 * Each factor is worth a fixed weight; missing data simply does not subtract,
 * except where the absence is itself the problem (no session, nothing running).
 */
function healthScore({ fleet, crashes24h, memMB, twoFactor }) {
  const factors = [];

  const withData = fleet.filter((f) => f.uptime24 != null);
  const avgUp = withData.length
    ? withData.reduce((a, f) => a + f.uptime24, 0) / withData.length
    : null;

  // 1. Uptime (35)
  if (avgUp == null) {
    factors.push({ id: 'uptime', label: 'Uptime', weight: 35, score: 0.7, note: 'Not sampled yet' });
  } else {
    factors.push({
      id: 'uptime',
      label: 'Uptime',
      weight: 35,
      score: clamp(avgUp / 100, 0, 1),
      note: `${round1(avgUp)}% over 24h`,
    });
  }

  // 2. Running (20)
  const running = fleet.filter((f) => f.running).length;
  const runRatio = fleet.length ? running / fleet.length : 0;
  factors.push({
    id: 'running',
    label: 'Bots online',
    weight: 20,
    score: fleet.length ? runRatio : 0,
    note: fleet.length ? `${running} of ${fleet.length} running` : 'No bots yet',
  });

  // 3. Stability (15) — crashes in the last day
  const crashScore = crashes24h === 0 ? 1 : clamp(1 - crashes24h / 5, 0, 1);
  factors.push({
    id: 'stability',
    label: 'Stability',
    weight: 15,
    score: crashScore,
    note: crashes24h ? `${crashes24h} crash${crashes24h === 1 ? '' : 'es'} today` : 'No crashes today',
  });

  // 4. Sessions (10) — a bot without a session can never come online
  const noSession = fleet.filter((f) => !f.hasSession).length;
  factors.push({
    id: 'sessions',
    label: 'Sessions',
    weight: 10,
    score: fleet.length ? clamp(1 - noSession / fleet.length, 0, 1) : 0,
    note: noSession ? `${noSession} missing a session` : 'All linked',
  });

  // 5. Resources (10) — memory pressure
  const memScore = memMB == null ? 0.8 : clamp(1 - Math.max(0, memMB - 200) / 600, 0, 1);
  factors.push({
    id: 'memory',
    label: 'Memory',
    weight: 10,
    score: memScore,
    note: memMB == null ? 'No sample yet' : `${round1(memMB)} MB in use`,
  });

  // 6. Security (10) — two-factor on the account
  factors.push({
    id: 'security',
    label: 'Security',
    weight: 10,
    score: twoFactor ? 1 : 0.35,
    note: twoFactor ? '2FA is on' : '2FA is off',
  });

  const total = factors.reduce((a, f) => a + f.weight, 0);
  const earned = factors.reduce((a, f) => a + f.weight * f.score, 0);
  const score = Math.round((earned / total) * 100);

  const grade =
    score >= 92 ? 'A+' :
    score >= 85 ? 'A' :
    score >= 75 ? 'B' :
    score >= 65 ? 'C' :
    score >= 50 ? 'D' : 'E';

  return { score, grade, factors };
}

/* ------------------------------------------------------------------- alerts */

/**
 * Things worth doing, most urgent first. Each alert has a stable id, a severity
 * (`critical` | `warn` | `info`), a human title and a link that fixes it.
 */
function buildAlerts({ user, fleet, crashes24h, summary, usageView }) {
  const out = [];
  const at = Date.now();

  for (const f of fleet) {
    if (!f.hasSession) {
      out.push({
        id: `session:${f.id}`,
        severity: 'critical',
        title: `${f.name} has no session ID`,
        detail: 'Without a session this bot can never come online.',
        href: '#/dashboard',
        action: 'Fix session',
      });
    }
    if (f.status === 'crashed' || f.lastError) {
      out.push({
        id: `crash:${f.id}`,
        severity: 'critical',
        title: `${f.name} crashed`,
        detail: String(f.lastError || 'The process exited unexpectedly.').slice(0, 160),
        href: '#/dashboard',
        action: 'Open logs',
      });
    }
    if (!f.running && f.hasSession && f.status !== 'crashed') {
      out.push({
        id: `stopped:${f.id}`,
        severity: 'warn',
        title: `${f.name} is stopped`,
        detail: 'It will not answer messages until you start it.',
        href: '#/dashboard',
        action: 'Start bot',
      });
    }
    if (f.resources && f.resources.memMB > 400) {
      out.push({
        id: `mem:${f.id}`,
        severity: 'warn',
        title: `${f.name} is using ${Math.round(f.resources.memMB)} MB`,
        detail: 'Memory is climbing — a restart usually clears it.',
        href: '#/dashboard',
        action: 'Restart',
      });
    }
    if (f.uptime24 != null && f.uptime24 < 90 && f.running) {
      out.push({
        id: `uptime:${f.id}`,
        severity: 'warn',
        title: `${f.name} was down ${round1(100 - f.uptime24)}% of the last 24h`,
        detail: 'Check the log for repeated restarts.',
        href: '#/status',
        action: 'See uptime',
      });
    }
  }

  if (crashes24h >= 3) {
    out.push({
      id: 'crashes',
      severity: 'critical',
      title: `${crashes24h} crashes in 24 hours`,
      detail: 'Something is restarting your bots in a loop.',
      href: '#/status',
      action: 'Investigate',
    });
  }

  if (summary && summary.mode === 'trial' && summary.trialEndsAt) {
    const left = summary.trialEndsAt - at;
    if (left > 0 && left < 3 * DAY) {
      out.push({
        id: 'trial',
        severity: 'warn',
        title: `Free trial ends in ${Math.max(1, Math.ceil(left / DAY))} day(s)`,
        detail: 'Claim daily coins or subscribe to keep your bot online.',
        href: '#/pay',
        action: 'Keep it online',
      });
    }
  }

  if (summary && summary.mode === 'coins' && summary.totalCoins < 20) {
    out.push({
      id: 'coins',
      severity: 'warn',
      title: 'Coins are running low',
      detail: `${summary.totalCoins} coins left — about ${Math.floor(summary.totalCoins / 20)} day(s) of hosting.`,
      href: '#/pay',
      action: 'Top up',
    });
  }

  if (usageView && usageView.meters) {
    for (const [kind, m] of Object.entries(usageView.meters)) {
      if (m && m.pct >= 85) {
        out.push({
          id: `usage:${kind}`,
          severity: m.pct >= 100 ? 'critical' : 'warn',
          title: `${kind} usage at ${m.pct}% of your plan`,
          detail: 'Upgrade for a bigger allowance.',
          href: '#/plans',
          action: 'See plans',
        });
      }
    }
  }

  if (!user.twoFactor || !user.twoFactor.enabled) {
    out.push({
      id: '2fa',
      severity: 'info',
      title: 'Two-factor is off',
      detail: 'One code on sign-in protects your bots and your session IDs.',
      href: '#/security',
      action: 'Turn on 2FA',
    });
  }

  const rank = { critical: 0, warn: 1, info: 2 };
  out.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return out.slice(0, 12);
}

/* ------------------------------------------------------------------ overview */

/**
 * The whole Command Center payload for one user.
 * @param {object} user
 */
function overview(user) {
  const at = Date.now();
  const raw = db.botsForUser(user.id);
  const live = raw.map((b) => {
    const st = bots.status(b.id);
    return {
      id: b.id,
      name: b.name,
      status: st.status,
      running: st.running,
      restarts: st.restarts || 0,
      lastError: st.lastError || null,
      startedAt: st.startedAt || null,
      resources: st.resources || null,
      hasSession: !!b.sessionId,
      createdAt: b.createdAt || null,
      uptime24: uptime24(b),
      commandCount: (b.customCommands || []).length,
      envCount: b.env ? Object.keys(b.env).length : 0,
      guardian: !!b.guardian,
    };
  });

  const crashes24h = raw.reduce((a, b) => {
    const ev = b.events || [];
    return a + ev.filter((e) => e.type === 'crashed' && e.t > at - DAY).length;
  }, 0);

  const memMB = live.reduce((a, f) => a + (f.resources && f.resources.memMB ? f.resources.memMB : 0), 0) || null;
  const twoFactor = !!(user.twoFactor && user.twoFactor.enabled);

  const summary = billing.summary(user);
  let usageView = null;
  try { usageView = usage.view(user, at); } catch (e) { usageView = null; }

  const health = healthScore({ fleet: live, crashes24h, memMB, twoFactor });

  const running = live.filter((f) => f.running).length;
  const withUp = live.filter((f) => f.uptime24 != null);
  const avgUptime = withUp.length
    ? round1(withUp.reduce((a, f) => a + f.uptime24, 0) / withUp.length)
    : null;

  const lim = plans.limitsFor(user, at);

  return {
    at,
    user: {
      username: user.username,
      isAdmin: !!user.isAdmin,
      plan: lim.name,
      planKey: lim.key,
      twoFactor,
    },
    health,
    totals: {
      bots: live.length,
      running,
      stopped: live.length - running,
      avgUptime,
      crashes24h,
      memMB: memMB == null ? null : round1(memMB),
      commands: live.reduce((a, f) => a + f.commandCount, 0),
      botLimit: billing.botLimitFor(user),
    },
    billing: {
      mode: summary.mode,
      coins: summary.totalCoins,
      trialEndsAt: summary.trialEndsAt || null,
      subscriptionUntil: summary.subscriptionUntil || null,
      canClaim: summary.canClaim,
      nextClaimAt: summary.nextClaimAt || null,
    },
    usage: usageView
      ? {
          month: usageView.month,
          monthLabel: usageView.monthLabel,
          meters: usageView.meters,
          counters: usageView.counters,
        }
      : null,
    fleet: live,
    series: {
      uptime: hourlySeries(raw),
      activity: activitySeries(user.id, 14),
    },
    alerts: buildAlerts({ user, fleet: live, crashes24h, summary, usageView }),
    activity: (() => {
      try { return activity.list(user.id, { limit: 8 }).items; } catch (e) { return []; }
    })(),
  };
}

module.exports = { overview, healthScore, hourlySeries, activitySeries };
