#!/usr/bin/env node
/**
 * Ladybug Cloud — Session pairing worker
 * Runs against the installed bot directory so it can reuse the bot's Baileys
 * dependency. Emits JSON lines prefixed with "@@" on stdout so the host can
 * stream progress to the browser.
 *
 * Usage: node sessiongen-worker.js <phoneDigits> <authDir> <botDir>
 *
 * Hosting networks can be flaky (WhatsApp closes the socket with 408/515 before
 * "open" ever fires). The worker therefore:
 *  - requests the pairing code only once the socket is actually usable (on the
 *    qr/pair-device handshake) with a single-flight guard and bounded retries;
 *  - treats the session as finished as soon as creds.json holds the linked
 *    device (me.id + account + signalIdentities), instead of waiting for a
 *    clean connection === 'open' that may never arrive on this host;
 *  - reconnects cleanly (disposing the old socket) and keeps the same auth
 *    state, so a pairing code delivered before a drop stays valid.
 */
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');

const [, , phoneRaw, authDir, botDir] = process.argv;
const phone = String(phoneRaw || '').replace(/[^0-9]/g, '');

function emit(obj) {
  process.stdout.write('@@' + JSON.stringify(obj) + '\n');
}
function fail(msg) {
  emit({ type: 'error', message: msg });
  process.exit(1);
}

if (!phone || phone.length < 7) fail('Invalid phone number. Use country code, digits only.');
if (!authDir || !botDir) fail('Missing worker arguments.');

let baileys;
try {
  baileys = require(path.join(botDir, 'node_modules', '@whiskeysockets', 'baileys'));
} catch (e) {
  fail('Baileys is not installed in the bot directory. Ask the admin to run "Install Dependencies".');
}

const {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
} = baileys;

// Pairing code: by default let WhatsApp generate its own random 8-character code.
// A fixed branded code is only used when PAIRING_CODE is explicitly set to 8 letters/digits
// ("random" or anything else falls back to WhatsApp's random code).
const RAW_CODE = String(process.env.PAIRING_CODE || '').trim().toUpperCase();
const CUSTOM_CODE = RAW_CODE && RAW_CODE !== 'RANDOM' && /^[A-Z0-9]{8}$/.test(RAW_CODE) ? RAW_CODE : undefined;

const silentLogger = {
  level: 'silent',
  child: () => silentLogger,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
};

const MAX_CODE_ATTEMPTS = 5;
const CODE_RETRY_MS = 5000;
const READY_GRACE_MS = 1200;
const MAX_RECONNECTS = 200;
const TOTAL_TIMEOUT_MS = 5 * 60 * 1000;

