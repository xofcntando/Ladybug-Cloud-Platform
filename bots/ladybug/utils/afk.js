/**
 * AFK (Away From Keyboard) — owner offline mode
 * Stored in $BOT_DATA_DIR/afk.json (fallback: database/afk.json).
 * Cached in memory so the per-message AFK check does not touch the disk.
 */

const path = require('path');
const jsonStore = require('./jsonStore');

const DB_PATH = process.env.BOT_DATA_DIR || path.join(__dirname, '../database');
const AFK_FILE = path.join(DB_PATH, 'afk.json');

const notifiedUsers = new Set();

const DEFAULT_MESSAGE =
  '🔴 *AFK Mode ON*\n\nMy owner is currently offline. Please try again later.';

function loadState() {
  try {
    const data = jsonStore.read(AFK_FILE, {}, { ttl: 5000 });
    return {
      enabled: data.enabled === true,
      message: typeof data.message === 'string' && data.message.trim() ? data.message : DEFAULT_MESSAGE,
      enabledAt: data.enabledAt || null,
    };
  } catch (e) {
    console.error('[afk] load error:', e.message);
    return { enabled: false, message: DEFAULT_MESSAGE };
  }
}

function saveState(state) {
  try {
    jsonStore.write(AFK_FILE, state);
    return true;
  } catch (e) {
    console.error('[afk] save error:', e.message);
    return false;
  }
}

function notifyKey(chatId, senderId) {
  return `${chatId}|${senderId}`;
}

function isEnabled() {
  return loadState().enabled === true;
}

function getMessage() {
  return loadState().message || DEFAULT_MESSAGE;
}

function setEnabled(enabled, customMessage) {
  notifiedUsers.clear();
  const state = loadState();
  state.enabled = enabled;
  if (enabled && customMessage) {
    state.message = customMessage;
  } else if (!enabled) {
    state.message = DEFAULT_MESSAGE;
  }
  state.enabledAt = enabled ? Date.now() : null;
  return saveState(state);
}

function shouldNotify(chatId, senderId) {
  return !notifiedUsers.has(notifyKey(chatId, senderId));
}

function markNotified(chatId, senderId) {
  notifiedUsers.add(notifyKey(chatId, senderId));
  if (notifiedUsers.size > 5000) {
    const first = notifiedUsers.values().next().value;
    notifiedUsers.delete(first);
  }
}

module.exports = {
  isEnabled,
  getMessage,
  setEnabled,
  shouldNotify,
  markNotified,
  DEFAULT_MESSAGE,
};
