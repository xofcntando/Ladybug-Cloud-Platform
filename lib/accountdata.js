/**
 * Data rights — "download everything you hold about me" and "delete my account".
 *
 * Two obligations that are easy to promise and fiddly to keep:
 *
 *   1. EXPORT. One JSON file that a person can actually read: their profile, their
 *      bots, their money, their support thread, their saved replies, their
 *      activity and their security settings. Every credential is stripped or
 *      masked — a downloaded file is exactly the kind of thing that ends up in a
 *      WhatsApp group, so it must not contain a session id, a password hash, an
 *      API key, a 2FA secret or a webhook secret.
 *
 *   2. DELETION. Immediate deletion is dangerous (one mis-click and a paying
 *      customer's bots are gone), so a request starts a `DELETE_GRACE_DAYS`
 *      countdown (default 7) during which the account keeps working and the user
 *      can cancel from any device. When the countdown ends the account, its bots,
 *      its files, its saved history and its counters are removed for real.
 *
 * Nothing here touches WhatsApp: exports are built from the platform's own data,
 * and deletion is a store operation plus a directory removal.
 */
const fs = require('fs');
const path = require('path');

const db = require('./store');
const activity = require('./activity');
const audit = require('./audit');
const twofactor = require('./twofactor');
const devices = require('./devices');

const GRACE_DAYS = Math.max(1, Number(process.env.DELETE_GRACE_DAYS) || 7);
const DAY = 86400000;

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const STORAGE_DIR = process.env.STORAGE_DIR || path.join(DATA_DIR, 'storage');

const mask = (s) => (s ? `${String(s).slice(0, 10)}${'•'.repeat(Math.max(0, Math.min(16, String(s).length - 10)))}` : '');
const iso = (v) => (v ? new Date(v).toISOString() : null);

/** Passes the user has bought, flattened into one readable list. */
function passes(user) {
  const out = [];
  const add = (name, until) => {
    if (!until) return;
    out.push({ name, until: iso(until), active: Number(until) > Date.now() });
  };
  add('API pass', user.apiUntil);
  add('Custom bot settings', user.envVarsUntil);
  add('Crash alerts', user.alertsUntil);
  add('Uptime history', user.uptimeUntil);
  add('Parental Guide', user.parentalUntil);
  add('Business Guard', user.bizguardUntil);
  add('Business AI Agent', user.bizagentUntil);
  add('Auto-claim coins', user.autoClaimUntil);
  add('Extra bot slots', user.extraSlotsUntil);
  return out;
}

function usageFor(userId) {
  const d = db.data;
  const out = {};
  for (const [key, row] of Object.entries(d.usage || {})) {
    if (key.startsWith(userId + ':')) out[key.slice(userId.length + 1)] = row;
  }
  return out;
}

function botExport(bot) {
  return {
    id: bot.id,
    name: bot.name,
    createdAt: bot.createdAt,
    status: bot.status || (bot.running ? 'running' : 'stopped'),
    sessionIdMasked: mask(bot.sessionId),
    hasSession: !!bot.sessionId,
    autoRestart: bot.autoRestart !== false,
    coinPaidUntil: iso(bot.coinPaidUntil),
    customSettings: Object.keys(bot.env || {}).reduce((acc, k) => {
      // Values can be anything from a prefix to an owner number. Names are useful
      // in an export; values are the user's own data, so they are included, but
      // anything that looks like a secret is masked.
      acc[k] = /KEY|TOKEN|SECRET|PASS/i.test(k) ? '***' : bot.env[k];
      return acc;
    }, {}),
    customCommands: (bot.customCommands || []).map((c) => ({
      name: c.name,
      type: c.type,
      access: c.access,
      scope: c.scope,
      enabled: c.enabled !== false,
      createdAt: c.createdAt,
    })),
    team: (bot.team || []).map((t) => ({ userId: t.userId, role: t.role, addedAt: t.addedAt })),
  };
}

/**
 * Build the export document.
 * Returns { filename, document } — the caller streams `document` as JSON.
 */
