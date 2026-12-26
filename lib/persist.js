/**
 * Bot persistence: nothing a bot owns is lost on a restart, crash or redeploy.
 *
 *   1. BOT STATE   - the WhatsApp session keys (session_<id>/) and the bot's own data (data_<id>/:
 *                    group settings, warnings, economy, config overrides...) are zipped to MongoDB
 *                    (GridFS) whenever they change, and put back on boot when the disk is fresh.
 *   2. MEDIA       - every photo, voice note, video, sticker and document the bot receives or sends
 *                    is saved by the bot at once to data_<id>/media/ (the bridge shim does this while
 *                    WhatsApp still has the file) and mirrored to MongoDB. The console can open any
 *                    of them later, even with the bot offline or after a redeploy.
 *
 * Without MONGODB_URI the same files stay on the local disk (use a persistent disk on Render to keep
 * them across redeploys); with it, the cloud copy refills a wiped disk automatically.
 *
 * Env: MEDIA_CLOUD_MB (default 400: how much media is mirrored to MongoDB in total; the free Atlas
 * tier holds 512 MB), MEDIA_LOCAL_MB (default 1500 per bot), BOTSTATE_MAX_MB (default 40 per bot).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoSync = require('./mongo-sync');

const BOT_DIR = process.env.BOT_DIR || path.join(__dirname, '..', 'bots', 'ladybug');
const CLOUD_CAP = (Number(process.env.MEDIA_CLOUD_MB) || 400) * 1048576;
const STATE_MAX = (Number(process.env.BOTSTATE_MAX_MB) || 40) * 1048576;
const STATE_EVERY_MS = 60 * 1000;

const safeId = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '');
const dataDir = (id) => path.join(BOT_DIR, `data_${safeId(id)}`);
const sessionDir = (id) => path.join(BOT_DIR, `session_${safeId(id)}`);
const mediaDir = (id) => path.join(dataDir(id), 'media');
const mediaFile = (id, msgId) => path.join(mediaDir(id), safeId(msgId) + '.dat');
const metaFile = (id, msgId) => path.join(mediaDir(id), safeId(msgId) + '.json');

const stats = { stateAt: {}, mediaUp: 0, mediaDown: 0, lastError: null };
const uploaded = new Map(); // botId -> Set of media file names already in the cloud
const timers = new Map(); // botId -> debounce timer
const sigs = new Map(); // botId -> last backed-up state signature
const busy = new Set();
let cloudBytes = null;

/* ------------------------------------------------------------------ helpers */
function walk(dir, base, skip, out = []) {
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const d of list) {
    const rel = base ? base + '/' + d.name : d.name;
    if (skip(rel, d)) continue;
    const full = path.join(dir, d.name);
    if (d.isDirectory()) walk(full, rel, skip, out);
    else if (d.isFile()) out.push({ rel, full });
  }
  return out;
}

// Things that are mirrored by their own code paths (history, ledger, media) or are scratch space.
const skipData = (rel) => rel === 'media' || rel.startsWith('media/') || rel === 'webchat.json' || rel.endsWith('.tmp') || rel.startsWith('tmp') || rel === 'temp' || rel.startsWith('temp/');
const skipSession = (rel) => rel.endsWith('.tmp');

function stateFiles(id) {
  return [
    ...walk(sessionDir(id), '', skipSession).map((f) => ({ ...f, rel: 'session/' + f.rel })),
    ...walk(dataDir(id), '', skipData).map((f) => ({ ...f, rel: 'data/' + f.rel })),
  ];
}

function signature(files) {
  const h = crypto.createHash('md5');
  for (const f of files) {
    try { const st = fs.statSync(f.full); h.update(f.rel + ':' + st.size + ':' + Math.floor(st.mtimeMs) + ';'); } catch (e) { /* vanished */ }
  }
  return h.digest('hex');
}

function upload(bucket, filename, buf, metadata) {
  return new Promise((resolve, reject) => {
    const up = bucket.openUploadStream(filename, { metadata });
    up.on('error', reject);
    up.on('finish', () => resolve(up.id));
    up.end(buf);
  });
}

async function download(bucket, filename) {
  const files = await bucket.find({ filename }).sort({ uploadDate: -1 }).limit(1).toArray();
  if (!files.length) return null;
  const chunks = [];
  await new Promise((resolve, reject) => {
    bucket.openDownloadStream(files[0]._id).on('data', (c) => chunks.push(c)).on('end', resolve).on('error', reject);
  });
  return Buffer.concat(chunks);
}

