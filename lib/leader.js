/**
 * Bot-runner lease ("who is allowed to hold the WhatsApp sockets?").
 *
 * Only ONE process may run a given WhatsApp session. When two do, WhatsApp answers
 * `Stream Errored (conflict)` and both bots reconnect-loop forever:
 *
 *     Connection closed due to: Stream Errored (conflict)
 *     Session conflict detected - waiting 8s before retry
 *
 * That is exactly what happens when two deployments share one MongoDB (for example
 * the Render copy and the X Systems panel copy), or during a zero-downtime redeploy
 * while the old and new instances overlap.
 *
 * This module elects a single "bot runner" with a lease stored in MongoDB:
 *
 *   - the winner runs bots and renews the lease every RENEW_MS
 *   - a standby still serves the whole UI/API, it just starts no bot
 *   - if the leader stops renewing (crash, sleep, redeploy) the lease expires and a
 *     standby takes over within LEASE_MS
 *   - BOT_RUNNER_PRIORITY lets a preferred host (the panel) take the lease from a
 *     lower-priority one (a Render preview), which then stops its bots cleanly
 *
 * Without MONGODB_URI there is nothing to coordinate with, so the instance is always
 * the leader. RUN_BOTS=off forces standby mode (UI-only mirror).
 */
const os = require('os');
const crypto = require('crypto');

// MongoDB is ON whenever MONGODB_URI is set (that is the whole point of setting it: without it every
// redeploy of an ephemeral host starts from an empty disk). Opt OUT with DISABLE_MONGO=1.
// ENABLE_MONGO is still honoured as an explicit "on" but is no longer required.
const DISABLED = ['1','true','on','yes'].includes(String(process.env.DISABLE_MONGO || process.env.DISABLE_MONGODB || '').toLowerCase())
  && !['1','true','on','yes'].includes(String(process.env.ENABLE_MONGO || process.env.MONGODB_ENABLE || '').toLowerCase());
const URI = DISABLED ? '' : (process.env.MONGODB_URI || process.env.MONGO_URL || '');
const DB_NAME = process.env.MONGODB_DB || 'ladybug_cloud';
const LOCK_ID = 'bot-runner';
const RENEW_MS = Math.max(5000, Number(process.env.LEADER_RENEW_MS) || 20000);
const LEASE_MS = Math.max(RENEW_MS * 2, Number(process.env.LEADER_LEASE_MS) || 75000);
const PRIORITY = Number(process.env.BOT_RUNNER_PRIORITY) || 0;
const FORCED_OFF = String(process.env.RUN_BOTS || '').toLowerCase() === 'off';
// The panel's link to Atlas is slow (the TLS handshake alone can take 8s), so the default
// is generous. A short timeout here left the panel on standby forever.
const CONNECT_TIMEOUT_MS = Math.max(3000, Number(process.env.LEADER_MONGO_TIMEOUT_MS) || 20000);
const RETRY_MS = Math.max(1000, Number(process.env.LEADER_RETRY_MS) || 5000);

const ME = `${os.hostname() || 'host'}:${process.pid}:${crypto.randomBytes(3).toString('hex')}`;

const state = {
  enabled: !!URI && !FORCED_OFF,
  leader: false,
  owner: null,
  ownerHost: null,
  priority: PRIORITY,
  me: ME,
  since: null,
  lastCheckAt: null,
  lastError: null,
  reason: FORCED_OFF ? 'RUN_BOTS=off' : (URI ? 'starting' : 'no MongoDB - single instance'),
};

let client = null;
let col = null;
let timer = null;
let retryTimer = null;
let connecting = null;
let firstFailAt = 0;
const FAIL_OPEN_MS = Number(process.env.LEADER_FAIL_OPEN_MS == null ? 120000 : process.env.LEADER_FAIL_OPEN_MS); // 0 disables
let onGain = null;
let onLose = null;

const log = (...a) => console.log('[leader]', ...a);

