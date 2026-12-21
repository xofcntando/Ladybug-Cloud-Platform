/**
 * AutoRead config - read messages immediately when received
 * Owner-only feature. Stored in $BOT_DATA_DIR/autoread.json (fallback: database/autoread.json)
 */

const path = require('path');
const jsonStore = require('./jsonStore');

const DB_PATH = process.env.BOT_DATA_DIR || path.join(__dirname, '../database');
const AUTOREAD_FILE = path.join(DB_PATH, 'autoread.json');

function load() {
  try {
    const data = jsonStore.read(AUTOREAD_FILE, {}, { ttl: 5000 });
    if (typeof data.enabled === 'boolean') return data.enabled;
    return null;
  } catch (e) {
    console.error('[autoread] load error:', e.message);
    return null;
  }
}

function save(enabled) {
  try {
    jsonStore.write(AUTOREAD_FILE, { enabled: !!enabled });
    return true;
  } catch (e) {
    console.error('[autoread] save error:', e.message);
    return false;
  }
}

function isEnabled() {
  const val = load();
  if (val !== null) return val;
  try {
    return require('../config').autoRead || false;
  } catch {
    return false;
  }
}

module.exports = { load, save, isEnabled };
