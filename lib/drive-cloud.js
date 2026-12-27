/**
 * Ladybug Drive <-> ImageKit. The drive stays a normal folder tree on disk (listing, search, Drive AI all
 * read it), and every file is mirrored to ImageKit under  <root>/drive/<userId>/<path>.  That means a
 * wiped or ephemeral disk (Render free plan, redeploy) loses nothing: restoreUser() refills it from ImageKit.
 *
 *   upload / rename / delete  -> queued, mirrored in the background (never blocks the request)
 *   every DRIVE_SYNC_MS (5 min) -> reconcile(): uploads any local file ImageKit does not have yet
 *   boot                      -> restoreAll(): downloads files that exist on ImageKit but not on disk
 *
 * No-op when ImageKit is not configured.
 */
const fs = require('fs');
const path = require('path');
const ik = require('./imagekit');

const MAX_FILE = (Number(process.env.IMAGEKIT_MAX_FILE_MB) || 100) * 1048576; // bigger files stay local only
const EVERY = Math.max(60_000, Number(process.env.DRIVE_SYNC_MS) || 300_000);
const safe = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '');
const stats = { uploaded: 0, restored: 0, deleted: 0, lastError: null };
const dirty = new Set(); // userIds that need a reconcile
let running = false;

function enabled() { return ik.enabled(); }
const remoteFolder = (userId) => 'drive/' + safe(userId);

function walkLocal(root, base = '', out = []) {
  let list; try { list = fs.readdirSync(path.join(root, base), { withFileTypes: true }); } catch (e) { return out; }
  for (const d of list) {
    const rel = base ? base + '/' + d.name : d.name;
    if (d.isDirectory()) walkLocal(root, rel, out);
    else if (d.isFile()) { try { out.push({ rel, size: fs.statSync(path.join(root, rel)).size }); } catch (e) { /* vanished */ } }
  }
  return out;
}

function err(e) { stats.lastError = e.message; }

/** Mirror everything missing from ImageKit for one user. */
async function reconcile(userId, root) {
  if (!enabled()) return 0;
  let n = 0;
  try {
    const remote = new Map();
    const prefix = remoteFolder(userId) + '/';
    for (const f of await ik.list(remoteFolder(userId), { recursive: true })) remote.set(f.path.slice(prefix.length), f.size);
    for (const f of walkLocal(root)) {
      if (remote.get(f.rel) === f.size || f.size > MAX_FILE) continue;
      try { await ik.put(prefix + f.rel, fs.readFileSync(path.join(root, f.rel))); n++; stats.uploaded++; } catch (e) { err(e); }
    }
  } catch (e) { err(e); }
  return n;
}

/** Refill a user's folder from ImageKit (only files missing locally). */
async function restoreUser(userId, root) {
  if (!enabled()) return 0;
  let n = 0;
  try {
    const prefix = remoteFolder(userId) + '/';
    for (const f of await ik.list(remoteFolder(userId), { recursive: true })) {
      const rel = f.path.slice(prefix.length);
      if (rel.split('/').some((p) => p === '..' || !p)) continue;
      const dest = path.join(root, rel);
      if (!dest.startsWith(root + path.sep) || fs.existsSync(dest)) continue;
      try {
        const buf = await ik.get(f.path);
        if (!buf) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf); n++; stats.restored++;
      } catch (e) { err(e); }
    }
  } catch (e) { err(e); }
  if (n) console.log(`[drive] restored ${n} file(s) of user ${userId} from ImageKit`);
  return n;
}

/** Called by storage.js after a change. Fire and forget. */
function markDirty(userId) { if (enabled()) dirty.add(String(userId)); }
function queueDelete(userId, rel, isDir) {
  if (!enabled()) return;
  const p = remoteFolder(userId) + '/' + String(rel).replace(/^\/+|\/+$/g, '');
  (isDir ? ik.delFolder(p) : ik.del(p)).then(() => { stats.deleted++; }).catch(err);
}
function queueDeleteAll(userId) { if (enabled()) ik.delFolder(remoteFolder(userId)).catch(err); }

async function tick(rootOf) {
  if (running || !dirty.size) return;
  running = true;
  try { for (const id of [...dirty]) { dirty.delete(id); await reconcile(id, rootOf(id)); } } finally { running = false; }
}

function start(rootOf) {
  if (!enabled()) return;
  const t = setInterval(() => tick(rootOf).catch(err), EVERY); if (t.unref) t.unref();
  // first pass shortly after upload activity too: storage.js calls kick()
  module.exports.kick = () => { const k = setTimeout(() => tick(rootOf).catch(err), 4000); if (k.unref) k.unref(); };
}

/** Boot: refill every known user's drive (background, never blocks startup), then mirror anything new. */
async function restoreAll(userIds, rootOf) {
  if (!enabled()) return 0;
  let n = 0;
  for (const id of userIds) { n += await restoreUser(id, rootOf(id)); markDirty(id); }
  return n;
}

function status() { return { enabled: enabled(), pending: dirty.size, ...stats }; }

module.exports = { enabled, reconcile, restoreUser, restoreAll, markDirty, queueDelete, queueDeleteAll, start, status, kick() {} };
