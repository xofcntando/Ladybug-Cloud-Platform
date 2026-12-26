/**
 * Panel storage backup (X Systems / Hydrodactyl / Pterodactyl).
 *
 * Uses a server on a Pterodactyl-compatible panel as persistent storage, so a wiped
 * disk (Render free plan redeploy / sleep) is refilled on boot. It mirrors:
 *   - db.json (users, bots, coins, subscriptions)   -> <DIR>/db.json
 *   - login sessions + cookie secret                -> <DIR>/sessions.json
 *   - per-bot state (WhatsApp keys + bot data)      -> <DIR>/bots/<botId>.zip
 *
 * It runs next to the optional MongoDB backup (lib/mongo-sync.js); either one, or both,
 * can be on. With no PANEL_* variables everything here is a harmless no-op.
 *
 * Env:
 *   PANEL_URL        e.g. https://panel.xsystemshosting.com
 *   PANEL_API_KEY    client API key of the panel account
 *   PANEL_SERVER_ID  short server id (the 8 character id in the panel URL)
 *   PANEL_DAEMON     'wings' (default) or 'elytra' - the route family of the panel
 *   PANEL_DIR        remote folder (default /ladybug)
 *   PANEL_STATE_MAX_MB  max zipped size per bot (default 40)
 *   PANEL_TIMEOUT_MS    per-request timeout (default 45000)
 *   PANEL_RETRIES       attempts for a read that fails with a 5xx/timeout (default 3)
 *   PANEL_RETRY_DELAYS  backoff between those attempts (default 1500,5000,12000 ms)
 *   PANEL_LOOP_MS       background sync interval (default 120000)
 *   PANEL_FIRST_TICK_MS delay before the first background attempt (default 15000)
 *
 * Resilience: a panel that is slow, restarting or rate-limiting must never take the
 * platform down and must never switch the backup off for the rest of the run. Reads are
 * retried with backoff, and a failed boot restore is retried in the background until it
 * succeeds - the previous version disabled the backup until the next restart after one
 * 504 from the panel's proxy.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const cfg = () => ({
  url: (process.env.PANEL_URL || '').replace(/\/+$/, ''),
  key: process.env.PANEL_API_KEY || process.env.HYDRO_API_KEY || '',
  server: process.env.PANEL_SERVER_ID || '',
  daemon: process.env.PANEL_DAEMON || 'wings',
  dir: '/' + String(process.env.PANEL_DIR || '/ladybug').replace(/^\/+|\/+$/g, ''),
});

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const BOT_DIR = process.env.BOT_DIR || path.join(__dirname, '..', 'bots', 'ladybug');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SESS_DIR = path.join(DATA_DIR, 'sessions');
const SECRET_FILE = path.join(DATA_DIR, '.session-secret');
const STATE_MAX = (Number(process.env.PANEL_STATE_MAX_MB) || 40) * 1048576;
const STATE_EVERY_MS = Math.max(1000, Number(process.env.PANEL_LOOP_MS) || 2 * 60 * 1000);
const FIRST_TICK_MS = Math.max(0, Number(process.env.PANEL_FIRST_TICK_MS) || 15000);
const TIMEOUT_MS = Math.max(1000, Number(process.env.PANEL_TIMEOUT_MS) || 45000);
const RETRIES = Math.max(1, Number(process.env.PANEL_RETRIES) || 3);
const RETRY_DELAYS = (() => {
  const raw = String(process.env.PANEL_RETRY_DELAYS || '1500,5000,12000');
  const list = raw.split(',').map((n) => Number(String(n).trim())).filter((n) => Number.isFinite(n) && n >= 0);
  return list.length ? list : [1500, 5000, 12000];
})();

const state = {
  enabled: false,
  ready: false,
  lastPushAt: null,
  lastRestoreAt: null,
  restored: null,
  lastError: null,
  lastErrorAt: null,
  attempts: 0,
  dir: '/ladybug',
};
const safeId = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '');

function enabled() {
  const c = cfg();
  state.enabled = !!(c.url && c.key && c.server);
  return state.enabled;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ panel API */
