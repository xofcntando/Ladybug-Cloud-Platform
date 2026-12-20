/**
 * Branded replies - every text answer carries the Ntandomods card.
 *
 * WhatsApp text messages cannot have an image attached the way an image message
 * can, but they *can* carry a `contextInfo.externalAdReply`, which renders as a
 * small card above the text: thumbnail on the left, title and body beside it,
 * and the whole card tappable. That is the only way to put a thumbnail on a
 * plain reply without sending a second message for every command.
 *
 * Two ways in:
 *   - `sendBranded(sock, jid, text, quoted)` for the handler's `reply` helper.
 *   - `brandSocket(sock)` which wraps `sendMessage` so *every* text message a
 *     command sends gets the card, even when the command calls
 *     `sock.sendMessage` directly instead of going through `reply`.
 *
 * The thumbnail is read once and cached, so a bot answering hundreds of
 * messages never touches the disk more than once. If the file is missing the
 * reply is sent as ordinary text - branding must never be the reason a command
 * fails.
 */

const fs = require('fs');
const path = require('path');

const THUMB_PATH = path.join(__dirname, '..', 'assets', 'ntandomods-thumb.jpg');
const BRAND_TITLE = 'Ntandomods';
const BRAND_BODY = 'Ladybug Mini \u00b7 beta';
const BRAND_URL = 'https://microbug.ntando.bot.cd/';

let cached;
let loaded = false;

/** The thumbnail bytes, or null when the asset is not on this host. */
function thumbnail() {
  if (loaded) return cached;
  loaded = true;
  try {
    const buf = fs.readFileSync(THUMB_PATH);
    cached = buf.length ? buf : null;
  } catch (_) {
    cached = null;
  }
  return cached;
}

/** The externalAdReply block, or null when there is no thumbnail to show. */
function adReply() {
  if (process.env.LADYBUG_BRAND !== '1') return null; // simple mode: plain replies, no link-preview card
  const jpeg = thumbnail();
  if (!jpeg) return null;
  return {
    title: BRAND_TITLE,
    body: BRAND_BODY,
    mediaType: 1,
    thumbnail: jpeg,
    mediaUrl: BRAND_URL,
    sourceUrl: BRAND_URL,
    renderLargerThumbnail: false,
    showAdAttribution: false,
  };
}

/**
 * Build a text payload with the brand card attached.
 * @param {string} text
 * @param {object} [extra] extra payload fields (mentions, etc.)
 */
function brandedPayload(text, extra = {}) {
  const payload = { text: String(text === undefined || text === null ? '' : text), ...extra };
  const card = adReply();
  if (!card) return payload;
  payload.contextInfo = { externalAdReply: card };
  return payload;
}

/**
 * Send a branded text reply. Mirrors the old inline `reply` signature so the
 * handler can swap one for the other without touching any command.
 */
async function sendBranded(sock, jid, text, quoted) {
  return sock.sendMessage(jid, brandedPayload(text), quoted ? { quoted } : undefined);
}

// Payload shapes where an ad card would fight with the interactive UI.
const SKIP_KEYS = [
  'buttons',
  'templateButtons',
  'interactiveButtons',
  'sections',
  'listMessage',
  'interactiveMessage',
  'viewOnce',
  'poll',
  'react',
  'delete',
  'forward',
];

/**
 * Add the brand card to a plain `{ text }` payload. Anything that already has
 * its own contextInfo, or that is an interactive/media payload, is returned
 * untouched.
 */
function brandContent(content) {
  if (!content || typeof content !== 'object') return content;
  if (typeof content.text !== 'string' || !content.text.trim()) return content;
  if (content.contextInfo) return content;
  if (SKIP_KEYS.some((k) => k in content)) return content;

  const card = adReply();
  if (!card) return content;
  return { ...content, contextInfo: { externalAdReply: card } };
}

const proxies = new WeakMap();

/**
 * Wrap a Baileys socket so every plain text message carries the brand card.
 * The wrapper inherits from the real socket, so all other methods and
 * properties keep working, and it is cached per socket.
 */
function brandSocket(sock) {
  if (!sock || typeof sock.sendMessage !== 'function') return sock;
  const existing = proxies.get(sock);
  if (existing) return existing;

  const proxy = Object.create(sock);
  proxy.sendMessage = (jid, content, options) =>
    sock.sendMessage(jid, brandContent(content), options);

  proxies.set(sock, proxy);
  return proxy;
}

module.exports = {
  brandedPayload,
  brandContent,
  brandSocket,
  sendBranded,
  thumbnail,
  adReply,
  BRAND_TITLE,
  BRAND_URL,
};
