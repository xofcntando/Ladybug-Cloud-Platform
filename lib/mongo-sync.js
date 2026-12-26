/**
 * Optional MongoDB backup.
 *
 * Set MONGODB_URI (e.g. a free MongoDB Atlas cluster) and Ladybug Cloud will:
 *   - mirror the whole database (users, bots, coins, subscriptions) to MongoDB
 *     a couple of seconds after every change,
 *   - mirror login sessions,
 *   - restore both automatically on boot when the local disk is empty
 *     (Render free plan wipes it on every redeploy / wake from sleep).
 *
 * Without MONGODB_URI everything is a harmless no-op and the local JSON file
 * store is used on its own.
 */
const fs = require('fs');
const path = require('path');

// MongoDB is ON whenever MONGODB_URI is set (that is the whole point of setting it: without it every
// redeploy of an ephemeral host starts from an empty disk). Opt OUT with DISABLE_MONGO=1.
// ENABLE_MONGO is still honoured as an explicit "on" but is no longer required.
const DISABLED = ['1','true','on','yes'].includes(String(process.env.DISABLE_MONGO || process.env.DISABLE_MONGODB || '').toLowerCase())
  && !['1','true','on','yes'].includes(String(process.env.ENABLE_MONGO || process.env.MONGODB_ENABLE || '').toLowerCase());
const URI = DISABLED ? '' : (process.env.MONGODB_URI || process.env.MONGO_URL || '');
const DB_NAME = process.env.MONGODB_DB || 'ladybug_cloud';
// Atlas from a slow host can need >8s for the TLS handshake; the old 8s limit made the restore give up for the whole run.
const CONNECT_MS = Math.max(5000, Number(process.env.MONGO_CONNECT_TIMEOUT_MS) || 20000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SESS_DIR = path.join(DATA_DIR, 'sessions');

const state = {
  enabled: !!URI,
  connected: false,
  ready: false, // true only after a successful restore check - guards against overwriting the backup with an empty db
  lastPushAt: null,
  lastRestoreAt: null,
  restored: null, // what was restored on boot
  lastError: null,
};

let client = null;
let cols = null;
let pushTimer = null;
let pendingDb = null;

async function connect() {
  const { MongoClient } = require('mongodb');
  client = new MongoClient(URI, { serverSelectionTimeoutMS: CONNECT_MS, connectTimeoutMS: CONNECT_MS, socketTimeoutMS: Math.max(CONNECT_MS, 45000), maxPoolSize: 5 });
  await client.connect();
  const db = client.db(DB_NAME);
  cols = { main: db.collection('backup'), sessions: db.collection('sessions'), chats: db.collection('wachats'), ledger: db.collection('waledger') };
  try { cols.ledger.createIndex({ b: 1, k: 1 }).catch(() => {}); } catch (e) { /* index is an optimisation only */ }
  state.connected = true;
  startAutoClear();
}

/* Auto-clear (plan-aware): saved chat MESSAGES older than the owner's plan history are deleted
 * (free 7 days, Starter 30, Pro 90, Studio 365 - see lib/plans.js). Unknown owners get the longest plan, never less.
 * Only messages (k:'m') with a real timestamp are removed. The main backup, login sessions, bot session keys,
 * chat/contact metadata and snapshots are NEVER touched. MONGO_CHAT_TTL_DAYS=<n> forces one value for everyone; 0 disables clearing. */
let clearTimer = null;
function historyDaysFor(botId, longest) {
  try {
    const store = require('./store');
    const plans = require('./plans');
    const bot = store.findBotById(botId);
    const user = bot && store.findUserById(bot.userId);
    if (!user) return longest;
    const d = Number(plans.limitsFor(user).historyDays);
    return d > 0 ? d : longest;
  } catch (e) { return longest; }
}
async function autoClear() {
  if (!cols) return;
  const forced = process.env.MONGO_CHAT_TTL_DAYS;
  if (forced !== undefined && forced !== '' && !(Number(forced) > 0)) return; // explicitly disabled
  try {
    const plans = require('./plans');
    const longest = Math.max(365, ...Object.values(plans.PLANS).map((p) => Number(p.historyDays()) || 0));
    if (!require('./store').findBotById) return;
    let removed = 0;
    const bots = await cols.ledger.distinct('b', { k: 'm' });
    for (const botId of bots) {
      const days = forced ? Number(forced) : historyDaysFor(botId, longest);
      const cutoffSec = Math.floor((Date.now() - days * 86400000) / 1000);
      const r = await cols.ledger.deleteMany({ b: botId, k: 'm', ts: { $gt: 0, $lt: cutoffSec } });
      removed += r.deletedCount || 0;
    }
    if (removed > 0) console.log(`[mongo] auto-clear: removed ${removed} saved messages older than each owner's plan history`);
  } catch (e) { state.lastError = e.message; }
}
function startAutoClear() {
  if (clearTimer) return;
  setTimeout(autoClear, 60000).unref();
  clearTimer = setInterval(autoClear, 6 * 3600 * 1000);
  clearTimer.unref();
}

function readLocalDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) {
    return null;
  }
}