async function apiOnce(method, route, { query, body, headers, raw } = {}) {
  const c = cfg();
  const u = new URL(`${c.url}/api/client/servers/${c.daemon}/${c.server}/${route}`);
  for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
  let res;
  try {
    res = await fetch(u, {
      method,
      headers: { Authorization: `Bearer ${c.key}`, Accept: 'application/json', ...(headers || {}) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    // AbortError (timeout), ECONNRESET, ENOTFOUND, socket hang up...
    const err = new Error(`panel ${method} ${route} -> ${e.name === 'TimeoutError' || e.name === 'AbortError' ? `timeout after ${TIMEOUT_MS}ms` : e.message}`);
    err.status = 0;
    throw err;
  }
  if (raw) return res;
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) {
    const e = new Error(`panel ${method} ${route} -> ${res.status}`);
    e.status = res.status;
    e.body = text.slice(0, 200);
    throw e;
  }
  try { return JSON.parse(text); } catch (e) { return text; }
}

const retryable = (e) => !e.status || e.status === 408 || e.status === 429 || e.status >= 500;

/** Reads are retried with backoff; writes are attempted once (callers retry them). */
async function api(method, route, opts) {
  const tries = method === 'GET' ? RETRIES : 1;
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await apiOnce(method, route, opts); } catch (e) {
      last = e;
      if (i === tries - 1 || !retryable(e)) break;
      await sleep(RETRY_DELAYS[Math.min(i, RETRY_DELAYS.length - 1)]);
    }
  }
  throw last;
}

async function mkdirp(dir) {
  const parts = dir.split('/').filter(Boolean);
  let root = '/';
  for (const p of parts) {
    try { await api('POST', 'files/create-folder', { body: JSON.stringify({ root, name: p }), headers: { 'Content-Type': 'application/json' } }); } catch (e) { /* exists */ }
    root = (root === '/' ? '' : root) + '/' + p;
  }
}

/** Write a Buffer/string to a remote path (overwrites). */
async function put(remote, buf) {
  const dir = path.posix.dirname(remote), name = path.posix.basename(remote);
  const send = async (directory) => {
    const signed = await api('GET', 'files/upload', { query: { directory } });
    const url = new URL(signed.attributes.url);
    url.searchParams.set('directory', directory);
    const fd = new FormData();
    fd.append('files', new Blob([buf]), name);
    return fetch(url, { method: 'POST', body: fd, signal: AbortSignal.timeout(120000) });
  };
  let res;
  try {
    res = await send(dir);
  } catch (e) {
    await sleep(2000);
    res = await send(dir);
  }
  if (res.status === 404 || res.status === 400) { // folder missing: create it and retry once
    await mkdirp(dir);
    res = await send(dir);
  }
  if (!res.ok) throw new Error(`panel upload ${remote} -> ${res.status}`);
}

/** True/false whether a remote file exists (decided from the directory listing, so real errors still throw). */
async function exists(remote) {
  const dir = path.posix.dirname(remote), name = path.posix.basename(remote);
  let list;
  try {
    list = await api('GET', 'files/list', { query: { directory: dir } });
  } catch (e) {
    // 404 = the folder is not there yet. A 5xx here means the panel/daemon is unwell,
    // and pretending the file is missing would silently skip a restore, so it throws.
    if (e.status === 404) return false;
    throw e;
  }
  return !!(list && list.data || []).find((f) => f.attributes && f.attributes.is_file && f.attributes.name === name);
}

