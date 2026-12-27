/**
 * Download progress notifications.
 *
 * One status message per download that is EDITED in place (never a stream of new messages), plus a
 * reaction on the user's own message and a live "typing" / "recording" presence while the bot works.
 *
 *   const dl = progress.start(sock, msg, { kind: 'audio', query: 'Cousin by ...' });
 *   await dl.found({ title, duration });          // search finished
 *   await dl.downloading({ server: 2, of: 5 });   // optional, when falling back to another server
 *   await dl.sending({ bytes });                  // file is downloaded, now uploading to WhatsApp
 *   await dl.done({ title, bytes });              // final line, reaction becomes a check mark
 *   await dl.fail('reason');                      // clear error, reaction becomes a cross
 *
 * Safety rules (see BAN_SAFETY.md): at most MAX_EDITS edits per download, never closer than
 * MIN_GAP_MS apart, every WhatsApp call is wrapped so a failing notification can NEVER break the
 * download itself, and the whole thing is a no-op when LADYBUG_DL_PROGRESS=0.
 */
const theme = require('./ladybugTheme');

// The notification speaks as Ladybug Micro: its title line (the bot's Micro watermark theme and
// title, with the verified tick) opens every status message, exactly like the Micro menu does.
// The Micro layer sees its own mark already in the text and does not add a second one.
// If Micro is not installed the status simply has no header.
function microHeader() {
  if (process.env.LADYBUG_DL_MICRO_HEADER === '0') return '';
  try {
    const pm = require('./premiummark');
    const cfg = require('./humanize').load();
    const c = { ...pm.cfgOf(cfg), pmTime: false, pmDate: false, pmVerify: true };
    const r = pm.render({ ...c, pmEnabled: true }, new Date());
    return String((r && r.display) || '').trim();
  } catch (_) {
    return '';
  }
}

const MIN_GAP_MS = 1500;
const MAX_EDITS = 7;
const HEARTBEAT_MS = [12000, 35000, 80000]; // "still working" nudges, only if nothing else was shown
const PRESENCE_EVERY_MS = 8000;

// Where the bar sits at each stage, so it only ever moves forward.
const PCT = { search: 8, found: 25, downloading: 55, sending: 90, done: 100 };

const KIND = {
  audio: { icon: '\u{1F3B5}', noun: 'song', presence: 'recording', verb: 'Downloading audio' },
  video: { icon: '\u{1F3AC}', noun: 'video', presence: 'composing', verb: 'Downloading video' },
  media: { icon: '\u{1F5BC}\uFE0F', noun: 'media', presence: 'composing', verb: 'Downloading' },
  file: { icon: '\u{1F4E6}', noun: 'file', presence: 'composing', verb: 'Downloading' },
};

