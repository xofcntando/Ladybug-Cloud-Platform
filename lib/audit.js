/**
 * Audit trail — one append-only list of the things that matter.
 *
 * The Activity timeline (`lib/activity.js`) tells a *user* what happened on their
 * own account. This module answers a different question: who changed what, and
 * from where. It is written by the server only, never by a client, and every
 * entry names the actor, the action, the object it touched and the address the
 * request came from — the four things you need when a payment is disputed, a bot
 * is deleted by accident or an admin account is suspected of being shared.
 *
 * Design notes
 *   - Stored in `db.data.audit` so it rides along with the existing MongoDB
 *     backup and survives a redeploy without any extra wiring.
 *   - Capped at `AUDIT_MAX` entries (default 5000) and trimmed in batches, so the
 *     JSON file cannot grow without limit on a free instance. It is an
 *     operational log, not a compliance archive: ship it to a SIEM if you need
 *     years of history.
 *   - `record()` never throws and never blocks the request it describes. An
 *     audit write must not be able to break a login or a payment approval.
 *   - Secrets are never stored: callers pass human text, and the sanitiser strips
 *     control characters, angle brackets and anything that looks like a session
 *     id or an API key.
 *   - Every entry gets a monotonic id (`a_<time><counter>`), so two events in the
 *     same millisecond still sort deterministically.
 */
const db = require('./store');

const MAX = Number(process.env.AUDIT_MAX) || 5000;
const TRIM_BATCH = 250;
const MAX_DETAIL = 400;
const MAX_LABEL = 120;

/** The actions the UI offers as filters, with a stable order and a group. */
const ACTIONS = [
  { id: 'auth.login', label: 'Signed in', group: 'Auth' },
  { id: 'auth.login.failed', label: 'Failed sign-in', group: 'Auth' },
  { id: 'auth.logout', label: 'Signed out', group: 'Auth' },
  { id: 'auth.password', label: 'Password changed', group: 'Auth' },
  { id: 'auth.2fa.enabled', label: 'Two-factor switched on', group: 'Security' },
  { id: 'auth.2fa.disabled', label: 'Two-factor switched off', group: 'Security' },
  { id: 'auth.2fa.failed', label: 'Wrong two-factor code', group: 'Security' },
  { id: 'auth.2fa.backup', label: 'Backup code used', group: 'Security' },
  { id: 'auth.2fa.codes', label: 'Backup codes regenerated', group: 'Security' },
  { id: 'auth.device.trusted', label: 'Browser remembered', group: 'Security' },
  { id: 'auth.device.revoked', label: 'Browser revoked', group: 'Security' },
  { id: 'user.create', label: 'Account created', group: 'People' },
  { id: 'user.update', label: 'Account changed', group: 'People' },
  { id: 'user.delete', label: 'Account deleted', group: 'People' },
  { id: 'user.export', label: 'Data exported', group: 'Data' },
  { id: 'user.delete.requested', label: 'Deletion requested', group: 'Data' },
  { id: 'user.delete.cancelled', label: 'Deletion cancelled', group: 'Data' },
  { id: 'user.delete.purged', label: 'Account purged', group: 'Data' },
  { id: 'bot.create', label: 'Bot created', group: 'Bots' },
  { id: 'bot.delete', label: 'Bot deleted', group: 'Bots' },
  { id: 'bot.start', label: 'Bot started', group: 'Bots' },
  { id: 'bot.stop', label: 'Bot stopped', group: 'Bots' },
  { id: 'bot.env', label: 'Bot settings changed', group: 'Bots' },
  { id: 'admin.installer', label: 'Bot code installed', group: 'Admin' },
  { id: 'admin.payment.approve', label: 'Payment approved', group: 'Money' },
  { id: 'admin.payment.reject', label: 'Payment rejected', group: 'Money' },
  { id: 'admin.plan', label: 'Plan changed', group: 'Money' },
  { id: 'key.create', label: 'API key created', group: 'Developers' },
  { id: 'key.revoke', label: 'API key revoked', group: 'Developers' },
  { id: 'webhook.create', label: 'Webhook added', group: 'Developers' },
  { id: 'webhook.delete', label: 'Webhook removed', group: 'Developers' },
  { id: 'storage.delete', label: 'File deleted', group: 'Storage' },
  { id: 'team.change', label: 'Team changed', group: 'People' },
];