/** Read a remote file as a Buffer, or null when it does not exist. Any other failure throws. */
async function get(remote) {
  if (!(await exists(remote))) return null;
  const signed = await api('GET', 'files/download', { query: { file: remote } });
  const res = await fetch(signed.attributes.url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`panel download ${remote} -> ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function del(remote) {
  await api('POST', 'files/delete', { body: JSON.stringify({ root: path.posix.dirname(remote), files: [path.posix.basename(remote)] }), headers: { 'Content-Type': 'application/json' } });
}

/* ------------------------------------------------------------------ db.json */
let pendingDb = null, pushTimer = null, lastDbHash = '';

function pushDb(json) {
  if (!state.enabled) return;
  pendingDb = json;
  if (state.ready && !pushTimer) {
    pushTimer = setTimeout(() => { pushTimer = null; flush().catch(() => {}); }, 5000);
    if (pushTimer.unref) pushTimer.unref();
  }
}

async function flush() {
  if (!state.enabled || !state.ready || !pendingDb) return;
  const json = pendingDb; pendingDb = null;
  const h = crypto.createHash('md5').update(json).digest('hex');
  if (h === lastDbHash) return;
  try {
    await put(cfg().dir + '/db.json', json);
    lastDbHash = h; state.lastPushAt = Date.now(); state.lastError = null;
  } catch (e) {
    state.lastError = e.message;
    state.lastErrorAt = Date.now();
    if (!pendingDb) pendingDb = json;
    console.error('[panel] db push failed:', e.message);
  }
}

/* ------------------------------------------------------------------ sessions */
let lastSessSig = '';
function readSessions() {
  const out = {};
  try {
    for (const f of fs.readdirSync(SESS_DIR)) {
      if (!f.endsWith('.json')) continue;
      try { out[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(SESS_DIR, f), 'utf8')); } catch (e) { /* skip */ }
    }
  } catch (e) { /* no sessions yet */ }
  return out;
}

async function syncSessions() {
  if (!state.ready) return false;
  const sessions = readSessions();
  let secret = null;
  try { secret = fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch (e) { /* none yet */ }
  const json = JSON.stringify({ sessions, secret, at: Date.now() });
  const sig = crypto.createHash('md5').update(JSON.stringify({ sessions, secret })).digest('hex');
  if (sig === lastSessSig) return false;
  await put(cfg().dir + '/sessions.json', json);
  lastSessSig = sig;
  return true;
}

/* ------------------------------------------------------------------ bot state */
const botSigs = new Map();
const sessionDir = (id) => path.join(BOT_DIR, `session_${safeId(id)}`);
const dataDir = (id) => path.join(BOT_DIR, `data_${safeId(id)}`);

function walk(dir, base, skip, out = []) {
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const d of list) {
    const rel = base ? base + '/' + d.name : d.name;
    if (skip(rel)) continue;
    const full = path.join(dir, d.name);
    if (d.isDirectory()) walk(full, rel, skip, out); else if (d.isFile()) out.push({ rel, full });
  }
  return out;
}
const skipData = (rel) => rel === 'media' || rel.startsWith('media/') || rel === 'webchat.json' || rel.endsWith('.tmp') || rel.startsWith('tmp') || rel === 'temp' || rel.startsWith('temp/');

function stateFiles(id) {
  return [
    ...walk(sessionDir(id), '', (r) => r.endsWith('.tmp')).map((f) => ({ ...f, rel: 'session/' + f.rel })),
    ...walk(dataDir(id), '', skipData).map((f) => ({ ...f, rel: 'data/' + f.rel })),
  ];
}

function signature(files) {
  const h = crypto.createHash('md5');
  for (const f of files) { try { const st = fs.statSync(f.full); h.update(f.rel + ':' + st.size + ':' + Math.floor(st.mtimeMs) + ';'); } catch (e) { /* vanished */ } }
  return h.digest('hex');
}

async function backupBot(id, force) {
  if (!state.ready) return false;
  const files = stateFiles(id);
  if (!files.length) return false;
  const sig = signature(files);
  if (!force && botSigs.get(id) === sig) return false;
  const AdmZip = require('adm-zip');
  const zip = new AdmZip();
  for (const f of files) { try { zip.addFile(f.rel, fs.readFileSync(f.full)); } catch (e) { /* changed while reading */ } }
  const buf = zip.toBuffer();
  if (buf.length > STATE_MAX) { state.lastError = `bot ${id} state is ${Math.round(buf.length / 1048576)} MB, over the limit`; return false; }
  await put(`${cfg().dir}/bots/${safeId(id)}.zip`, buf);
  botSigs.set(id, sig);
  return true;
}

async function restoreBot(id) {
  const buf = await get(`${cfg().dir}/bots/${safeId(id)}.zip`);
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
    if (isSession ? !sessionMissing : fs.existsSync(dest)) continue; // session keys only return as a complete set
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, e.getData());
    n++;
  }
  return n;
}

/* ------------------------------------------------------------------ boot */
/** One restore attempt. Throws when the panel cannot be read. */
async function restoreOnce() {
  await mkdirp(cfg().dir);
  const remoteBuf = await get(cfg().dir + '/db.json');
  let local = null;
  try { local = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) { /* none */ }
  if (remoteBuf) {
    const remote = JSON.parse(remoteBuf.toString('utf8'));
    const remoteAt = (remote.meta && remote.meta.savedAt) || 0, localAt = (local && local.meta && local.meta.savedAt) || 0;
    // Never let a smaller panel copy replace a fuller db (e.g. 9 users restored from MongoDB vs a fresh 1-user panel copy).
    const fewer = (remote.users || []).length < ((local && local.users) || []).length;
    if (remoteAt > localAt && !fewer) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(remote, null, 2));
      state.restored = { users: (remote.users || []).length, bots: (remote.bots || []).length };
      console.log(`[panel] restored ${state.restored.users} user(s), ${state.restored.bots} bot(s) from the panel server`);
    } else if (local) pendingDb = JSON.stringify(local);
  } else if (local) pendingDb = JSON.stringify(local);

  const sBuf = await get(cfg().dir + '/sessions.json');
  if (sBuf) {
    const s = JSON.parse(sBuf.toString('utf8'));
    fs.mkdirSync(SESS_DIR, { recursive: true });
    let n = 0;
    for (const [id, sess] of Object.entries(s.sessions || {})) {
      const f = path.join(SESS_DIR, safeId(id) + '.json');
      if (!fs.existsSync(f)) { fs.writeFileSync(f, JSON.stringify(sess)); n++; }
    }
    if (s.secret && !fs.existsSync(SECRET_FILE)) { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(SECRET_FILE, s.secret, { mode: 0o600 }); }
    if (n) console.log(`[panel] restored ${n} login session(s)`);
  }

  state.ready = true;
  state.lastRestoreAt = Date.now();
  state.lastError = null;
  state.lastErrorAt = null;
  state.attempts = 0;
  if (pendingDb) pushDb(pendingDb);
  startLoop();
}

/**
 * Boot entry point. Never throws and never gives up: a panel that answers 504 while
 * its daemon is busy is retried in the background instead of switching the backup off.
 */
async function restore() {
  if (!enabled()) return state;
  state.dir = cfg().dir;
  try {
    await restoreOnce();
  } catch (e) {
    state.ready = false;
    state.attempts += 1;
    state.lastError = e.message;
    state.lastErrorAt = Date.now();
    console.error(`[panel] restore failed (attempt ${state.attempts}) - will retry in the background:`, e.message);
  }
  startLoop(); // keeps retrying until the panel answers, then backs up every 2 minutes
  return state;
}

/** Called from server.js once the db is on disk: put each bot's keys + data back. */
async function restoreAll(botIds) {
  if (!state.ready) return 0;
  let n = 0;
  for (const id of botIds || []) { try { n += await restoreBot(id); } catch (e) { state.lastError = e.message; state.lastErrorAt = Date.now(); } }
  if (n) console.log(`[panel] restored ${n} bot file(s) from the panel server`);
  return n;
}

let loop = null;
function startLoop() {
  if (loop) return;
  const tick = async () => {
    if (!state.ready) {
      // Still not connected (panel restarting, proxy timeout, key rotated...). Try again.
      try {
        await restoreOnce();
        console.log('[panel] backup connected after retry');
      } catch (e) {
        state.attempts += 1;
        state.lastError = e.message;
        state.lastErrorAt = Date.now();
        console.error(`[panel] restore retry ${state.attempts} failed:`, e.message);
      }
      return;
    }
    try {
      await flush();
      await syncSessions();
      let ids = [];
      try { ids = (JSON.parse(fs.readFileSync(DB_FILE, 'utf8')).bots || []).map((b) => b.id); } catch (e) { /* no db */ }
      for (const id of ids) { try { await backupBot(id); } catch (e) { state.lastError = e.message; state.lastErrorAt = Date.now(); } }
      state.lastPushAt = Date.now();
    } catch (e) { state.lastError = e.message; state.lastErrorAt = Date.now(); console.error('[panel] sync failed:', e.message); }
  };
  loop = setInterval(tick, STATE_EVERY_MS);
  if (loop.unref) loop.unref();
  const first = setTimeout(tick, FIRST_TICK_MS);
  if (first.unref) first.unref();
}

async function close() {
  if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
  if (loop) { clearInterval(loop); loop = null; }
  try { await Promise.race([flush(), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* ignore */ }
}

function status() { enabled(); return { ...state, dir: cfg().dir }; }

module.exports = { restore, restoreAll, pushDb, flush, syncSessions, backupBot, restoreBot, close, status, enabled, put, get, del, exists, mkdirp };
