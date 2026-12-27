// Ladybug Drive - per-user file storage on the host's persistent disk.
// Platform capacity defaults to 1 TB (STORAGE_TOTAL_GB=1024) and is clamped to the
// real size of the disk the files live on, so the UI never promises space that
// is not there. Each user gets STORAGE_USER_GB (default 5) of that capacity.
const fs = require('fs');
const path = require('path');
const driveCloud = require('./drive-cloud'); // mirrors every file to ImageKit when configured

const GB = 1024 ** 3;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const ROOT = process.env.STORAGE_DIR || path.join(DATA_DIR, 'storage');
const TMP = path.join(ROOT, '.tmp');
const TOTAL_GB = Math.max(1, parseFloat(process.env.STORAGE_TOTAL_GB || '1024'));
const USER_GB = Math.max(0.1, parseFloat(process.env.STORAGE_USER_GB || '5'));
// Keep this much disk free for the app itself (db.json, bot sessions, logs). Uploads that would eat into it are refused up front.
const RESERVE_BYTES = Math.max(0, parseInt(process.env.STORAGE_RESERVE_MB || '200', 10)) * 1024 * 1024;

// On Render's free plan there is no persistent disk: files vanish on every redeploy/restart.
// Treat storage as persistent only off-Render, on a mounted disk (/var/data), or when forced.
const PERSISTENT = process.env.STORAGE_PERSISTENT
  ? process.env.STORAGE_PERSISTENT === 'true'
  : (!process.env.RENDER || ROOT.startsWith('/var/data'));

// A single file may not be larger than 2 GB on a persistent disk, 100 MB on Render's small ephemeral disk
// (one big upload there used to fill the disk and restart the service). STORAGE_MAX_FILE_MB overrides both.
const MAX_FILE_MB = Math.max(1, parseInt(process.env.STORAGE_MAX_FILE_MB || (PERSISTENT ? '2048' : '100'), 10));

fs.mkdirSync(TMP, { recursive: true });

function userRoot(userId) {
  const safe = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe) throw new Error('Invalid user');
  const dir = path.join(ROOT, 'u', safe);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Resolve a user-supplied relative path inside the user's folder (blocks ../ escapes).
function resolveIn(userId, rel) {
  const base = userRoot(userId);
  const clean = String(rel || '').replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
  if (clean.some((p) => p === '..' || p.includes('\0'))) throw new Error('Invalid path');
  const full = path.join(base, ...clean);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error('Invalid path');
  return { base, full, rel: clean.join('/') };
}

function cleanName(name) {
  const n = String(name || '').replace(/[\\/\0]/g, '').replace(/^\.+/, '').trim().slice(0, 180);
  if (!n) throw new Error('Invalid name');
  return n;
}

// Folder walks are done asynchronously (yielding to the event loop) and cached. They used to be
// synchronous and uncached, so many Drive requests on a big drive froze the whole server, health
// checks timed out and the host restarted it.
async function walkSizes(dir, onFile) {
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) await walkSizes(p, onFile);
      else if (e.isFile()) onFile(e.name, (await fs.promises.stat(p)).size);
    } catch (err) { /* file vanished */ }
  }
}

function dirSizeSyncShallowSafe(dir) { // only used for the very first read of a brand-new cache entry
  let total = 0;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) total += dirSizeSyncShallowSafe(p);
      else if (e.isFile()) total += fs.statSync(p).size;
    } catch (err) { /* file vanished */ }
  }
  return total;
}