const ACTION_IDS = new Set(ACTIONS.map((a) => a.id));

function clean(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Remove anything that smells like a credential. Session ids start with
 * `Ladybug!`, API keys with `lbk_`, webhook secrets are 32+ hex characters.
 */
function scrub(text) {
  return String(text || '')
    // Credentials typed into a detail string, e.g. "password=hunter2".
    .replace(/\b(password|passwd|pwd|secret|token|api[_-]?key|apikey|authorization)\b\s*[=:]\s*\S+/gi, '$1=***')
    // Known Ladybug secret formats.
    .replace(/Ladybug![A-Za-z0-9+/=_-]{8,}/g, 'Ladybug!***')
    .replace(/lbk_[A-Za-z0-9_]+/g, 'lbk_***')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
    // Long opaque blobs: session ids, device tokens, hashes.
    .replace(/\b[a-f0-9]{32,}\b/gi, '***')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '***');
}

function bucket(create = false) {
  const d = db.data;
  if (!Array.isArray(d.audit)) {
    if (!create) return [];
    d.audit = [];
  }
  return d.audit;
}

let counter = 0;

/**
 * Append an entry.
 *   record({ actorId, actor, action, targetType, targetId, targetLabel, detail, ip, meta })
 * `actor` may be a user object; `actorId`/`actorName` are then derived.
 */
function record(entry) {
  try {
    const e = entry || {};
    // `actor` may be a user object, a plain id, or a display name. Accept all
    // three so callers never silently lose the "who" of an entry.
    const actor = e.actor || null;
    const actorIsObject = !!actor && typeof actor === 'object';
    const actorIsString = typeof actor === 'string';
    const actorId = e.actorId || (actorIsObject ? actor.id : null) || null;
    const actorName = clean(
      e.actorName
      || (actorIsObject ? actor.username : (actorIsString ? actor : ''))
      || (actorId ? '' : 'system'),
      60
    ) || 'system';
    const action = clean(e.action, 40);
    if (!action) return null;
    counter = (counter + 1) % 1000;
    const at = Number(e.at) || Date.now();
    const row = {
      id: `a_${at.toString(36)}${counter.toString(36).padStart(2, '0')}`,
      at,
      action,
      actorId,
      actor: actorName,
      targetType: clean(e.targetType, 24) || null,
      targetId: e.targetId ? clean(e.targetId, 40) : null,
      targetLabel: clean(e.targetLabel, MAX_LABEL) || null,
      detail: clean(scrub(e.detail), MAX_DETAIL) || null,
      ip: clean(e.ip, 45) || null,
      meta: sanitiseMeta(e.meta),
    };
    const list = bucket(true);
    list.push(row);
    if (list.length > MAX + TRIM_BATCH) list.splice(0, list.length - MAX);
    db.save();
    return row;
  } catch (err) {
    console.error('[audit] record failed:', err.message);
    return null;
  }
}

function sanitiseMeta(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(meta)) {
    if (n >= 8) break;
    if (v == null) continue;
    const key = clean(k, 24);
    if (!key) continue;
    // Never store a value filed under a credential-shaped key, even scrubbed.
    if (/pass|secret|token|key|auth|cookie|session/i.test(key)) { out[key] = '***'; n += 1; continue; }
    out[key] = typeof v === 'number' || typeof v === 'boolean' ? v : clean(scrub(v), 80);
    n += 1;
  }
  return Object.keys(out).length ? out : null;
}

/** Convenience wrapper for Express handlers: pulls actor and address off `req`. */
function fromReq(req, action, opts = {}) {
  const user = (req && req.user) || null;
  return record({
    action,
    actorId: (user && user.id) || opts.actorId || null,
    actorName: (user && user.username) || opts.actorName || null,
    targetType: opts.targetType,
    targetId: opts.targetId,
    targetLabel: opts.targetLabel,
    detail: opts.detail,
    meta: opts.meta,
    ip: req ? String(req.ip || '').replace(/^::ffff:/, '') : null,
  });
}

