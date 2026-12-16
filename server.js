/**
 * Entry point. Restores data from MongoDB (when MONGODB_URI is set) BEFORE the
 * app loads, so a fresh/ephemeral disk is repopulated first.
 */
require('dotenv').config();
const mongoSync = require('./lib/mongo-sync');
const panelSync = require('./lib/panel-sync');

// A full disk or too many open files must not take the whole platform (and every bot) down.
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e && e.stack || e));
process.on('uncaughtException', (e) => {
  console.error('[uncaughtException]', e && e.stack || e);
  if (!e || !['ENOSPC', 'EMFILE', 'ENFILE', 'EPIPE', 'ECONNRESET'].includes(e.code)) process.exit(1);
});

mongoSync
  .restore()
  .catch((e) => console.error('[mongo] restore error:', e.message))
  .then(() => panelSync.restore())
  .catch((e) => console.error('[panel] restore error:', e.message))
  .then(async () => {
    try {
      const fs = require('fs');
      const DATA_DIR = process.env.DATA_DIR || require('path').join(__dirname, 'data');
      const db = JSON.parse(fs.readFileSync(require('path').join(DATA_DIR, 'db.json'), 'utf8'));
      await require('./lib/chat-archive').restoreAll((db.bots || []).map((b) => b.id));
      // session keys + bot data (groups, warnings, economy...) come back before any bot starts
      await require('./lib/persist').restoreAll((db.bots || []).map((b) => b.id));
    } catch (e) { /* first boot, no db yet */ }
    try {
      const fs = require('fs');
      const DATA_DIR = process.env.DATA_DIR || require('path').join(__dirname, 'data');
      const db = JSON.parse(fs.readFileSync(require('path').join(DATA_DIR, 'db.json'), 'utf8'));
      await panelSync.restoreAll((db.bots || []).map((b) => b.id));
    } catch (e) { /* first boot, or panel backup off */ }
  })
  .then(() => require('./app'));