(async () => {
  fs.mkdirSync(authDir, { recursive: true });
  const credsPath = path.join(authDir, 'creds.json');

  let version = [2, 3000, 1023223821];
  try {
    const v = await fetchLatestBaileysVersion();
    if (v && v.version) version = v.version;
  } catch (_) {}

  let codeRequested = false;
  let codePromise = null;
  let attempts = 0;
  let finished = false;
  let sock = null;
  let currentState = null;
  let socketNo = 0;
  let reconnects = 0;
  let connecting = false;
  let finalizing = false;
  let readyTimer = null;
  let retryTimer = null;
  let reconnectTimer = null;

  function readCredsFile() {
    try { return JSON.parse(fs.readFileSync(credsPath, 'utf8')); } catch (_) { return null; }
  }

  // A finished link has the phone's device identity + signal keys in creds.json.
  // requestPairingCode() pre-fills creds.me with the phone number and registered may flip
  // before pair-success lands, so me.id/registered alone are NOT enough: require account and
  // signalIdentities (written by pair-success) so a half-built session is never emitted.
  function isLinked(creds) {
    return !!(creds && creds.me && creds.me.id && creds.account &&
      Array.isArray(creds.signalIdentities) && creds.signalIdentities.length > 0);
  }

  function disposeSocket(old) {
    if (!old) return;
    try {
      old.ev.removeAllListeners('connection.update');
      old.ev.removeAllListeners('creds.update');
    } catch (_) {}
    try { if (old.ws && old.ws.close) old.ws.close(); } catch (_) {}
    try { old.end(undefined).catch(() => {}); } catch (_) {}
  }

  function scheduleFinalize(delay) {
    if (finished || finalizing || readyTimer) return;
    readyTimer = setTimeout(() => { readyTimer = null; finalizeFromCreds(); }, Math.max(0, delay));
  }

  function finalizeFromCreds(attempt = 0) {
    if (finished) return;
    finalizing = true;
    const creds = readCredsFile();
    if (!isLinked(creds)) {
      // creds.update can fire just before saveCreds() finishes writing creds.json.
      if (attempt < 15) {
        setTimeout(() => { finalizing = false; finalizeFromCreds(attempt + 1); }, 400);
        return;
      }
      finalizing = false;
      return;
    }
    try {
      finished = true;
      if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      const gz = zlib.gzipSync(fs.readFileSync(credsPath));
      const sessionId = 'Ladybug!' + gz.toString('base64');
      emit({ type: 'ready', sessionId, me: creds.me || null });
      setTimeout(() => process.exit(0), 300);
    } catch (e) {
      if (attempt < 8) {
        finished = false;
        setTimeout(() => { finalizing = false; finalizeFromCreds(attempt + 1); }, 400);
        return;
      }
      finalizing = false;
      fail('Failed to build session: ' + (e && e.message ? e.message : e));
    }
  }

  function requestCode() {
    if (finished || codeRequested || codePromise) return;
    const s = sock;
    if (!s || !currentState) return;
    if (currentState.creds.registered || isLinked(currentState.creds)) return;
    const mySocket = socketNo;
    codePromise = (async () => {
      attempts += 1;
      try {
        const code = await s.requestPairingCode(phone, CUSTOM_CODE);
        codePromise = null;
        if (finished || codeRequested) return;
        codeRequested = true;
        emit({ type: 'code', code, phone });
      } catch (e) {
        codePromise = null;
        if (finished || codeRequested) return;
        const msg = e && e.message ? e.message : String(e);
        if (attempts >= MAX_CODE_ATTEMPTS) {
          return fail('Could not request a pairing code: ' + msg);
        }
        emit({ type: 'retry', message: `Waiting for WhatsApp… (attempt ${attempts}/${MAX_CODE_ATTEMPTS})` });
        // Retry on the same socket only if it is still open and current; otherwise the next
        // reconnect's qr/pair-device event triggers a fresh request.
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (finished || codeRequested || codePromise) return;
          if (mySocket === socketNo && sock && sock.ws && sock.ws.isOpen) requestCode();
        }, CODE_RETRY_MS);
      }
    })();
  }

  /**
   * Open (or re-open) the socket on the saved auth state. WhatsApp ends a successful pairing
   * with "restart required" (515); reconnecting cleanly with the freshly saved credentials is
   * the normal path, but on flaky hosts the session is emitted from creds.json as soon as the
   * link is in there, even if "open" never fires.
   */
  async function connect() {
    if (finished || connecting) return;
    connecting = true;
    if (sock) { disposeSocket(sock); sock = null; }
    const mySocket = ++socketNo;

    let state, saveCreds;
    try {
      const r = await useMultiFileAuthState(authDir);
      state = r.state;
      saveCreds = r.saveCreds;
    } catch (e) {
      connecting = false;
      return fail('Could not read the pairing session: ' + (e && e.message ? e.message : e));
    }
    currentState = state;

    // Already linked on disk (e.g. the 515 close arrived after pair-success): finish now.
    if (isLinked(state.creds)) {
      connecting = false;
      scheduleFinalize(READY_GRACE_MS);
      return;
    }

    let s;
    try {
      s = makeWASocket({
        version,
        auth: state,
        logger: silentLogger,
        printQRInTerminal: false,
        browser: ['Ubuntu', 'Chrome', '22.04.4'],
        syncFullHistory: false,
        downloadHistory: false,
        markOnlineOnConnect: false,
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 30000,
        keepAliveIntervalMs: 30000,
      });
    } catch (e) {
      connecting = false;
      return fail('Could not start the WhatsApp connection: ' + (e && e.message ? e.message : e));
    }
    sock = s;
    connecting = false;

    s.ev.on('creds.update', () => {
      try { saveCreds(); } catch (_) {}
      if (mySocket !== socketNo || finished) return;
      // Baileys merges the update into state.creds before our listener runs; also check the
      // file in case the update was emitted with a fresh object (older Baileys).
      if (isLinked(state.creds) || isLinked(readCredsFile())) scheduleFinalize(READY_GRACE_MS);
    });

    s.ev.on('connection.update', (update) => {
      if (mySocket !== socketNo || finished) return;
      const { connection, lastDisconnect, qr } = update;
      const statusCode = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
        ? lastDisconnect.error.output.statusCode : undefined;

      if (qr) {
        emit({ type: 'qr', qr });
        // qr is emitted after the pair-device handshake, i.e. the socket is open and ready
        // for requestPairingCode. Never request the code before this point.
        if (!codeRequested && !isLinked(state.creds)) requestCode();
      }

      if (connection === 'open') {
        if (isLinked(state.creds) || isLinked(readCredsFile())) scheduleFinalize(600);
        else scheduleFinalize(1500); // give the last creds write a moment
        return;
      }

      if (connection === 'close') {
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        // The phone may have accepted the link right before the stream dropped (515/408).
        if (isLinked(state.creds) || isLinked(readCredsFile())) {
          scheduleFinalize(READY_GRACE_MS);
          return;
        }
        if (statusCode === DisconnectReason.loggedOut) {
          return fail('This WhatsApp account was logged out. Try again with a fresh code.');
        }
        if (statusCode === DisconnectReason.badSession) {
          return fail('WhatsApp rejected the session data. Try again with a fresh code.');
        }
        reconnects += 1;
        if (reconnects > MAX_RECONNECTS) {
          return fail('Lost the connection to WhatsApp too many times. Please try again.');
        }
        const restart = statusCode === DisconnectReason.restartRequired || statusCode === 515;
        let message;
        if (restart) message = codeRequested ? 'Code accepted, finishing the link…' : 'WhatsApp asked us to restart the connection…';
        else if (codeRequested) message = 'Connection to WhatsApp dropped. Reconnecting — your code stays valid…';
        else message = statusCode ? `Connection to WhatsApp dropped (${statusCode}). Reconnecting…` : 'Reconnecting to WhatsApp…';
        emit({ type: 'retry', message });
        // Back off gently so a flaky host gets many chances across the 5-minute window
        // without hammering WhatsApp (a delivered code stays valid while we reconnect).
        const delay = restart ? 300 : Math.min(4000, 1000 + reconnects * 250);
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect().catch((e) => fail(e && e.message ? e.message : String(e)));
        }, delay);
      }
    });
  }

  await connect();
  // A pairing code is valid for about three minutes; leave room for reconnects and the final key exchange.
  setTimeout(() => {
    if (!finished) fail('Timed out waiting for WhatsApp. Request a new code and enter it within 3 minutes.');
  }, TOTAL_TIMEOUT_MS);
})().catch((e) => fail(e && e.message ? e.message : String(e)));
