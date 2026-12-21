/**
 * Simple JSON-based Database for Group Settings
 *
 * Uses the shared jsonStore cache so hot message paths do not parse the same
 * JSON files over and over. Writes are write-through, so an update made by an
 * owner command is visible to the very next message.
 */

const fs = require('fs');
const path = require('path');
const config = require('./config');
const store = require('./utils/jsonStore');

const DB_PATH = process.env.BOT_DATA_DIR || path.join(__dirname, 'database');
const GROUPS_DB = path.join(DB_PATH, 'groups.json');
const USERS_DB = path.join(DB_PATH, 'users.json');
const WARNINGS_DB = path.join(DB_PATH, 'warnings.json');
const MODS_DB = path.join(DB_PATH, 'mods.json');
const SUDO_DB = path.join(DB_PATH, 'sudo.json');

// Initialize database directory and files once at boot.
try {
  if (!fs.existsSync(DB_PATH)) fs.mkdirSync(DB_PATH, { recursive: true });
  const initDB = (filePath, defaultData = {}) => {
    if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 2));
  };
  initDB(GROUPS_DB, {});
  initDB(USERS_DB, {});
  initDB(WARNINGS_DB, {});
  initDB(MODS_DB, { moderators: [] });
  initDB(SUDO_DB, { sudoUsers: [] });
} catch (e) {
  console.error(`Error initialising database: ${e.message}`);
}

// Short per-group cache: a single incoming group message asks for the same
// settings several times (antilink, welcome, autosticker, suppress...).
const groupCache = new Map();
const GROUP_TTL = 2000;

// Read database (cached, with mtime check after the TTL).
const readDB = (filePath, opts = {}) => {
  try {
    return store.read(filePath, {}, { ttl: opts.fresh ? 0 : 1500 });
  } catch (error) {
    console.error(`Error reading database: ${error.message}`);
    return {};
  }
};

// Write database (write-through cache).
const writeDB = (filePath, data) => {
  try {
    store.write(filePath, data);
    return true;
  } catch (error) {
    console.error(`Error writing database: ${error.message}`);
    return false;
  }
};

// Group Settings
const getGroupSettings = (groupId) => {
  const now = Date.now();
  const hit = groupCache.get(groupId);
  if (hit && now - hit.at < GROUP_TTL) return { ...hit.data };

  const groups = readDB(GROUPS_DB);
  if (!groups[groupId]) {
    groups[groupId] = { ...config.defaultGroupSettings };
    writeDB(GROUPS_DB, groups);
  }
  groupCache.set(groupId, { data: groups[groupId], at: now });
  if (groupCache.size > 2000) {
    for (const [k, v] of groupCache) {
      if (now - v.at > GROUP_TTL * 5) groupCache.delete(k);
      if (groupCache.size <= 1000) break;
    }
  }
  return { ...groups[groupId] };
};

const updateGroupSettings = (groupId, settings) => {
  const groups = readDB(GROUPS_DB, { fresh: true });
  groups[groupId] = { ...groups[groupId], ...settings };
  const ok = writeDB(GROUPS_DB, groups);
  if (ok) groupCache.set(groupId, { data: groups[groupId], at: Date.now() });
  else groupCache.delete(groupId);
  return ok;
};

// User Data
const getUser = (userId) => {
  const users = readDB(USERS_DB);
  if (!users[userId]) {
    users[userId] = {
      registered: Date.now(),
      premium: false,
      banned: false
    };
    writeDB(USERS_DB, users);
  }
  return users[userId];
};

const updateUser = (userId, data) => {
  const users = readDB(USERS_DB, { fresh: true });
  users[userId] = { ...users[userId], ...data };
  return writeDB(USERS_DB, users);
};

// Warnings System
const getWarnings = (groupId, userId) => {
  const warnings = readDB(WARNINGS_DB);
  const key = `${groupId}_${userId}`;
  return warnings[key] || { count: 0, warnings: [] };
};

const addWarning = (groupId, userId, reason) => {
  const warnings = readDB(WARNINGS_DB, { fresh: true });
  const key = `${groupId}_${userId}`;

  if (!warnings[key]) {
    warnings[key] = { count: 0, warnings: [] };
  }

  warnings[key].count++;
  warnings[key].warnings.push({ reason, date: Date.now() });

  writeDB(WARNINGS_DB, warnings);
  return warnings[key];
};