const TTL = 20_000;
const usageCache = new Map(); // userId -> { at, bytes, busy }
function refreshUser(userId, c) {
  if (c.busy) return;
  c.busy = true;
  let sum = 0;
  walkSizes(userRoot(userId), (n, sz) => { sum += sz; }).then(() => { c.bytes = sum; c.at = Date.now(); }).catch(() => {}).finally(() => { c.busy = false; });
}
function userUsed(userId, fresh = false) {
  let c = usageCache.get(userId);
  if (!c) { // first look at this user: one synchronous pass over a single user's folder, then cached
    c = { at: Date.now(), bytes: dirSizeSyncShallowSafe(userRoot(userId)), busy: false };
    usageCache.set(userId, c);
    return c.bytes;
  }
  if (fresh || Date.now() - c.at >= TTL) refreshUser(userId, c); // stale value is returned now, fresh one lands in the background
  return c.bytes;
}
function bump(userId, delta) {
  const c = usageCache.get(userId);
  if (c) c.bytes = Math.max(0, c.bytes + delta);
}

let platformCache = { at: 0, bytes: 0, busy: false, primed: false };
function platformUsed() {
  if (!platformCache.busy && Date.now() - platformCache.at >= 30_000) {
    platformCache.busy = true;
    let sum = 0;
    walkSizes(path.join(ROOT, 'u'), (n, sz) => { sum += sz; })
      .then(() => { platformCache.bytes = sum; platformCache.at = Date.now(); platformCache.primed = true; })
      .catch(() => {})
      .finally(() => { platformCache.busy = false; });
  }
  return platformCache.bytes;
}

setImmediate(() => { try { platformUsed(); } catch (e) { /* warm the cache at boot */ } });

// Real size of the disk behind ROOT (null when the platform cannot report it).
function diskInfo() {
  try {
    const s = fs.statfsSync(ROOT);
    return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
  } catch (e) { return null; }
}

function platform() {
  const disk = diskInfo();
  const quota = TOTAL_GB * GB;
  // capacity can never exceed what the disk can really hold (existing storage + free space)
  const used = platformUsed();
  const real = disk ? Math.min(quota, used + disk.freeBytes) : quota;
  return {
    capacityBytes: real,
    configuredBytes: quota,
    usedBytes: used,
    freeBytes: Math.max(0, real - used),
    diskBytes: disk ? disk.totalBytes : null,
    limited: real < quota,
    persistent: PERSISTENT || driveCloud.enabled(), // ImageKit refills a wiped disk
    cloud: driveCloud.enabled() ? 'imagekit' : null,
  };
}

function userQuotaBytes(user) {
  return (user && user.isAdmin ? Math.min(TOTAL_GB, 1024) : USER_GB) * GB;
}

function list(userId, rel) {
  const { full, rel: clean } = resolveIn(userId, rel);
  let st;
  try { st = fs.statSync(full); } catch (e) { throw new Error('Folder not found'); }
  if (!st.isDirectory()) throw new Error('Not a folder');
  const items = fs.readdirSync(full, { withFileTypes: true })
    .filter((e) => e.isFile() || e.isDirectory())
    .map((e) => {
      const s = fs.statSync(path.join(full, e.name));
      return { name: e.name, dir: e.isDirectory(), size: e.isDirectory() ? null : s.size, modified: s.mtimeMs };
    })
    .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { path: clean, items };
}

function categoryOf(name) {
  const ext = path.extname(name).slice(1).toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'].includes(ext)) return 'images';
  if (['mp4', 'mkv', 'mov', 'webm', 'avi'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'opus', 'flac'].includes(ext)) return 'audio';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archives';
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'csv', 'xlsx', 'json'].includes(ext)) return 'documents';
  return 'other';
}

const breakdownCache = new Map(); // userId -> { at, data, busy }
function breakdown(userId) {
  let c = breakdownCache.get(userId);
  if (!c) { c = { at: 0, data: { images: 0, video: 0, audio: 0, documents: 0, archives: 0, other: 0 }, busy: false }; breakdownCache.set(userId, c); }
  if (!c.busy && Date.now() - c.at >= TTL) {
    c.busy = true;
    const out = { images: 0, video: 0, audio: 0, documents: 0, archives: 0, other: 0 };
    walkSizes(userRoot(userId), (n, sz) => { out[categoryOf(n)] += sz; })
      .then(() => { c.data = out; c.at = Date.now(); }).catch(() => {}).finally(() => { c.busy = false; });
  }
  return c.data;
}

