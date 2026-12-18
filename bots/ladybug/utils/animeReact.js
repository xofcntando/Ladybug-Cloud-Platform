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
 * reaction pack lives on lbapi.ntando.bbroot.com while older image commands still point
 * at config.ladybugApiUrl.
 */

const config = require('../config');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const API_URL = String(
  process.env.LB_API_URL || config.lbApiUrl || 'https://lbapi.ntando.bbroot.com'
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

/**
 * Transcode GIF bytes to a real H.264 MP4.
 *
 * WhatsApp cannot decode a GIF that is labelled `video/mp4`: it asks for a
 * frame, gets nothing it understands, and renders the grey blurred placeholder
 * instead of a playing animation. Sending actual MP4 bytes fixes that.
 *
 * Resolves true only when ffmpeg exited cleanly and wrote a plausible file.
 */
function gifToMp4(buffer, output) {
  return new Promise((resolve) => {
    let bin = 'ffmpeg';
    try {
      const ff = require('./ffmpeg');
      bin = (ff && ff.getFfmpegPath && ff.getFfmpegPath()) || 'ffmpeg';
    } catch (_) {
      bin = 'ffmpeg';
    }

    // GIF demuxing does not survive a non-seekable stdin pipe ("Input/output
    // error"), so hand ffmpeg a real file and clean it up afterwards.
    const src = path.join(
      os.tmpdir(),
      `lb_rx_src_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.gif`
    );
    try {
      fs.writeFileSync(src, buffer);
    } catch (_) {
      return resolve(false);
    }

    const args = [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'gif', '-i', src,
      '-movflags', 'faststart',
      '-pix_fmt', 'yuv420p',
      '-vf', "scale='min(480,iw)':-2:flags=lanczos,fps=15",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27',
      '-an', '-y', output,
    ];

    let child;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'ignore'] });
    } catch (_) {
      try { fs.unlinkSync(src); } catch (__) {}
      return resolve(false);
    }

    const cleanup = () => { try { fs.unlinkSync(src); } catch (_) {} };

    const kill = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (_) {}
    }, 45000);

    child.on('error', () => { clearTimeout(kill); cleanup(); resolve(false); });
    child.on('close', (code) => {
      clearTimeout(kill);
      cleanup();
      if (code !== 0) return resolve(false);
      try {
        resolve(fs.statSync(output).size > 2000);
      } catch (_) {
        resolve(false);
      }
    });
  });
}

/**
 * Send reaction media in a form WhatsApp can actually play.
 *
 * GIF -> MP4 first; if ffmpeg is missing on this host we fall back to a still
 * image, because a still frame is far better than a blurred placeholder.
 */
async function sendReactionMedia(sock, from, msg, buffer, caption, mentions) {
  const isGif = buffer.slice(0, 3).toString('latin1') === 'GIF';
  if (!isGif) {
    return sock.sendMessage(from, {
      video: buffer, gifPlayback: true, mimetype: 'video/mp4', caption, mentions,
    }, { quoted: msg });
  }

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const out = path.join(os.tmpdir(), `lb_rx_${stamp}.mp4`);
  const ok = await gifToMp4(buffer, out);

  if (ok) {
    try {
      return await sock.sendMessage(from, {
        video: fs.readFileSync(out),
        gifPlayback: true,
        mimetype: 'video/mp4',
        caption,
        mentions,
      }, { quoted: msg });
    } finally {
      try { fs.unlinkSync(out); } catch (_) {}
    }
  }

  try { fs.unlinkSync(out); } catch (_) {}
  return sock.sendMessage(from, { image: buffer, caption, mentions }, { quoted: msg });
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

        // Pull the bytes ourselves so WhatsApp never has to fetch the remote
        // URL (some hosts block it, and it would re-download every time), then
        // transcode GIF -> MP4 so the animation actually plays.
        let buf;
        try {
          buf = await fetchGif(gif.url);
        } catch (fetchErr) {
          console.error(`[anime:${action}] gif fetch failed: ${fetchErr.message}`);
          return await sock.sendMessage(from, { image: { url: gif.url }, caption, mentions }, { quoted: msg });
        }

        await sendReactionMedia(sock, from, msg, buf, caption, mentions);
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
  gifToMp4,
  sendReactionMedia,
  buildReactionCommand,
  API_URL,
  API_KEY,
};