/* Boot could not reach Atlas. Keep trying in the background instead of staying "backup disabled" until the next
 * redeploy. When Mongo finally answers: if this host has NO users (wiped disk) the backup is restored and the process
 * restarts once so the app boots on the restored data. If local data exists, backup simply switches on. */
let lateTimer = null;
let lateMode = false;
function scheduleLateRestore() {
  if (lateTimer || !state.enabled || state.connected) return;
  lateTimer = setTimeout(async () => {
    lateTimer = null;
    try {
      lateMode = true;
      await restore();
      if (state.ready) {
        if (state.restored && state.restored.users) {
          console.log('[mongo] late restore done - restarting once to load the restored data');
          state.ready = false; pendingDb = null; if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; } // never push the empty in-memory db over the backup
          process.exit(0);
        } else console.log('[mongo] connection recovered - backup is on');
      }
    } catch (e) { console.error('[mongo] late retry failed:', e.message); }
    finally { lateMode = false; }
  }, 30000);
  if (lateTimer.unref) lateTimer.unref();
}

async function restore() {
  if (!state.enabled) return state;
  let lastErr = null;
  for (let attempt = 1; attempt <= 4 && !state.connected; attempt++) {
    try {
      await connect();
    } catch (e) {
      lastErr = e;
      console.error(`[mongo] connect attempt ${attempt}/4 failed: ${e.message}`);
      if (attempt < 4) await new Promise((r) => setTimeout(r, 3000));
    }
  }
  if (!state.connected) {
    state.lastError = lastErr ? lastErr.message : 'connection failed';
    console.error('[mongo] could not connect yet (' + state.lastError + '). Check MONGODB_URI / Atlas network access (allow 0.0.0.0/0). Retrying in the background.');
    scheduleLateRestore();
    return state;
  }

  try {
    const remote = await cols.main.findOne({ _id: 'db' });
    const local = readLocalDb();
    const remoteAt = remote && remote.data && remote.data.meta && remote.data.meta.savedAt || 0;
    const localAt = local && local.meta && local.meta.savedAt || 0;

    // After a late (post-boot) connect, a freshly created empty local db must never win over a fuller backup.
    const remoteUsers = remote && remote.data && (remote.data.users || []).length || 0;
    const localUsers = local && (local.users || []).length || 0;
    const remoteFuller = lateMode && remoteUsers > localUsers;
    if (remote && remote.data && (remoteAt > localAt || remoteFuller)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(remote.data, null, 2));
      state.restored = { users: (remote.data.users || []).length, bots: (remote.data.bots || []).length };
      console.log(`[mongo] restored ${state.restored.users} user(s), ${state.restored.bots} bot(s) from MongoDB`);
    } else if (local) {
      console.log('[mongo] local data is current; backing it up');
      pendingDb = JSON.stringify(local);
    }

    // sessions
    fs.mkdirSync(SESS_DIR, { recursive: true });
    let n = 0;
    for await (const doc of cols.sessions.find({})) {
      const file = path.join(SESS_DIR, doc._id + '.json');
      if (!fs.existsSync(file)) {
        fs.writeFileSync(file, JSON.stringify(doc.sess));
        n++;
      }
    }
    if (n) console.log(`[mongo] restored ${n} login session(s)`);

    // secrets file for stable cookie signing
    const secret = await cols.main.findOne({ _id: 'secret' });
    const secretFile = path.join(DATA_DIR, '.session-secret');
    if (secret && secret.value && !fs.existsSync(secretFile)) fs.writeFileSync(secretFile, secret.value, { mode: 0o600 });

    state.ready = true;
    state.lastRestoreAt = Date.now();
    state.lastError = null;
    if (pendingDb) schedulePush();
    // local sessions that Mongo doesn't know yet
    syncLocalSessions().catch(() => {});
    syncSecret().catch(() => {});
  } catch (e) {
    state.lastError = e.message;
    console.error('[mongo] restore failed - backup disabled for this run:', e.message);
  }
  return state;
}

async function syncLocalSessions() {
  if (!state.ready) return;
  for (const f of fs.readdirSync(SESS_DIR)) {
    if (!f.endsWith('.json')) continue;
    try {
      const sess = JSON.parse(fs.readFileSync(path.join(SESS_DIR, f), 'utf8'));
      await cols.sessions.updateOne({ _id: f.slice(0, -5) }, { $set: { sess, at: Date.now() } }, { upsert: true });
    } catch (e) { /* skip */ }
  }
}

async function syncSecret() {
  const f = path.join(DATA_DIR, '.session-secret');
  if (!state.ready || !fs.existsSync(f)) return;
  await cols.main.updateOne({ _id: 'secret' }, { $setOnInsert: { value: fs.readFileSync(f, 'utf8').trim() } }, { upsert: true });
}

