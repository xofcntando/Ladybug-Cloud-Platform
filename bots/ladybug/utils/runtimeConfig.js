/**
 * Ladybug Cloud - per-bot runtime configuration (bot side)
 *
 * The stock bot stores group data in `bots/ladybug/database/` and lets owner
 * commands rewrite `config.js`. On a multi-tenant host every bot shares that
 * one folder and one file, so changing the prefix or switching to private mode
 * on one bot silently changed every other bot.
 *
 * This module keeps overrides in `$BOT_DATA_DIR/config.json` (the platform sets
 * BOT_DATA_DIR to a folder unique to each bot) and exposes load()/set().
 * Reads are cached with a short TTL and write-through, so handler's periodic
 * config refresh does not hit the disk on every message.
 *
 * This file is copied into bots/ladybug/utils/ by the platform installer.
 * Edit lib/bot-shims/runtimeConfig.js in the platform repo instead.
 */
const path = require('path');
const jsonStore = require('./jsonStore');

function dataDir() {
  return process.env.BOT_DATA_DIR || path.join(__dirname, '..', 'database');
}

function file() {
  return path.join(dataDir(), 'config.json');
}

function load() {
  try {
    const obj = jsonStore.read(file(), {}, { ttl: 2000 });
    return obj && typeof obj === 'object' ? obj : {};
  } catch (_) {
    return {};
  }
}

function set(key, value) {
  try {
    const current = load();
    current[key] = value;
    jsonStore.write(file(), current);
    return true;
  } catch (e) {
    console.error('[runtime-config] could not save', key, e.message);
    return false;
  }
}

function get(key, fallback) {
  const all = load();
  return Object.prototype.hasOwnProperty.call(all, key) ? all[key] : fallback;
}

module.exports = { dataDir, file, load, set, get, clearCache: () => jsonStore.invalidate(file()) };