const removeWarning = (groupId, userId) => {
  const warnings = readDB(WARNINGS_DB, { fresh: true });
  const key = `${groupId}_${userId}`;

  if (warnings[key] && warnings[key].count > 0) {
    warnings[key].count--;
    warnings[key].warnings.pop();
    writeDB(WARNINGS_DB, warnings);
    return true;
  }
  return false;
};

const clearWarnings = (groupId, userId) => {
  const warnings = readDB(WARNINGS_DB, { fresh: true });
  const key = `${groupId}_${userId}`;
  delete warnings[key];
  return writeDB(WARNINGS_DB, warnings);
};

// Moderators System
const getModerators = () => {
  const mods = readDB(MODS_DB);
  return mods.moderators || [];
};

const addModerator = (userId) => {
  const mods = readDB(MODS_DB, { fresh: true });
  if (!mods.moderators) mods.moderators = [];
  if (!mods.moderators.includes(userId)) {
    mods.moderators.push(userId);
    return writeDB(MODS_DB, mods);
  }
  return false;
};

const removeModerator = (userId) => {
  const mods = readDB(MODS_DB, { fresh: true });
  if (mods.moderators) {
    mods.moderators = mods.moderators.filter(id => id !== userId);
    return writeDB(MODS_DB, mods);
  }
  return false;
};

const isModerator = (userId) => {
  const mods = getModerators();
  return mods.includes(userId);
};

// Sudo Users System - stores full JIDs (e.g. 602455062940@s.whatsapp.net or xyz@lid)
const toStoredJid = (input) => {
  const s = String(input).trim();
  if (!s) return null;
  if (s.includes('@')) return s; // Already a JID
  const digits = s.replace(/\D/g, '');
  return digits.length >= 10 ? `${digits}@s.whatsapp.net` : null;
};

const getSudoUsers = () => {
  const sudo = readDB(SUDO_DB);
  const raw = sudo.sudoUsers || [];
  return raw.map((entry) => (entry.includes('@') ? entry : `${entry}@s.whatsapp.net`));
};

const addSudoUser = (userIdOrJid) => {
  const sudo = readDB(SUDO_DB, { fresh: true });
  if (!sudo.sudoUsers) sudo.sudoUsers = [];
  const jid = toStoredJid(userIdOrJid);
  if (!jid) return false;
  if (!sudo.sudoUsers.includes(jid)) {
    sudo.sudoUsers.push(jid);
    return writeDB(SUDO_DB, sudo);
  }
  return false;
};

const removeSudoUser = (userIdOrJid) => {
  const sudo = readDB(SUDO_DB, { fresh: true });
  if (!sudo.sudoUsers) return false;
  const jid = toStoredJid(userIdOrJid);
  if (!jid) return false;
  const before = sudo.sudoUsers.length;
  const jidUser = jid.split('@')[0];
  sudo.sudoUsers = sudo.sudoUsers.filter((entry) => {
    const entryJid = entry.includes('@') ? entry : `${entry}@s.whatsapp.net`;
    const entryUser = entryJid.split('@')[0];
    return entryJid !== jid && entryUser !== jidUser;
  });
  return writeDB(SUDO_DB, sudo) && sudo.sudoUsers.length < before;
};

const isSudoUser = (sender) => {
  const sudo = getSudoUsers();
  if (!sender) return false;
  const senderStr = String(sender).trim();
  const senderUser = senderStr.includes('@')
    ? senderStr.split('@')[0].split(':')[0]
    : (senderStr.replace(/\D/g, '') || senderStr);
  if (!senderUser) return false;
  return sudo.some((jid) => {
    const storedUser = jid.split('@')[0]?.split(':')[0] || '';
    if (!storedUser) return false;
    return (
      storedUser === senderUser ||
      (senderUser.length >= 10 && (storedUser.startsWith(senderUser) || senderUser.startsWith(storedUser)))
    );
  });
};

module.exports = {
  getGroupSettings,
  updateGroupSettings,
  getUser,
  updateUser,
  getWarnings,
  addWarning,
  removeWarning,
  clearWarnings,
  getModerators,
  addModerator,
  removeModerator,
  isModerator,
  getSudoUsers,
  addSudoUser,
  removeSudoUser,
  isSudoUser,
  clearCache: () => {
    groupCache.clear();
    store.invalidate();
  }
};