function mkdir(userId, rel, name) {
  const { full } = resolveIn(userId, rel);
  const target = path.join(full, cleanName(name));
  if (fs.existsSync(target)) throw new Error('A file or folder with that name already exists');
  fs.mkdirSync(target);
}

function remove(userId, rel) {
  const { full, base } = resolveIn(userId, rel);
  if (full === base) throw new Error('Cannot delete your root folder');
  if (!fs.existsSync(full)) throw new Error('Not found');
  let wasDir = false; try { wasDir = fs.statSync(full).isDirectory(); } catch (e) { /* gone */ }
  fs.rmSync(full, { recursive: true, force: true });
  driveCloud.queueDelete(userId, path.relative(base, full).split(path.sep).join('/'), wasDir);
  usageCache.delete(userId);
  breakdownCache.delete(userId);
  platformCache.at = 0;
}

function rename(userId, rel, newName) {
  const { full, base } = resolveIn(userId, rel);
  if (full === base) throw new Error('Cannot rename your root folder');
  const target = path.join(path.dirname(full), cleanName(newName));
  if (fs.existsSync(target)) throw new Error('A file or folder with that name already exists');
  fs.renameSync(full, target);
  driveCloud.queueDelete(userId, path.relative(base, full).split(path.sep).join('/'), fs.statSync(target).isDirectory());
  driveCloud.markDirty(userId); driveCloud.kick(); // the renamed copy is uploaded in the background
}

// Move an uploaded temp file into the user's folder, enforcing quotas.
function accept(user, rel, tmpPath, originalName, size) {
  const { full } = resolveIn(user.id, rel);
  const quota = userQuotaBytes(user);
  const plat = platform();
  if (userUsed(user.id) + size > quota) throw new Error(`Not enough space in your drive (${(quota / GB).toFixed(0)} GB limit).`);
  if (size > plat.freeBytes) throw new Error('The platform storage is full. Contact the admin.');
  fs.mkdirSync(full, { recursive: true });
  let name = cleanName(originalName);
  let target = path.join(full, name);
  if (fs.existsSync(target)) {
    const ext = path.extname(name);
    const stem = path.basename(name, ext);
    let i = 1;
    while (fs.existsSync(target)) target = path.join(full, `${stem} (${i++})${ext}`);
  }
  fs.renameSync(tmpPath, target);
  driveCloud.markDirty(user.id); driveCloud.kick();
  bump(user.id, size);
  platformCache.bytes += size;
  return path.basename(target);
}

function removeAll(userId) {
  fs.rmSync(userRoot(userId), { recursive: true, force: true });
  driveCloud.queueDeleteAll(userId);
  usageCache.delete(userId);
  breakdownCache.delete(userId);
  platformCache.at = 0;
}

/**
 * Cheap check run BEFORE any bytes are written. `bytes` is the request's Content-Length.
 * Returns an error message, or null when the upload may proceed.
 */
function uploadBlocker(user, bytes) {
  const size = Number(bytes) || 0;
  if (size > MAX_FILE_MB * 1024 * 1024 * 20) return `Upload too large (max ${MAX_FILE_MB} MB per file).`;
  const disk = diskInfo();
  if (disk && size > Math.max(0, disk.freeBytes - RESERVE_BYTES)) return 'The platform storage is full right now. Try a smaller upload or contact the admin.';
  if (userUsed(user.id) + size > userQuotaBytes(user)) return 'Not enough space in your drive.';
  return null;
}

module.exports = {
  userRoot, uploadBlocker,
  removeAll,
  TMP, MAX_FILE_MB, TOTAL_GB, USER_GB, GB,
  resolveIn, list, mkdir, remove, rename, accept,
  userUsed, userQuotaBytes, platform, breakdown, categoryOf,
};