/* ------------------------------------------------------------------ bot state (session + data) */
async function backupState(id, force) {
  const bucket = mongoSync.gridfs('botstate');
  if (!bucket) return false;
  const files = stateFiles(id);
  if (!files.length) return false;
  const sig = signature(files);
  if (!force && sigs.get(id) === sig) return false;
  const lock = 'state:' + id;
  if (busy.has(lock)) return false;
  busy.add(lock);
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip();
    for (const f of files) {
      try { zip.addFile(f.rel, fs.readFileSync(f.full)); } catch (e) { /* file changed while reading */ }
    }
    const buf = zip.toBuffer();
    if (buf.length > STATE_MAX) { stats.lastError = `bot state for ${id} is ${Math.round(buf.length / 1048576)} MB, over the limit`; return false; }
    const fname = safeId(id) + '.zip';
    const old = await bucket.find({ filename: fname }).toArray();
    await upload(bucket, fname, buf, { at: Date.now(), files: files.length });
    for (const o of old) { try { await bucket.delete(o._id); } catch (e) { /* ignore */ } }
    sigs.set(id, sig);
    stats.stateAt[id] = Date.now();
    return true;
  } catch (e) {
    stats.lastError = e.message;
    return false;
  } finally { busy.delete(lock); }
}

/** Fill a fresh disk from the cloud copy. Only writes files that are missing, so live state is never overwritten. */
async function restoreState(id) {
  const bucket = mongoSync.gridfs('botstate');
  if (!bucket) return 0;
  try {
    const buf = await download(bucket, safeId(id) + '.zip');
    if (!buf) return 0;
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(buf);
    const sessionMissing = !fs.existsSync(path.join(sessionDir(id), 'creds.json'));
    let n = 0;
    for (const e of zip.getEntries()) {
      if (e.isDirectory) continue;
      const name = e.entryName;
      const isSession = name.startsWith('session/');
      if (!isSession && !name.startsWith('data/')) continue;
      if (name.includes('..')) continue;
      const dest = path.join(isSession ? sessionDir(id) : dataDir(id), name.replace(/^(session|data)\//, ''));
      // session keys only come back as a complete set (a half old, half new key store breaks decryption)
      if (isSession ? !sessionMissing : fs.existsSync(dest)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.getData());
      n++;
    }
    if (n) console.log(`[persist] restored ${n} file(s) of bot ${id} from the cloud copy`);
    return n;
  } catch (e) {
    stats.lastError = e.message;
    return 0;
  }
}

/* ------------------------------------------------------------------ media */
async function knownUploads(id) {
  if (uploaded.has(id)) return uploaded.get(id);
  const set = new Set();
  uploaded.set(id, set);
  const bucket = mongoSync.gridfs('wamedia');
  if (!bucket) { uploaded.delete(id); return set; }
  try {
    const rx = new RegExp('^' + safeId(id).replace(/[-_]/g, '\\$&') + '/');
    const list = await bucket.find({ filename: rx }).project({ filename: 1 }).toArray();
    for (const f of list) set.add(f.filename.slice(safeId(id).length + 1));
  } catch (e) { uploaded.delete(id); stats.lastError = e.message; }
  return set;
}

async function cloudUsage(bucket) {
  if (cloudBytes != null) return cloudBytes;
  try {
    const r = await bucket.s._filesCollection.aggregate([{ $group: { _id: null, n: { $sum: '$length' } } }]).toArray();
    cloudBytes = r.length ? r[0].n : 0;
  } catch (e) { cloudBytes = 0; }
  return cloudBytes;
}

async function mirrorMedia(id) {
  const lock = 'media:' + id;
  if (busy.has(lock)) return 0;
  const bucket = mongoSync.gridfs('wamedia');
  if (!bucket) return 0;
  busy.add(lock);
  let n = 0;
  try {
    const have = await knownUploads(id);
    let names;
    try { names = fs.readdirSync(mediaDir(id)); } catch (e) { return 0; }
    // upload the small meta file after its media so a half-finished upload is never mistaken for a full one
    names.sort((a, b) => (a.endsWith('.json') ? 1 : 0) - (b.endsWith('.json') ? 1 : 0));
    let used = await cloudUsage(bucket);
    for (const name of names) {
      if (have.has(name) || name.endsWith('.tmp')) continue;
      const full = path.join(mediaDir(id), name);
      let buf;
      try { buf = fs.readFileSync(full); } catch (e) { continue; }
      if (used + buf.length > CLOUD_CAP) { stats.lastError = 'cloud media cap reached: new files stay on the local disk only'; continue; }
      try {
        await upload(bucket, safeId(id) + '/' + name, buf, { at: Date.now() });
        have.add(name);
        used += buf.length; cloudBytes = used; n++; stats.mediaUp++;
      } catch (e) { stats.lastError = e.message; }
    }
  } finally { busy.delete(lock); }
  return n;
}

/** The bot told us it saved a file: mirror shortly (debounced so a burst is one pass). */
function scheduleMedia(id) {
  if (!mongoSync.status().ready || timers.has(id)) return;
  const t = setTimeout(() => { timers.delete(id); mirrorMedia(id).catch(() => {}); }, 3000);
  if (t.unref) t.unref();
  timers.set(id, t);
}

/** Read one saved file for the console: local disk first, then the cloud copy (which is cached back to disk). */
async function getMedia(id, msgId) {
  const f = mediaFile(id, msgId), m = metaFile(id, msgId);
  if (!fs.existsSync(f) && mongoSync.status().ready) {
    const bucket = mongoSync.gridfs('wamedia');
    if (bucket) {
      try {
        const base = safeId(id) + '/' + safeId(msgId);
        const data = await download(bucket, base + '.dat');
        if (data) {
          fs.mkdirSync(mediaDir(id), { recursive: true });
          fs.writeFileSync(f, data);
          const meta = await download(bucket, base + '.json');
          if (meta) fs.writeFileSync(m, meta);
          stats.mediaDown++;
        }
      } catch (e) { stats.lastError = e.message; }
    }
  }
  if (!fs.existsSync(f)) return null;
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(m, 'utf8')); } catch (e) { /* no sidecar */ }
  return { buf: fs.readFileSync(f), meta };
}