function exportFor(user, { now = Date.now() } = {}) {
  const bots = db.botsForUser(user.id);
  const payments = db.allPayments().filter((p) => p.userId === user.id);
  const messages = db.messagesForUser(user.id);
  const snippets = db.snippetsForUser(user.id);
  const acts = activity.list(user.id, { limit: 100 }).items;

  const document = {
    about: {
      platform: 'Ladybug Cloud',
      generatedAt: new Date(now).toISOString(),
      note: 'This file contains the data Ladybug Cloud holds for this account. Passwords, session ids, API keys and two-factor secrets are never included.',
      format: 1,
    },
    account: {
      id: user.id,
      username: user.username,
      email: user.email || null,
      emailVerifiedAt: iso(user.emailVerifiedAt),
      createdAt: iso(user.createdAt),
      lastLogin: iso(user.lastLogin),
      isAdmin: !!user.isAdmin,
      plan: user.plan || 'free',
      botLimit: user.botLimit,
      coins: user.coins || 0,
      bonusCoins: user.bonusCoins || 0,
      trialEndsAt: iso(user.trialEndsAt),
      subscriptionUntil: iso(user.subscriptionUntil),
      termsAcceptedAt: iso(user.termsAcceptedAt),
      termsVersion: user.termsVersion || null,
      referredBy: user.referredBy || null,
      passes: passes(user),
    },
    security: {
      twoFactor: {
        enabled: twofactor.isEnabled(user),
        enabledAt: iso((user.twoFactor || {}).enabledAt),
        backupCodesLeft: twofactor.backupCodesLeft(user.twoFactor),
        rememberedBrowsers: twofactor.listDevices(user),
      },
      linkedWhatsAppNumbers: devices.list(user),
      apiKeys: (user.apiKeys || []).map((k) => ({
        name: k.name,
        prefix: k.prefix || mask(k.hash),
        scopes: k.scopes || [],
        createdAt: iso(k.createdAt),
        lastUsedAt: iso(k.lastUsedAt),
        expiresAt: iso(k.expiresAt),
      })),
      webhooks: (user.webhooks || []).map((w) => ({
        url: w.url,
        events: w.events || [],
        active: w.active !== false,
        createdAt: iso(w.createdAt),
      })),
    },
    bots: bots.map(botExport),
    payments: payments.map((p) => ({
      id: p.id,
      at: iso(p.at || p.createdAt),
      item: p.item,
      amountUsd: p.amountUsd,
      amountZig: p.amountZig,
      method: p.method,
      reference: p.reference,
      status: p.status,
      note: p.note || null,
    })),
    supportMessages: messages.map((m) => ({
      id: m.id,
      at: iso(m.at || m.createdAt),
      from: m.from,
      text: m.text,
    })),
    savedReplies: snippets.map((s) => ({
      shortcut: s.shortcut,
      title: s.title,
      body: s.body,
      tags: s.tags || [],
      uses: s.uses || 0,
      createdAt: iso(s.createdAt),
    })),
    activity: acts.map((a) => ({ at: iso(a.t), type: a.type, title: a.title, detail: a.detail })),
    usage: usageFor(user.id),
    auditTrail: audit.forUser(user.id),
    counts: {
      bots: bots.length,
      payments: payments.length,
      supportMessages: messages.length,
      savedReplies: snippets.length,
      activity: acts.length,
    },
  };

  const stamp = new Date(now).toISOString().slice(0, 10);
  return { filename: `ladybug-${user.username}-${stamp}.json`, document };
}

/* -------------------------------------------------------------- deletion */

/** Ask for the account to be deleted. Returns { purgeAt, days }. */
function requestDeletion(user, { reason = '', at = Date.now() } = {}) {
  const purgeAt = at + GRACE_DAYS * DAY;
  user.deletion = {
    requestedAt: at,
    purgeAt,
    reason: String(reason || '').slice(0, 200),
  };
  db.save();
  return { purgeAt, days: GRACE_DAYS };
}

function cancelDeletion(user) {
  const had = !!(user && user.deletion);
  if (user) {
    delete user.deletion;
    db.save();
  }
  return had;
}

const deletionOf = (user) => (user && user.deletion) || null;

function daysLeft(user, now = Date.now()) {
  const d = deletionOf(user);
  if (!d) return null;
  return Math.max(0, Math.ceil((d.purgeAt - now) / DAY));
}

/** Accounts whose grace period has ended. */
function dueUsers(now = Date.now()) {
  return db.data.users.filter((u) => u.deletion && u.deletion.purgeAt <= now);
}

function removeDir(dir) {
  try {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    return true;
  } catch (e) {
    console.error('[accountdata] could not remove', dir, '-', e.message);
    return false;
  }
}

/**
 * Delete an account for real: files, saved chat history, bots, counters, record.
 * Returns a small report so the caller can log what was removed.
 */
function purge(user, { now = Date.now() } = {}) {
  if (!user) return { ok: false };
  const bots = db.botsForUser(user.id);
  const files = removeDir(path.join(STORAGE_DIR, user.id));
  // Per-bot working directories and saved WhatsApp history.
  const botDirs = [];
  for (const b of bots) {
    const candidates = [
      path.join(DATA_DIR, `data_${b.id}`),
      path.join(DATA_DIR, 'webchat', b.id),
    ];
    for (const dir of candidates) if (fs.existsSync(dir)) botDirs.push(removeDir(dir));
  }
  const username = user.username;
  const id = user.id;
  db.deleteUser(id);
  audit.record({
    action: 'user.delete.purged',
    actorName: 'system',
    targetType: 'user',
    targetId: id,
    targetLabel: username,
    detail: `Grace period ended — account and ${bots.length} bot(s) removed.`,
    at: now,
    meta: { files, bots: bots.length },
  });
  return { ok: true, username, bots: bots.length, files, botDirs };
}

/** Sweep every account whose countdown has finished. Safe to call on a timer. */
function runDue(now = Date.now()) {
  const due = dueUsers(now);
  const done = [];
  for (const u of due) {
    try {
      done.push(purge(u, { now }));
    } catch (e) {
      console.error('[accountdata] purge failed for', u.username, '-', e.message);
    }
  }
  return done;
}

module.exports = {
  GRACE_DAYS,
  exportFor,
  requestDeletion,
  cancelDeletion,
  deletionOf,
  daysLeft,
  dueUsers,
  purge,
  runDue,
};
