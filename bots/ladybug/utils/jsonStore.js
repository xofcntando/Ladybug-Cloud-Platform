/**
 * Lightweight JSON file store with short-lived in-memory caching.
 * Made under Ntandomods
 *
 * Hot command paths (group settings, economy, AFK, PM blocker, runtime config)
 * used to read and parse a JSON file synchronously on every incoming message.
 * This helper keeps a parsed copy in memory, serves it for a short TTL, checks
 * the file mtime afterwards so external edits still land, and write-throughs
 * every save so the process always sees its own changes immediately.
 *
 * Data is cloned on read/write, so callers can mutate the returned object
 * without corrupting the cache.
 */

const fs = require('fs');
const path = require('path');

const cache = new Map();
const DEFAULT_TTL = 1500;

function clone(value) {
  if (value === undefined) return undefined;
  try {
    return typeof structuredClone === 'function'
      ? structuredClone(value)
      : JSON.parse(JSON.stringify(value));
  } catch (_) {
    return JSON.parse(JSON.stringify(value));
  }
}

function statOf(file) {
  try {
    const st = fs.statSync(file);
    return { exists: true, mtimeMs: st.mtimeMs, size: st.size };
  } catch (_) {
    return { exists: false, mtimeMs: 0, size: 0 };
  }
}

/**
 * Read a JSON file, returning a deep clone of `fallback` when missing/broken.
 * @param {string} file
 * @param {*} [fallback]
 * @param {{ttl?: number}} [opts]
 */
function read(file, fallback = {}, opts = {}) {
  const ttl = opts.ttl === undefined ? DEFAULT_TTL : Math.max(0, Number(opts.ttl) || 0);
  const now = Date.now();
  const entry = cache.get(file);
  if (entry && ttl > 0 && now - entry.checkedAt < ttl) return clone(entry.data);

  const st = statOf(file);
  if (entry && entry.exists === st.exists && entry.mtimeMs === st.mtimeMs && entry.size === st.size) {
    entry.checkedAt = now;
    return clone(entry.data);
  }

  if (!st.exists) {
    const data = clone(fallback);
    cache.set(file, { data, ...st, checkedAt: now });
    return clone(data);
  }

  try {
    const raw = fs.readFileSync(file, 'utf8');
    const data = raw.trim() ? JSON.parse(raw) : clone(fallback);
    cache.set(file, { data, ...st, checkedAt: now });
    return clone(data);
  } catch (e) {
    const data = clone(fallback);
    cache.set(file, { data, exists: false, mtimeMs: 0, size: 0, checkedAt: now });
    return clone(data);
  }
}

/**
 * Write a JSON file and update the cache in one step.
 * @param {string} file
 * @param {*} data
 * @param {{pretty?: boolean}} [opts]
 */
function write(file, data, opts = {}) {
  const json = JSON.stringify(data, null, opts.pretty === false ? 0 : 2);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, json);
  const st = statOf(file);
  cache.set(file, { data: clone(data), ...st, checkedAt: Date.now() });
  return true;
}

/** Read, mutate, and write back atomically from this process' point of view. */
function update(file, fallback, mutator, opts = {}) {
  const data = read(file, fallback, { ...opts, ttl: 0 });
  const result = mutator(data);
  write(file, data, opts);
  return result;
}

function invalidate(file) {
  if (file) cache.delete(file);
  else cache.clear();
}

module.exports = { read, write, update, invalidate, clone };