function hasMedia(id, msgId) { return fs.existsSync(mediaFile(id, msgId)); }

/* ------------------------------------------------------------------ lifecycle */
async function restoreAll(botIds) {
  if (!mongoSync.status().ready) return 0;
  let n = 0;
  for (const id of botIds) n += await restoreState(id);
  return n;
}

let loop = null;
function startLoop(listBotIds) {
  if (loop) return;
  loop = setInterval(async () => {
    if (!mongoSync.status().ready) return;
    for (const id of listBotIds()) {
      try { await backupState(id); await mirrorMedia(id); } catch (e) { stats.lastError = e.message; }
    }
  }, STATE_EVERY_MS);
  if (loop.unref) loop.unref();
}

async function flushAll(botIds) {
  let n = 0;
  for (const id of botIds) { try { if (await backupState(id, true)) n++; await mirrorMedia(id); } catch (e) { /* best effort */ } }
  return n;
}

async function purge(id) {
  try { fs.rmSync(mediaDir(id), { recursive: true, force: true }); } catch (e) { /* none */ }
  const b1 = mongoSync.gridfs('botstate'), b2 = mongoSync.gridfs('wamedia');
  try { if (b1) for (const f of await b1.find({ filename: safeId(id) + '.zip' }).toArray()) await b1.delete(f._id); } catch (e) { /* ignore */ }
  try { if (b2) for (const f of await b2.find({ filename: new RegExp('^' + safeId(id).replace(/[-_]/g, '\\$&') + '/') }).toArray()) await b2.delete(f._id); } catch (e) { /* ignore */ }
  uploaded.delete(id); cloudBytes = null;
}

function status() { return { ...stats, cloudMediaBytes: cloudBytes }; }

/** Saved media for a bot (local disk + cloud copy), newest first: [{id, size, at, cloud}]. */
async function listMedia(id, limit = 200) {
  const out = new Map();
  try {
    for (const n of fs.readdirSync(mediaDir(id))) {
      if (!n.endsWith('.dat')) continue;
      const st = fs.statSync(path.join(mediaDir(id), n));
      out.set(n.slice(0, -4), { id: n.slice(0, -4), size: st.size, at: st.mtimeMs, cloud: false });
    }
  } catch (e) { /* no local media yet */ }
  const bucket = mongoSync.gridfs('wamedia');
  if (bucket) {
    try {
      const pre = safeId(id) + '/';
      const rx = new RegExp('^' + pre.replace(/[-_\/]/g, '\\$&') + '.+\\.dat$');
      const list = await bucket.find({ filename: rx }).sort({ uploadDate: -1 }).limit(limit).project({ filename: 1, length: 1, uploadDate: 1 }).toArray();
      for (const f of list) {
        const mid = f.filename.slice(pre.length, -4);
        const cur = out.get(mid) || { id: mid, size: f.length, at: +new Date(f.uploadDate) };
        cur.cloud = true; out.set(mid, cur);
      }
    } catch (e) { stats.lastError = e.message; }
  }
  return [...out.values()].sort((a, b) => b.at - a.at).slice(0, limit);
}

module.exports = { listMedia, backupState, restoreState, restoreAll, startLoop, flushAll, scheduleMedia, mirrorMedia, getMedia, hasMedia, purge, status, mediaDir, mediaFile, metaFile };