/**
 * Connect lazily and, crucially, forget a client that failed to connect. The previous
 * version cached it, so one slow handshake meant `connect()` returned false forever and
 * the instance never joined the election again.
 */
async function connect() {
  if (!URI) return false;
  if (col) return true;
  if (connecting) return connecting;
  connecting = (async () => {
    const { MongoClient } = require('mongodb');
    const c = new MongoClient(URI, {
      serverSelectionTimeoutMS: CONNECT_TIMEOUT_MS,
      connectTimeoutMS: CONNECT_TIMEOUT_MS,
      socketTimeoutMS: Math.max(CONNECT_TIMEOUT_MS, 45000),
      maxPoolSize: 2,
    });
    try {
      await c.connect();
      await c.db(DB_NAME).command({ ping: 1 });
      client = c;
      col = c.db(DB_NAME).collection('locks');
      return true;
    } catch (e) {
      try { await c.close(); } catch (x) { /* already dead */ }
      throw e;
    } finally {
      connecting = null;
    }
  })();
  return connecting;
}

/** Try again soon after a failed connection instead of waiting a whole renew period. */
function scheduleRetry() {
  if (retryTimer || FORCED_OFF) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    tick().catch(() => {});
  }, RETRY_MS);
  if (retryTimer.unref) retryTimer.unref();
}

function setLeader(next, why) {
  const was = state.leader;
  state.leader = next;
  state.lastCheckAt = Date.now();
  if (next && !was) {
    state.since = Date.now();
    state.reason = why || 'lease acquired';
    log(`this instance is now the bot runner (${state.reason})`);
    if (onGain) { try { onGain(); } catch (e) { console.error('[leader] onGain:', e.message); } }
  } else if (!next && was) {
    state.since = null;
    state.reason = why || 'lease lost';
    log(`no longer the bot runner (${state.reason}) - stopping bots`);
    if (onLose) { try { onLose(); } catch (e) { console.error('[leader] onLose:', e.message); } }
  } else if (!next) {
    state.reason = why || state.reason;
  }
}

/** Try to take or keep the lease. Never throws. */
async function tick() {
  if (FORCED_OFF) { setLeader(false, 'RUN_BOTS=off'); return state; }
  if (!URI) { setLeader(true, 'no MongoDB - single instance'); return state; }

  try {
    if (!(await connect())) {
      // Only reachable when MONGODB_URI is set but the client could not be built.
      throw new Error('could not create a MongoDB client');
    }
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    firstFailAt = 0;
    const now = new Date();
    const expires = new Date(Date.now() + LEASE_MS);

    // Renew when we already hold it.
    if (state.leader) {
      const r = await col.updateOne({ _id: LOCK_ID, owner: ME }, { $set: { expiresAt: expires, heartbeatAt: now } });
      if (r.matchedCount === 1) { state.lastCheckAt = Date.now(); return state; }
      // Someone with a higher priority took it (or it expired and was taken).
    }

    // Acquire: free, expired, ours, or a lower-priority holder.
    try {
      const res = await col.findOneAndUpdate(
        {
          _id: LOCK_ID,
          $or: [
            { owner: ME },
            { expiresAt: { $lt: now } },
            { priority: { $lt: PRIORITY } },
            // A stale heartbeat means the holder is gone even if its expiresAt looks far
            // in the future (clock skew between hosts).
            { heartbeatAt: { $lt: new Date(Date.now() - LEASE_MS * 2) } },
          ],
        },
        {
          $set: {
            owner: ME,
            priority: PRIORITY,
            host: os.hostname(),
            expiresAt: expires,
            heartbeatAt: now,
            since: state.leader && state.since ? new Date(state.since) : now,
          },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true, returnDocument: 'after' }
      );
      const doc = res && (res.value || res);
      if (doc && doc.owner === ME) {
        state.owner = ME;
        state.ownerHost = os.hostname();
        state.lastError = null;
        setLeader(true, state.leader ? 'lease renewed' : 'lease acquired');
      } else {
        state.owner = doc && doc.owner;
        state.ownerHost = doc && doc.host;
        setLeader(false, `another instance holds the lease (${state.ownerHost || 'unknown'})`);
      }
    } catch (e) {
      if (e && e.code === 11000) {
        // upsert lost the race: someone else holds it
        const doc = await col.findOne({ _id: LOCK_ID }).catch(() => null);
        state.owner = doc && doc.owner;
        state.ownerHost = doc && doc.host;
        setLeader(false, `another instance holds the lease (${state.ownerHost || 'unknown'})`);
      } else {
        throw e;
      }
    }
  } catch (e) {
    state.lastError = e.message;
    state.lastCheckAt = Date.now();
    // A MongoDB hiccup must not stop the bots that are already running here, but it must
    // NEVER be read as "there is no other instance": that is how two runners appear and
    // WhatsApp starts answering "Stream Errored (conflict)" again.
    if (!firstFailAt) firstFailAt = Date.now();
    if (!state.leader) {
      // Fail-open: a lone instance whose Atlas link is down for FAIL_OPEN_MS must not leave every bot stopped forever.
      // It yields automatically (the renew/acquire path above) the moment Mongo is back and another holder has a live lease.
      if (FAIL_OPEN_MS > 0 && Date.now() - firstFailAt >= FAIL_OPEN_MS) setLeader(true, `MongoDB unreachable for ${Math.round((Date.now() - firstFailAt) / 1000)}s - running standalone (${e.message})`);
      else setLeader(false, `cannot reach MongoDB (${e.message}) - staying on standby`);
    }
    scheduleRetry();
  }
  return state;
}

