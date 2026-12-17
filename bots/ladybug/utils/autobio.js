/**
 * AutoBio — keep the bot's WhatsApp "about" line fresh.
 * Made under Ntandomods
 *
 * The bot's profile status (the little line under its name) used to be set once
 * on connect from `config.autoBio`. This turns it into a rotation: a pool of
 * lines, a chosen interval, and a tick that swaps in the next one.
 *
 * State lives in database/autobio.json so a restart does not lose the pool:
 *   { enabled, pool: [], intervalMinutes, lastIndex, lastAt }
 *
 * The scheduler is deliberately lazy and idempotent: `start(sock)` can be called
 * on every reconnect, and it only ever keeps one timer alive.
 */

const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '..', 'database');
const FILE = path.join(DB_DIR, 'autobio.json');

const MIN_INTERVAL = 5; // minutes — WhatsApp rate-limits profile edits
const MAX_INTERVAL = 24 * 60;
const MAX_BIO = 139; // WhatsApp's own limit for the about line
const MAX_POOL = 30;

/** Lines the bot ships with, so `.autobio on` works with no setup. */
const DEFAULT_POOL = [
  '🐞 Ladybug Mini — online 24/7',
  '🐞 Powered by Ntandomods',
  '🐞 Type .menu to see what I can do',
  '🐞 Small bug, big energy',
  '🐞 Always watching the group',
  '🐞 Downloading, chatting, plotting',
  '🐞 Spots on, brain on',
  '🐞 Your friendly neighbourhood ladybug',
  'Ntandomods built Ladybug Mini - one bug, endless features.',
  'Ntandomods: code by day, bugs by night, online 24/7.',
  'Ntandomods - turning ideas into commands since day one.',
  'Built by Ntandomods. Powered by coffee and stubbornness.',
  'Ntandomods: if it can be automated, it will be.',
  'One dev. One ladybug. Infinite possibilities - Ntandomods.',
  'Ntandomods never sleeps, the ladybug just keeps working.',
];

const DEFAULTS = {
  enabled: false,
  pool: [...DEFAULT_POOL],
  intervalMinutes: 60,
  lastIndex: -1,
  lastAt: 0,
};

function load() {
  try {
    if (!fs.existsSync(FILE)) return { ...DEFAULTS, pool: [...DEFAULT_POOL] };
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf-8') || '{}');
    const cfg = { ...DEFAULTS, ...raw };
    if (!Array.isArray(cfg.pool) || !cfg.pool.length) cfg.pool = [...DEFAULT_POOL];
    cfg.pool = cfg.pool.map((s) => String(s).slice(0, MAX_BIO)).filter(Boolean).slice(0, MAX_POOL);
    cfg.intervalMinutes = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Number(cfg.intervalMinutes) || 60));
    cfg.lastIndex = Number.isFinite(cfg.lastIndex) ? cfg.lastIndex : -1;
    cfg.lastAt = Number(cfg.lastAt) || 0;
    cfg.enabled = Boolean(cfg.enabled);
    return cfg;
  } catch (e) {
    console.error('[autobio] load failed:', e.message);
    return { ...DEFAULTS, pool: [...DEFAULT_POOL] };
  }
}

function save(cfg) {
  try {
    fs.mkdirSync(DB_DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('[autobio] save failed:', e.message);
    return false;
  }
}

/** Next line in the pool, wrapping around. Persists the pointer. */
function next(cfg) {
  const pool = cfg.pool?.length ? cfg.pool : DEFAULT_POOL;
  const index = ((Number(cfg.lastIndex) || 0) + 1) % pool.length;
  cfg.lastIndex = index;
  cfg.lastAt = Date.now();
  return pool[index];
}

/** Push a line to the bot's WhatsApp profile. Returns true on success. */
async function apply(sock, text) {
  if (!sock?.updateProfileStatus) return false;
  const line = String(text || '').slice(0, MAX_BIO).trim();
  if (!line) return false;
  try {
    await sock.updateProfileStatus(line);
    return true;
  } catch (e) {
    console.error('[autobio] updateProfileStatus failed:', e.message);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* scheduler                                                           */
/* ------------------------------------------------------------------ */

let timer = null;
let currentSock = null;

function due(cfg, now = Date.now()) {
  if (!cfg.enabled) return false;
  const waitMs = cfg.intervalMinutes * 60 * 1000;
  return now - (cfg.lastAt || 0) >= waitMs;
}

/** Rotate once if the interval has elapsed. Safe to call often. */
async function tick(sock = currentSock) {
  const cfg = load();
  if (!due(cfg)) return false;
  const line = next(cfg);
  const ok = await apply(sock, line);
  if (ok) {
    save(cfg);
    console.log(`[autobio] bio → ${line}`);
  }
  return ok;
}

/**
 * Start (or restart) the rotation timer. Idempotent: repeated calls on
 * reconnect reuse the same interval and just swap the socket.
 */
function start(sock) {
  currentSock = sock;
  if (timer) clearInterval(timer);

  // Check every minute; `due()` decides whether anything actually happens.
  timer = setInterval(() => {
    tick().catch((e) => console.error('[autobio] tick failed:', e.message));
  }, 60 * 1000);
  if (timer.unref) timer.unref();

  // First rotation should not wait a full interval after a fresh enable.
  const cfg = load();
  if (cfg.enabled && !cfg.lastAt) {
    tick(sock).catch(() => {});
  }
  return timer;
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

function status(cfg = load()) {
  const pool = cfg.pool || [];
  const waitMs = cfg.intervalMinutes * 60 * 1000;
  const remaining = Math.max(0, waitMs - (Date.now() - (cfg.lastAt || 0)));
  return {
    enabled: cfg.enabled,
    pool,
    count: pool.length,
    intervalMinutes: cfg.intervalMinutes,
    current: cfg.lastIndex >= 0 ? pool[cfg.lastIndex] : '',
    remainingMs: cfg.enabled ? remaining : 0,
  };
}

module.exports = {
  load,
  save,
  next,
  apply,
  tick,
  start,
  stop,
  status,
  due,
  DEFAULT_POOL,
  MIN_INTERVAL,
  MAX_INTERVAL,
  MAX_BIO,
  MAX_POOL,
};
