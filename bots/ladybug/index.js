/**
 * WhatsApp MD Bot - Main Entry Point
 */
process.env.PUPPETEER_SKIP_DOWNLOAD = 'true';
process.env.PUPPETEER_SKIP_CHROMIUM_DOWNLOAD = 'true';
process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR || '/tmp/puppeteer_cache_disabled';

const { initializeTempSystem } = require('./utils/tempManager');
const { startCleanup } = require('./utils/cleanup');
initializeTempSystem();
startCleanup();
const originalConsoleLog = console.log;
const originalConsoleError = console.error;
const originalConsoleWarn = console.warn;

const forbiddenPatternsConsole = [
  'closing session',
  'closing open session',
  'sessionentry',
  'prekey bundle',
  'pendingprekey',
  '_chains',
  'registrationid',
  'currentratchet',
  'chainkey',
  'ratchet',
  'signal protocol',
  'ephemeralkeypair',
  'indexinfo',
  'basekey'
];

console.log = (...args) => {
  const message = args.map(a => typeof a === 'string' ? a : typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ').toLowerCase();
  if (!forbiddenPatternsConsole.some(pattern => message.includes(pattern))) {
    originalConsoleLog.apply(console, args);
  }
};

console.error = (...args) => {
  const message = args.map(a => typeof a === 'string' ? a : typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ').toLowerCase();
  if (!forbiddenPatternsConsole.some(pattern => message.includes(pattern))) {
    originalConsoleError.apply(console, args);
  }
};

console.warn = (...args) => {
  const message = args.map(a => typeof a === 'string' ? a : typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ').toLowerCase();
  if (!forbiddenPatternsConsole.some(pattern => message.includes(pattern))) {
    originalConsoleWarn.apply(console, args);
  }
};

// Now safe to load libraries
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  Browsers,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');
const config = require('./config');
const handler = require('./handler');
const antidelete = require('./utils/antidelete');
const savestatus = require('./utils/savestatus');
const { rememberFromMessage, rememberContact } = require('./utils/nameCache');
const groupStatusTracker = require('./utils/groupStatusTracker');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');

// Remove Puppeteer cache (if some dependency downloaded Chromium into ~/.cache/puppeteer)
function cleanupPuppeteerCache() {
  try {
    const home = os.homedir();
    const cacheDir = path.join(home, '.cache', 'puppeteer');

    if (fs.existsSync(cacheDir)) {
      console.log('🧹 Removing Puppeteer cache at:', cacheDir);
      fs.rmSync(cacheDir, { recursive: true, force: true });
      console.log('✅ Puppeteer cache removed');
    }
  } catch (err) {
    console.error('⚠️ Failed to cleanup Puppeteer cache:', err.message || err);
  }
}
// Optimized in-memory store with hard limits (Map-based for better memory management)
const store = {
  messages: new Map(), // Use Map instead of plain object
  byId: new Map(),
  maxPerChat: 20, // Limit to 20 messages per chat
  maxById: 300,

  bind: (ev) => {
    ev.on('messages.upsert', ({ messages }) => {
      for (const msg of messages) {
        if (!msg.key?.id) continue;
        rememberFromMessage(msg);
        groupStatusTracker.recordFromMessage(msg);

        const jid = msg.key.remoteJid;
        if (!store.messages.has(jid)) {
          store.messages.set(jid, new Map());
        }

        const chatMsgs = store.messages.get(jid);
        chatMsgs.set(msg.key.id, msg);
        store.byId.set(msg.key.id, msg);

        // Aggressive cleanup per chat - keep only recent messages
        if (chatMsgs.size > store.maxPerChat) {
          // Remove oldest message (first entry in Map)
          const oldestKey = chatMsgs.keys().next().value;
          chatMsgs.delete(oldestKey);
        }
        if (store.byId.size > store.maxById) {
          const oldestId = store.byId.keys().next().value;
          store.byId.delete(oldestId);
        }
      }
    });
    ev.on('contacts.upsert', (contacts) => {
      for (const contact of contacts || []) rememberContact(contact);
    });
    ev.on('contacts.update', (contacts) => {
      for (const contact of contacts || []) rememberContact(contact);
    });
    ev.on('messaging-history.set', ({ contacts, messages }) => {
      for (const contact of contacts || []) rememberContact(contact);
      for (const msg of messages || []) {
        rememberFromMessage(msg);
        groupStatusTracker.recordFromMessage(msg);
      }
    });
  },

  loadMessage: async (jid, id) => {
    return store.messages.get(jid)?.get(id) || store.byId.get(id) || null;
  }
};

// Optimized message deduplication (Set-based, no timestamps needed)
const processedMessages = new Set();

// Aggressive cleanup - clear every 5 minutes
setInterval(() => {
  processedMessages.clear();
}, 5 * 60 * 1000); // Every 5 minutes

// Custom Pino logger with suppression for Baileys noise
const createSuppressedLogger = (level = 'silent') => {
  const forbiddenPatterns = [
    'closing session',
    'closing open session',
    'sessionentry',
    'prekey bundle',
    'pendingprekey',
    '_chains',
    'registrationid',
    'currentratchet',
    'chainkey',
    'ratchet',
    'signal protocol',
    'ephemeralkeypair',
    'indexinfo',
    'basekey',
    'sessionentry',
    'ratchetkey'
  ];

  let logger;
  try {
    logger = pino({
      level,
      // Fallback transport without pino-pretty (in case not installed)
      transport: process.env.NODE_ENV === 'production' ? undefined : {
        target: 'pino-pretty',
        options: {
          colorize: true,
          ignore: 'pid,hostname'
        }
      },
      customLevels: {
        trace: 0,
        debug: 1,
        info: 2,
        warn: 3,
        error: 4,
        fatal: 5
      },
      // Redact sensitive fields
      redact: ['registrationId', 'ephemeralKeyPair', 'rootKey', 'chainKey', 'baseKey']
    });
  } catch (err) {
    // Fallback to basic pino without transport
    logger = pino({ level });
  }

  // Wrap log methods to filter
  const originalInfo = logger.info.bind(logger);
  logger.info = (...args) => {
    const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ').toLowerCase();
    if (!forbiddenPatterns.some(pattern => msg.includes(pattern))) {
      originalInfo(...args);
    }
  };
  logger.debug = () => { }; // Fully disable debug
  logger.trace = () => { }; // Fully disable trace
  return logger;
};

// ---------------------------------------------------------------- reconnect manager
// Only ever one live socket. Creating a second socket with the same creds
// makes WhatsApp answer with "Stream Errored (conflict)" and the bot then
// loops forever, so every reconnect must dispose the previous socket first.
let currentSock = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let isStarting = false;

function disposeSocket() {
  const old = currentSock;
  currentSock = null;
  if (!old) return;
  try {
    old.ev.removeAllListeners('connection.update');
    old.ev.removeAllListeners('creds.update');
    old.ev.removeAllListeners('messages.upsert');
  } catch (_) {}
  try {
    old.ws?.close();
  } catch (_) {}
  try {
    old.end(undefined).catch(() => {});
  } catch (_) {}
}

function scheduleReconnect(delayMs) {
  if (reconnectTimer) return; // single-flight: never stack reconnects
  const delay = Math.max(1000, delayMs || 0);
  console.log(`🔁 Reconnecting in ${Math.round(delay / 1000)}s...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    disposeSocket();
    startBot().catch((e) => {
      console.error('Reconnect failed:', e && e.message ? e.message : e);
      scheduleReconnect(5000);
    });
  }, delay);
}

// Main connection function
async function startBot() {
  if (isStarting) return;
  isStarting = true;
  disposeSocket();
  try {
    await startBotInner();
  } finally {
    isStarting = false;
  }
}

async function startBotInner() {
  const sessionFolder = `./${config.sessionName}`;
  const sessionFile = path.join(sessionFolder, 'creds.json');

  require('./utils/sessionSeed').seed({ sessionID: config.sessionID, sessionFolder });

  const { state, saveCreds } = await useMultiFileAuthState(sessionFolder);
  const { version } = await fetchLatestBaileysVersion();

  // Use suppressed logger for socket
  const suppressedLogger = createSuppressedLogger('silent');

  const sock = makeWASocket({
    version, // explicit WA Web version negotiated with the server
    logger: suppressedLogger,
    printQRInTerminal: false,
    // Use a common desktop browser signature
    browser: ['Chrome', 'Windows', '10.0'],
    auth: state,
    // Memory optimization: prevent loading old messages into RAM
    syncFullHistory: false,
    downloadHistory: false,
    markOnlineOnConnect: false,
    getMessage: async () => undefined, // Don't load messages from store
    cachedGroupMetadata: async (jid) => handler.peekGroupMetadata(jid),
    useCachedGroupMetadata: true,
    // v7 connection tuning + never fetch broadcast/status/newsletter traffic
    shouldIgnoreJid: (jid) => {
      if (!jid || typeof jid !== 'string') return true;
      return jid.includes('@broadcast') || jid.includes('status.broadcast') || jid.includes('@newsletter');
    },
    defaultQueryTimeoutMs: 60000,
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 30000,
    retryRequestDelayMs: 2000,
  });

  sock.rawGroupMetadata = sock.groupMetadata.bind(sock);
  try { require('./utils/humanize').markSocket(sock); } catch (e) { console.error('[micro]', e.message); } // Ladybug Micro
      try { require('./utils/autopilot').install(sock); } catch (e) { console.error('[micro-autopilot]', e.message); } // Ladybug Micro autopilot
  try { require('./utils/premiummark').markSocket(sock); } catch (e) { console.error('[micro-mark]', e.message); } // Ladybug Micro premium mark
  // Outbound safety layer: strips internal flags, blocks system JIDs, paces sends, dedupes spam.
  try { require('./utils/safeSend').install(sock); } catch (e) { console.error('[safe-send]', e.message); }

  // Track the live socket so reconnects can dispose it first.
  currentSock = sock;

  // Bind store to socket
  store.bind(sock.ev);
  sock.store = store;
  try { require('./utils/webBridge').attach(sock, store); } catch (e) { console.error('[web-bridge]', e.message); }

  // Watchdog for inactive socket (Baileys bug fix)
  let lastActivity = Date.now();
  const INACTIVITY_TIMEOUT = 30 * 60 * 1000; // 30 minutes

  // Update on every message
  sock.ev.on('messages.upsert', () => {
    lastActivity = Date.now();
  });

  // Check every 5 min
  const watchdogInterval = setInterval(async () => {
    if (Date.now() - lastActivity > INACTIVITY_TIMEOUT && sock.ws.readyState === 1) { // WebSocket open but inactive
      console.log('⚠️ No activity detected. Forcing reconnect...');
      clearInterval(watchdogInterval);
      scheduleReconnect(5000);
    }
  }, 5 * 60 * 1000); // Every 5 min check

  // Clear on close/open
  sock.ev.on('connection.update', (update) => {
    const { connection } = update;
    if (connection === 'open') {
      lastActivity = Date.now(); // Reset on open
      sock.groupAlertsReadyAt = Date.now() + 15000;
    } else if (connection === 'close') {
      clearInterval(watchdogInterval);
    }
  });

  // Connection update handler
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('\n\n📱 Scan this QR code with WhatsApp:\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const errorMessage = lastDisconnect?.error?.message || 'Unknown error';
      const loggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
      console.log(`[connection] closed code=${statusCode || 'none'} reason=${errorMessage}`);

      if (loggedOut) {
        console.log('❌ Logged out (401) — not reconnecting. Generate a fresh session (SESSION_ID) and redeploy.');
        return;
      }

      // A corrupt/invalid session can never recover by reconnecting — stop
      // instead of burning CPU and spamming WhatsApp.
      const fatal = /invalid private key|bad mac|invalid session|decryption failed|unsupported state/i.test(
        String(errorMessage)
      );
      if (fatal) {
        console.log('❌ Session is invalid or corrupt — not reconnecting.');
        console.log('   Generate a fresh session and update this bot.');
        process.exit(1);
      }

      reconnectAttempts += 1;
      let delay;
      if (statusCode === 515 || statusCode === DisconnectReason.restartRequired) {
        // 515 = restart required after pairing / protocol change: restart immediately.
        console.log('⚠️ Connection closed (515 restart required) — restarting socket now.');
        delay = 1000;
      } else if (statusCode === 409 || /conflict/i.test(String(errorMessage))) {
        // 409 / conflict = another connection holds these creds. Back off hard.
        delay = Math.min(60000, 8000 * reconnectAttempts);
        console.log(`⚠️ Session conflict (409) — waiting ${Math.round(delay / 1000)}s before retry`);
      } else if (statusCode === 428 || statusCode === 440) {
        delay = Math.min(30000, 5000 * reconnectAttempts);
        console.log(`⚠️ Connection closed (${statusCode}${statusCode === 428 ? ' precondition/rate' : ' conflict/restart'}) — retrying in ${Math.round(delay / 1000)}s`);
      } else {
        delay = Math.min(30000, 3000 * reconnectAttempts);
        console.log(`⚠️ Connection closed (${statusCode || 'network'}) — reconnecting in ${Math.round(delay / 1000)}s`);
      }
      scheduleReconnect(delay);
    } else if (connection === 'open') {
      reconnectAttempts = 0;
      console.log('\n✅ Bot connected successfully!');
      console.log(`📱 Bot Number: ${sock.user.id.split(':')[0]}`);
      try { require('./utils/contactBook').saveSelf(sock); } catch (e) { console.warn('[contacts] could not save bot number:', e.message); }
      console.log(`🤖 Bot Name: ${config.botName}`);
      console.log(`⚡ Prefix: ${config.prefix}`);
      const ownerNames = Array.isArray(config.ownerName) ? config.ownerName.join(',') : config.ownerName;
      console.log(`👑 Owner: ${ownerNames}\n`);
      console.log('Bot is ready to receive messages!\n');
      sock.groupAlertsReadyAt = Date.now() + 15000;

      // Set bot status
      if (config.autoBio) {
        await sock.updateProfileStatus(`${config.botName} | Active 24/7`);
      }

      // Initialize anti-call feature
      handler.initializeAntiCall(sock);

      // Weekly song drop: one song a week to every chat that ran `.weekly on`.
      // Idempotent, and the timer only acts while this socket is open.
      try { require('./utils/weeklySongs').start(sock); } catch (e) { console.error('[weekly]', e.message); }

      // AutoBio: rotate the bot's about line on a timer. Idempotent across reconnects.
      try { require('./utils/autobio').start(sock); } catch (e) { console.error('[autobio]', e.message); }

      // Cleanup old chats (keep only active ones, e.g., last touched <1 day)
      const now = Date.now();
      for (const [jid, chatMsgs] of store.messages.entries()) {
        const timestamps = Array.from(chatMsgs.values()).map(m => require('./utils/messageParse').timestampMs(m.messageTimestamp));
        if (timestamps.length > 0 && now - Math.max(...timestamps) > 24 * 60 * 60 * 1000) { // 1 day old chat
          store.messages.delete(jid);
        }
      }
      console.log(`🧹 Store cleaned. Active chats: ${store.messages.size}`);
    }
  });

  // Credentials update handler
  sock.ev.on('creds.update', saveCreds);

  // System JID filter - checks if JID is from broadcast/status/newsletter
  const isSystemJid = (jid) => {
    if (!jid) return true;
    return jid.includes('@broadcast') ||
      jid.includes('status.broadcast') ||
      jid.includes('@newsletter') ||
      jid.includes('@newsletter.');
  };

  // Messages handler - Process only new messages
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    // Process messages in the array
    for (const msg of messages) {
      // Skip if message is invalid or missing key
      if (!msg.message || !msg.key?.id) continue;

      const from = msg.key.remoteJid;
      if (!from) {
        continue;
      }

      // Status can arrive as "append". Save it before the notify-only filter.
      if (from === 'status@broadcast' || from.includes('status@broadcast')) {
        if (!processedMessages.has(msg.key.id)) {
          processedMessages.add(msg.key.id);
          savestatus.autoSave(sock, msg).catch(err => {
            console.error('[savestatus]', err.message);
          });
        }
        continue;
      }

      // Diagnostics: one short line per incoming message so "bot does not answer" can be traced from the logs.
      try {
        const peek = msg.message?.ephemeralMessage?.message || msg.message;
        const peekText = peek?.conversation || peek?.extendedTextMessage?.text || peek?.imageMessage?.caption || peek?.videoMessage?.caption || '';
        if (type === 'notify' || msg.key.fromMe) {
          console.log(`[msg] type=${type} fromMe=${!!msg.key.fromMe} chat=${String(from).split('@')[0]}${String(from).includes('@lid') ? '(lid)' : ''} text="${String(peekText).slice(0, 30)}"`);
        }
      } catch (_) {}

      // Only process "notify" type (new messages), skip "append" (old messages from history).
      // Exception: WhatsApp often delivers messages YOU type on your phone (including the
      // "Message yourself" chat) to a linked device as "append". Accept those when they are
      // fresh (< 60s) and sent by this account, otherwise chatting with your own number never works.
      if (type !== 'notify') {
        const ts = require('./utils/messageParse').timestampMs(msg.messageTimestamp);
        const fresh = ts > 0 && Date.now() - ts < 60 * 1000;
        if (!(msg.key.fromMe && fresh)) continue;
      }

      // System message filter - ignore broadcast/newsletter messages
      if (isSystemJid(from)) {
        continue; // Silently ignore system messages
      }

      // Deduplication: Skip if message has already been processed
      const msgId = msg.key.id;
      if (processedMessages.has(msgId)) continue;

      // Timestamp validation: Only process messages within last 5 minutes
      const MESSAGE_AGE_LIMIT = 5 * 60 * 1000; // 5 minutes in milliseconds
      const msgTs = require('./utils/messageParse').timestampMs(msg.messageTimestamp);
      if (msgTs > 0) {
        const messageAge = Date.now() - msgTs;
        if (messageAge > MESSAGE_AGE_LIMIT) {
          // Message is too old, skip processing
          continue;
        }
      }

      // Mark message as processed
      processedMessages.add(msgId);

      // Store message FIRST (before processing)
      // from already defined above in DM block check
      if (msg.key && msg.key.id) {
        if (!store.messages.has(from)) {
          store.messages.set(from, new Map());
        }
        const chatMsgs = store.messages.get(from);
        chatMsgs.set(msg.key.id, msg);

        // Cleanup: Keep only last 20 per chat (reduced from 200)
        if (chatMsgs.size > store.maxPerChat) {
          // Remove oldest messages
          const sortedIds = Array.from(chatMsgs.entries())
            .sort((a, b) => (a[1].messageTimestamp || 0) - (b[1].messageTimestamp || 0))
            .map(([id]) => id);
          for (let i = 0; i < sortedIds.length - store.maxPerChat; i++) {
            chatMsgs.delete(sortedIds[i]);
          }
        }
      }

      antidelete.onMessage(sock, msg).catch(err => {
        console.error('[antidelete]', err.message);
      });

      // Process command IMMEDIATELY (don't block on other operations)
      handler.handleMessage(sock, msg).catch(err => {
        if (!err.message?.includes('rate-overlimit') &&
          !err.message?.includes('not-authorized')) {
          console.error('Error handling message:', err.message);
        }
      });

      // Do other operations in background (non-blocking)
      setImmediate(async () => {
        if (config.autoRead && from.endsWith('@g.us')) {
          try {
            await sock.readMessages([msg.key]);
          } catch (e) {
            // Silently handle
          }
        }
        if (from.endsWith('@g.us')) {
          try {
            const groupMetadata = await handler.getGroupMetadata(sock, msg.key.remoteJid);
            if (groupMetadata) {
              await handler.handleAntilink(sock, msg, groupMetadata);
            }
          } catch (error) {
            // Silently handle
          }
        }
      });
    }
  });

  // Message receipt updates (silently handled, no logging)
  sock.ev.on('message-receipt.update', () => {
    // Silently handle receipt updates
  });

  sock.ev.on('messages.update', (updates) => {
    antidelete.onUpdates(sock, updates).catch(err => {
      console.error('[antidelete]', err.message);
    });
  });

  // Group participant updates (join/leave)
  sock.ev.on('group-participants.update', async (update) => {
    if (!sock.ws?.isOpen) return;
    if (sock.groupAlertsReadyAt && Date.now() < sock.groupAlertsReadyAt) return;
    await handler.handleGroupUpdate(sock, update);
  });

  // Handle errors - suppress common stream / gateway blips
  sock.ev.on('error', (error) => {
    if (isTransientNetworkError(error)) return;
    console.error('Socket error:', error.message || error);
  });

  return sock;
}
// Start the bot
console.log('🚀 Starting WhatsApp MD Bot...\n');
console.log(`📦 Bot Name: ${config.botName}`);
console.log(`⚡ Prefix: ${config.prefix}`);
const ownerNames = Array.isArray(config.ownerName) ? config.ownerName.join(',') : config.ownerName;
console.log(`👑 Owner: ${ownerNames}\n`);

// Proactively delete Puppeteer cache so it doesn't fill disk on panels
cleanupPuppeteerCache();

startBot().catch(err => {
  console.error('Error starting bot:', err);
  process.exit(1);
});
/** Transient WA / network blips — reconnect handles these; don't dump stacks. */
function isTransientNetworkError(err) {
  if (!err) return false;
  const msg = String(err.message || err);
  const code = err.code || err.response?.statusCode || err.output?.statusCode;
  if (
    code === 408 || code === 502 || code === 503 || code === 504 ||
    code === 515 || code === 'ETIMEDOUT' || code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN' ||
    code === 'ERR_NON_2XX_3XX_RESPONSE'
  ) {
    return true;
  }
  return /Gateway Time-out|gateway timeout|timed?\s*out|socket hang up|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed|Connection Closed|Stream Errored/i.test(msg);
}

function briefErr(err) {
  if (!err) return 'unknown';
  const code = err.code || err.response?.statusCode || err.output?.statusCode || '';
  const msg = err.message || String(err);
  return code ? `${code}: ${msg}` : msg;
}

// Handle process termination
process.on('uncaughtException', (err) => {
  // Handle ENOSPC errors gracefully without crashing
  if (err.code === 'ENOSPC' || err.errno === -28 || err.message?.includes('no space left on device')) {
    console.error('⚠️ ENOSPC Error: No space left on device. Attempting cleanup...');
    const { cleanupOldFiles } = require('./utils/cleanup');
    cleanupOldFiles();
    console.warn('⚠️ Cleanup completed. Bot will continue but may experience issues until space is freed.');
    return; // Don't crash, just log and continue
  }
  if (isTransientNetworkError(err)) {
    console.warn(`⚠️ Transient error (ignored): ${briefErr(err)}`);
    return;
  }
  console.error('Uncaught Exception:', err);
});
process.on('unhandledRejection', (err) => {
  // Handle ENOSPC errors gracefully
  if (err?.code === 'ENOSPC' || err?.errno === -28 || err?.message?.includes('no space left on device')) {
    console.warn('⚠️ ENOSPC Error in promise: No space left on device. Attempting cleanup...');
    const { cleanupOldFiles } = require('./utils/cleanup');
    cleanupOldFiles();
    console.warn('⚠️ Cleanup completed. Bot will continue but may experience issues until space is freed.');
    return; // Don't crash, just log and continue
  }

  // Don't spam console with rate limit errors
  if (err?.message && err.message.includes('rate-overlimit')) {
    console.warn('⚠️ Rate limit reached. Please slow down your requests.');
    return;
  }

  // WhatsApp / got 408·502·503·504 during connect — reconnect already covers this
  if (isTransientNetworkError(err)) {
    console.warn(`⚠️ Network blip (ignored, reconnecting if needed): ${briefErr(err)}`);
    return;
  }

  console.error('Unhandled Rejection:', briefErr(err));
});
// Export store for use in commands
module.exports = { store };