const enabled = () => process.env.LADYBUG_DL_PROGRESS !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}\u2026` : t;
};
const secs = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};
const mb = (bytes) => (bytes ? ` \u00b7 ${theme.humanBytes(bytes)}` : '');

/** Never let a notification problem reach the download. */
async function safely(fn) {
  try { return await fn(); } catch (_) { return undefined; }
}

function noop() {
  const none = async () => {};
  return { enabled: false, found: none, downloading: none, converting: none, sending: none, item: none, done: none, fail: none, stop: none, error: (text, replyFn) => (typeof replyFn === 'function' ? replyFn(text) : undefined) };
}

/**
 * @param sock   Baileys socket
 * @param msg    the user's command message
 * @param opts   { kind: 'audio'|'video'|'file', query, text: false to skip the status message (reaction + presence only) }
 */
function start(sock, msg, opts = {}) {
  if (!enabled() || !sock || typeof sock.sendMessage !== 'function' || !msg || !msg.key) return noop();

  const k = KIND[opts.kind] || KIND.file;
  const chatId = msg.key.remoteJid;
  const showText = opts.text !== false;
  const t0 = Date.now();
  const state = { pct: PCT.search, title: '', duration: '', line: '', key: null, edits: 0, lastEdit: 0, closed: false, shown: 1 };

  const react = (emoji) => safely(() => sock.sendMessage(chatId, { react: { text: emoji, key: msg.key } }));
  const presence = () => safely(() => sock.sendPresenceUpdate && sock.sendPresenceUpdate(k.presence, chatId));
  const presenceTimer = setInterval(presence, PRESENCE_EVERY_MS);
  if (presenceTimer.unref) presenceTimer.unref();

  const render = (headline, extra) => {
    const name = state.title ? `${k.icon} *${clip(state.title, 60)}*${state.duration ? ` \u00b7 ${state.duration}` : ''}` : `\u{1F50E} _${clip(opts.query, 60) || k.noun}_`;
    const head = microHeader();
    return [head, head ? '' : null, `*${headline}*`, name, theme.bar(state.pct, 100, 10), extra].filter((x) => x !== null && x !== undefined && x !== false && !(x === '' && !head)).join('\n');
  };

  // All notifications run through one queue: they never block the download and never overlap.
  let queue = Promise.resolve();
  const enqueue = (fn) => { queue = queue.then(fn, fn).catch(() => {}); return queue; };

  function show(headline, extra, opts2) {
    const text = render(headline, extra); // snapshot NOW: later calls move the bar on, this edit must not
    return enqueue(() => paint(text, opts2));
  }

  async function paint(text, { force = false } = {}) {
    if (!showText || state.closed) return;
    if (text === state.line) return;
    if (!state.key) {
      // first message: a quoted reply so it sits under the user's command
      const sent = await safely(() => sock.sendMessage(chatId, { text }, { quoted: msg }));
      state.key = sent && sent.key ? sent.key : null;
      state.line = text;
      state.lastEdit = Date.now();
      return;
    }
    if (!force && state.edits >= MAX_EDITS - 1) return; // keep the last edit for done()/fail()
    const wait = MIN_GAP_MS - (Date.now() - state.lastEdit);
    if (wait > 0) await sleep(wait);
    if (state.closed) return;
    state.edits += 1;
    state.lastEdit = Date.now();
    state.line = text;
    await safely(() => sock.sendMessage(chatId, { text, edit: state.key }));
  }

  // heartbeat: if a stage takes long, say so (and that it is still alive) instead of going silent
  const beats = [];
  HEARTBEAT_MS.forEach((ms, i) => {
    const timer = setTimeout(() => {
      if (state.closed) return;
      const note = i === 0 ? 'Still on it, the server is a little slow\u2026' : i === 1 ? 'Large or busy file, hang tight\u2026' : 'Almost there. Taking longer than usual, I will not give up.';
      show(state.stage || 'Working', `\u23F3 ${note} (${secs(Date.now() - t0)})`).catch(() => {});
    }, ms);
    if (timer.unref) timer.unref();
    beats.push(timer);
  });

  function stop() {
    state.closed = true;
    clearInterval(presenceTimer);
    beats.forEach(clearTimeout);
    return safely(() => sock.sendPresenceUpdate && sock.sendPresenceUpdate('paused', chatId));
  }

  // kick off immediately: reaction + presence + first status line
  react('\u23F3');
  presence();
  state.stage = 'Searching';
  show('Searching\u2026');

  return {
    enabled: true,

    async found(info = {}) {
      state.title = info.title || state.title;
      state.duration = info.duration || state.duration;
      state.pct = Math.max(state.pct, PCT.found);
      state.stage = k.verb;
      show(`${k.verb}\u2026`, '\u2705 Found it');
    },

    /** Called when the bot moves to another server after one failed. */
    async downloading(info = {}) {
      state.pct = Math.max(state.pct, info.server > 1 ? PCT.downloading : PCT.found + 15);
      state.stage = k.verb;
      const extra = info.server > 1 ? `\u{1F501} Switching to server ${info.server}${info.of ? ` of ${info.of}` : ''}` : '\u2B07\uFE0F Fetching the file';
      show(`${k.verb}\u2026`, extra);
    },

    /** Several files in one post: "Sending 3 of 12". */
    item(i, n) {
      const span = PCT.sending - PCT.found;
      state.pct = Math.max(state.pct, Math.round(PCT.found + (span * Math.max(0, i - 1)) / Math.max(1, n)));
      state.stage = 'Sending';
      show('Sending\u2026', `\u{1F4E4} File ${i} of ${n}`);
    },

    async converting() {
      state.pct = Math.max(state.pct, 80);
      state.stage = 'Converting';
      show('Converting\u2026', '\u{1F39B}\uFE0F Preparing the audio');
    },

    async sending(info = {}) {
      state.pct = Math.max(state.pct, PCT.sending);
      state.stage = 'Sending';
      show('Sending\u2026', `\u{1F4E4} Uploading${mb(info.bytes)}`);
    },

    async done(info = {}) {
      if (info.title) state.title = info.title;
      state.pct = PCT.done;
      state.stage = 'Done';
      await show('Done', `\u2705 Delivered in ${secs(Date.now() - t0)}${mb(info.bytes)}`, { force: true });
      await stop();
      await react('\u2705');
    },

    async fail(reason) {
      state.pct = Math.min(state.pct, PCT.downloading);
      const head = microHeader();
      const text = [head, head ? '' : null, `*Download failed*`, `\u274C ${clip(reason, 140) || 'Something went wrong'}`, '_Try again in a minute, or send a different name or link._'].filter((x) => x !== null).join('\n');
      await queue; // let any pending edit land first, then close the status message with the error
      state.closed = true;
      if (state.key) await safely(() => sock.sendMessage(chatId, { text, edit: state.key }));
      else await safely(() => sock.sendMessage(chatId, { text }, { quoted: msg }));
      await stop();
      await react('\u274C');
    },

    /** Failure with a one-line reason; falls back to the command's own reply when notifications are off. */
    error(text, replyFn) {
      return this.fail(String(text || '').replace(/^\s*\u274C\s*/, '').split('\n')[0]);
    },

    stop,
  };
}

module.exports = { start, noop, MAX_EDITS, MIN_GAP_MS };