/**
 * Force this instance to become the bot runner now, taking the lease from whoever
 * holds it. Used by the admin "Make this server the bot runner" action when an old
 * deployment (for example a Render copy) is still holding the lease.
 */
async function takeover() {
  if (FORCED_OFF) return status();
  if (!URI) { setLeader(true, 'no MongoDB - single instance'); return status(); }
  if (!(await connect())) throw new Error('could not connect to MongoDB');
  const now = new Date();
  const expires = new Date(Date.now() + LEASE_MS);
  await col.updateOne(
    { _id: LOCK_ID },
    {
      $set: {
        owner: ME,
        priority: PRIORITY,
        host: os.hostname(),
        expiresAt: expires,
        heartbeatAt: now,
        since: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );
  state.owner = ME;
  state.ownerHost = os.hostname();
  state.lastError = null;
  setLeader(true, 'forced takeover by admin');
  return status();
}

/** Release the lease (graceful shutdown) so a standby can take over immediately. */
async function release() {
  if (timer) { clearInterval(timer); timer = null; }
  try {
    if (col && state.leader) await col.updateOne({ _id: LOCK_ID, owner: ME }, { $set: { expiresAt: new Date(0) } });
  } catch (e) { /* best effort */ }
  state.leader = false;
}

/**
 * Start the election.
 * @param {{onGain?:Function, onLose?:Function}} hooks
 */
async function start(hooks = {}) {
  onGain = hooks.onGain || null;
  onLose = hooks.onLose || null;
  if (FORCED_OFF) { setLeader(false, 'RUN_BOTS=off'); return state; }
  await tick();
  if (!timer) {
    timer = setInterval(() => { tick().catch(() => {}); }, RENEW_MS);
    if (timer.unref) timer.unref();
  }
  return state;
}

function isLeader() {
  if (FORCED_OFF) return false;
  return state.leader;
}

function status() {
  return {
    ...state,
    connected: !!col,
    leaseMs: LEASE_MS,
    renewMs: RENEW_MS,
    connectTimeoutMs: CONNECT_TIMEOUT_MS,
    forcedOff: FORCED_OFF,
  };
}

function kick() { tick().catch(() => {}); }

module.exports = { start, tick, kick, release, takeover, isLeader, status, ME };