const matches = (row, needle) => {
  if (!needle) return true;
  const hay = [row.action, row.actor, row.actorId, row.targetType, row.targetId, row.targetLabel, row.detail, row.ip]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(needle);
};

/**
 * Query the log.
 *   list({ q, action, actorId, group, from, to, limit, offset })
 * `action` may be an exact id or a prefix such as `auth.2fa`.
 * Returns { items, total, limit, offset, actions }.
 */
function list(query = {}) {
  const q = String(query.q || '').trim().toLowerCase().slice(0, 80);
  const action = String(query.action || '').trim();
  const group = String(query.group || '').trim();
  const actorId = String(query.actorId || '').trim();
  const from = Number(query.from) || 0;
  const to = Number(query.to) || 0;
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 500);
  const offset = Math.max(parseInt(query.offset, 10) || 0, 0);

  const groupActions = group ? new Set(ACTIONS.filter((a) => a.group === group).map((a) => a.id)) : null;

  let rows = bucket().filter((r) => {
    if (from && r.at < from) return false;
    if (to && r.at > to) return false;
    if (actorId && r.actorId !== actorId) return false;
    if (action && !(r.action === action || r.action.startsWith(action + '.') || r.action.startsWith(action))) return false;
    if (groupActions && !groupActions.has(r.action)) return false;
    return matches(r, q);
  });

  rows = rows.slice().sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  const total = rows.length;
  return {
    items: rows.slice(offset, offset + limit).map(view),
    total,
    limit,
    offset,
    actions: ACTIONS,
    groups: [...new Set(ACTIONS.map((a) => a.group))],
  };
}

function view(r) {
  return {
    id: r.id,
    at: r.at,
    action: r.action,
    actionLabel: (ACTIONS.find((a) => a.id === r.action) || {}).label || r.action,
    actor: r.actor,
    actorId: r.actorId,
    targetType: r.targetType,
    targetId: r.targetId,
    targetLabel: r.targetLabel,
    detail: r.detail,
    ip: r.ip,
    meta: r.meta,
  };
}

const CSV_COLUMNS = ['at', 'iso', 'action', 'actor', 'actorId', 'targetType', 'targetId', 'targetLabel', 'ip', 'detail'];

function csvCell(v) {
  const s = v == null ? '' : String(v);
  // Neutralise spreadsheet formula injection: a cell starting with =, +, - or @
  // is executed by Excel and Sheets when the file is opened.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV export of whatever `list()` returned (bounded by the caller). */
function csv(rows) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of rows || []) {
    const at = Number(r.at);
    const iso = Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : '';
    lines.push(CSV_COLUMNS.map((c) => csvCell(c === 'iso' ? iso : r[c])).join(','));
  }
  return lines.join('\r\n');
}

/** Counts for the admin dashboard: totals per action, last 24 hours, top actors. */
function stats(now = Date.now()) {
  const rows = bucket();
  const dayAgo = now - 86400000;
  const byAction = {};
  const byActor = {};
  let last24 = 0;
  let security = 0;
  for (const r of rows) {
    byAction[r.action] = (byAction[r.action] || 0) + 1;
    if (r.actor) byActor[r.actor] = (byActor[r.actor] || 0) + 1;
    if (r.at >= dayAgo) last24 += 1;
    if (r.action.startsWith('auth.') || r.action.startsWith('user.delete')) security += 1;
  }
  const top = Object.entries(byAction)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([action, count]) => ({ action, label: (ACTIONS.find((a) => a.id === action) || {}).label || action, count }));
  const actors = Object.entries(byActor)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([actor, count]) => ({ actor, count }));
  return {
    total: rows.length,
    last24,
    security,
    cap: MAX,
    oldest: rows.length ? rows[0].at : null,
    newest: rows.length ? rows[rows.length - 1].at : null,
    top,
    actors,
  };
}

/** Everything an admin might want to keep, as one object (used by the export). */
function forUser(userId) {
  return bucket()
    .filter((r) => r.actorId === userId || r.targetId === userId)
    .slice(-500)
    .map(view);
}

module.exports = {
  record,
  fromReq,
  list,
  csv,
  stats,
  forUser,
  ACTIONS,
  ACTION_IDS,
  MAX,
  _scrub: scrub,
};