function schedulePush() {
  if (pushTimer) return;
  pushTimer = setTimeout(async () => {
    pushTimer = null;
    await flush();
  }, 2000);
  if (pushTimer.unref) pushTimer.unref();
}

/** Called by the store after every write with the serialized db. */
function pushDb(json) {
  if (!state.enabled) return;
  pendingDb = json;
  if (state.ready) schedulePush();
}

async function flush() {
  if (!state.enabled || !state.ready || !pendingDb) return;
  const json = pendingDb;
  pendingDb = null;
  try {
    await cols.main.updateOne({ _id: 'db' }, { $set: { data: JSON.parse(json), updatedAt: new Date() } }, { upsert: true });
    state.lastPushAt = Date.now();
    state.lastError = null;
  } catch (e) {
    state.lastError = e.message;
    if (!pendingDb) pendingDb = json; // retry on next change
    console.error('[mongo] backup push failed:', e.message);
  }
}

function pushSession(sid, sess) {
  if (!state.ready) return;
  const id = String(sid).replace(/[^A-Za-z0-9_-]/g, '_');
  cols.sessions.updateOne({ _id: id }, { $set: { sess, at: Date.now() } }, { upsert: true }).catch((e) => {
    state.lastError = e.message;
  });
}

function deleteSession(sid) {
  if (!state.ready) return;
  const id = String(sid).replace(/[^A-Za-z0-9_-]/g, '_');
  cols.sessions.deleteOne({ _id: id }).catch(() => {});
}


/* ---- WhatsApp console history (one gzip'd snapshot per bot, written by lib/chat-archive.js) ---- */
async function pushChatStore(botId, gz) {
  if (!state.ready || !cols || !gz) return false;
  try {
    await cols.chats.updateOne({ _id: String(botId) }, { $set: { gz, at: Date.now() } }, { upsert: true });
    return true;
  } catch (e) { state.lastError = e.message; return false; }
}

async function getChatStore(botId) {
  if (!state.ready || !cols) return null;
  try {
    const doc = await cols.chats.findOne({ _id: String(botId) });
    if (!doc || !doc.gz) return null;
    const buf = doc.gz.buffer ? Buffer.from(doc.gz.buffer) : Buffer.from(doc.gz);
    return { gz: buf, at: doc.at || 0 };
  } catch (e) { return null; }
}

function deleteChatStore(botId) {
  if (!state.ready || !cols) return;
  cols.chats.deleteOne({ _id: String(botId) }).catch(() => {});
}


/* ---- chat ledger: one document per WhatsApp message (see chat-ledger.js) ---- */
async function pushLedger(docs) {
  if (!state.ready || !cols || !docs || !docs.length) return false;
  try {
    await cols.ledger.bulkWrite(docs.map((d) => ({
      updateOne: { filter: { _id: d._id }, update: { $set: { b: d.b, k: d.k, j: d.j, ts: d.ts, d: d.d, at: Date.now() } }, upsert: true },
    })), { ordered: false });
    return true;
  } catch (e) { state.lastError = e.message; return false; }
}

/** Number of saved messages for a bot, or null when the cloud is unreachable. */
async function countLedger(botId) {
  if (!state.ready || !cols) return null;
  try { return await cols.ledger.countDocuments({ b: String(botId), k: 'm' }); } catch (e) { state.lastError = e.message; return null; }
}

async function eachLedger(botId, fn) {
  if (!state.ready || !cols) return 0;
  let n = 0;
  const cur = cols.ledger.find({ b: String(botId) }, { batchSize: 500 });
  try { for await (const d of cur) { fn(d); n++; } } finally { try { await cur.close(); } catch (e) { /* ignore */ } }
  return n;
}

function deleteLedger(botId) {
  if (!state.ready || !cols) return;
  cols.ledger.deleteMany({ b: String(botId) }).catch(() => {});
}

async function close() {
  try {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    await Promise.race([flush(), new Promise((r) => setTimeout(r, 3000))]);
    if (client) await client.close();
  } catch (e) { /* ignore */ }
}

/** GridFS bucket (file storage in MongoDB) or null while the cloud copy is unavailable. */
function gridfs(name) {
  if (!state.ready || !client) return null;
  try {
    const { GridFSBucket } = require('mongodb');
    return new GridFSBucket(client.db(DB_NAME), { bucketName: name });
  } catch (e) { state.lastError = e.message; return null; }
}

function status() {
  return {
    enabled: state.enabled,
    connected: state.connected,
    ready: state.ready,
    lastPushAt: state.lastPushAt,
    lastRestoreAt: state.lastRestoreAt,
    restored: state.restored,
    lastError: state.lastError,
  };
}

function database() { return state.ready && client ? client.db(DB_NAME) : null; }

module.exports = { database, syncSecret, restore, pushDb, flush, pushSession, deleteSession, pushChatStore, getChatStore, deleteChatStore, pushLedger, countLedger, eachLedger, deleteLedger, gridfs, close, status };
