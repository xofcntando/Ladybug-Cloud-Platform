/**
 * Anime reaction engine — one shared implementation for the whole reaction pack.
 *
 * The Ladybug API exposes:
 *   GET /v1/anime/react?action=hug   ->  { url, source, artist, anime, provider }
 *   GET /v1/anime/actions            ->  { images: [...], reactions: [...] }
 *
 * A reaction is always the same three steps: fetch the GIF URL, pull the bytes,
 * send them with a line of banter. Doing that once here means forty command
 * files stay one-liners and every reaction behaves identically.
 *
 * The API base and key are resolved from the environment first, because the
 * reaction pack lives on lbapis.opik.net while older image commands still point
 * at config.ladybugApiUrl.
 */

const config = require('../config');

const API_URL = String(
  process.env.LB_API_URL || config.lbApiUrl || 'https://lbapis.opik.net'
).replace(/\/$/, '');

const API_KEY = String(
  process.env.LB_API_KEY || config.lbApiKey || ''
).trim();

const TIMEOUT_MS = 20000;
const MAX_BYTES = 8 * 1024 * 1024;

/** Every action the API knows about, kept here so commands can validate fast. */
const REACTIONS = [
  'baka', 'bite', 'blush', 'bored', 'cry', 'cuddle', 'dance', 'facepalm', 'feed',
  'handhold', 'handshake', 'happy', 'highfive', 'hug', 'kick', 'kiss', 'laugh',
  'lurk', 'nod', 'nom', 'nope', 'pat', 'peck', 'poke', 'pout', 'punch', 'shoot',
  'shrug', 'slap', 'sleep', 'smile', 'smug', 'stare', 'think', 'thumbsup',
  'tickle', 'wave', 'wink', 'yawn', 'yeet',
];

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'X-API-Key': API_KEY, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGif(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // Some providers (nekos.best) reject bare Node requests with a 403, so we
    // send a proper bot agent when pulling the bytes.
    const res = await fetch(url, {
      signal: controller.signal,
      // nekos.best 403s browser-looking agents but happily serves a plain bot
      // agent, so identify honestly instead of impersonating Chrome.
      headers: {
        'user-agent': 'LadybugBot/2.1 (+https://github.com/xofcntando/Ladybug-Cloud-Platform)',
        accept: '*/*',
      },
    });
    if (!res.ok) {
      const err = new Error(`GIF HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('Empty GIF');
    if (buf.length > MAX_BYTES) throw new Error('GIF too large');
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

/** Ask the API for one reaction GIF. Returns { url, anime, artist, source, provider }. */
async function getReaction(action) {
  const data = await fetchJson(`${API_URL}/v1/anime/react?action=${encodeURIComponent(action)}`);
  const url = data?.url || data?.image || data?.result?.url;
  if (!url || typeof url !== 'string' || !/^https?:/i.test(url)) {
    throw new Error('No GIF in response');
  }
  return {
    url,
    anime: data.anime || data.result?.anime || '',
    artist: data.artist || data.result?.artist || '',
    source: data.source || data.result?.source || '',
    provider: data.provider || data.result?.provider || '',
  };
}

/** First name of a JID, for the "X hugged Y" line. */
function displayName(jid) {
  if (!jid) return 'someone';
  return String(jid).split('@')[0].split(':')[0];
}

/**
 * Work out who the reaction is aimed at: a mention, a quoted author, or the
 * sender themselves (a solo "hug" is just the bot hugging you back).
 */
function resolveTarget(msg, sender, extra) {
  const content = extra?.content || msg.message || {};
  const ctx = content.extendedTextMessage?.contextInfo
    || content.imageMessage?.contextInfo
    || content.videoMessage?.contextInfo
    || content.audioMessage?.contextInfo
    || content.stickerMessage?.contextInfo;

  const mentioned = ctx?.mentionedJid || [];
  if (mentioned.length) return { jid: mentioned[0], kind: 'mention' };
  if (ctx?.participant) return { jid: ctx.participant, kind: 'quote' };
  return { jid: sender, kind: 'self' };
}

/**
 * Build a command object for one reaction.
 *
 * @param {string} action  API action name, also the command name
 * @param {object} opts    { verb, emoji, line, aliases }
 */
function buildReactionCommand(action, opts = {}) {
  const verb = opts.verb || action;
  const emoji = opts.emoji || '✨';

  return {
    name: action,
    aliases: opts.aliases || [],
    category: 'anime',
    description: opts.line || `Anime ${verb} reaction`,
    usage: `.${action} [@user] (or reply to someone)`,
    async execute(sock, msg, args, extra) {
      const from = extra?.from || msg.key.remoteJid;
      const sender = extra?.sender || msg.key.participant || from;
      const reply = extra?.reply || ((text) => sock.sendMessage(from, { text }, { quoted: msg }));

      try {
        const target = resolveTarget(msg, sender, extra);
        const gif = await getReaction(action);

        const me = displayName(sender);
        const them = displayName(target.jid);
        const line = typeof opts.render === 'function'
          ? opts.render(me, them, target.kind === 'self')
          : target.kind === 'self'
            ? `${emoji} *${me}* ${verb}s`
            : `${emoji} *${me}* ${verb}s *${them}*`;

        const caption = gif.anime ? `${line}\n_${gif.anime}_` : line;
        const mentions = target.kind === 'self' ? [] : [target.jid];

        // Send the GIF bytes directly so WhatsApp does not have to fetch the
        // remote URL itself (which fails on some hosts and always re-downloads).
        let payload;
        try {
          const buf = await fetchGif(gif.url);
          payload = { video: buf, gifPlayback: true, caption, mentions, mimetype: 'video/mp4' };
        } catch (_) {
          payload = { image: { url: gif.url }, caption, mentions };
        }

        await sock.sendMessage(from, payload, { quoted: msg });
      } catch (error) {
        const status = error?.status;
        console.error(`[anime:${action}] ${status || error.code || 'error'}: ${error.message}`);
        if (status === 429) return reply('❌ Reaction service is rate limited. Try again in a minute.');
        if (error?.name === 'AbortError') return reply('❌ The reaction service took too long. Try again.');
        return reply(`❌ Could not fetch a *${action}* reaction right now.`);
      }
    },
  };
}

module.exports = {
  REACTIONS,
  getReaction,
  fetchGif,
  buildReactionCommand,
  API_URL,
  API_KEY,
};
