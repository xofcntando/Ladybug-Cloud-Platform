/**
 * Branded replies - every text answer carries the Ntandomods card.
 *
 * WhatsApp text messages cannot have an image attached the way an image message
 * can, but they *can* carry a `contextInfo.externalAdReply`, which renders as a
 * small card above the text: thumbnail on the left, title and body beside it,
 * and the whole card tappable. That is the only way to put a thumbnail on a
 * plain reply without sending a second message for every command.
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
const BRAND_URL = 'https://github.com/xofcntando/Ladybug-Cloud-Platform';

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

/**
 * Build a text payload with the brand card attached.
 * @param {string} text
 * @param {object} [extra] extra payload fields (mentions, etc.)
 */
function brandedPayload(text, extra = {}) {
  const payload = { text: String(text === undefined || text === null ? '' : text), ...extra };
  const jpeg = thumbnail();
  if (!jpeg) return payload;

  payload.contextInfo = {
    externalAdReply: {
      title: BRAND_TITLE,
      body: BRAND_BODY,
      mediaType: 1,
      thumbnail: jpeg,
      mediaUrl: BRAND_URL,
      sourceUrl: BRAND_URL,
      renderLargerThumbnail: false,
      showAdAttribution: false,
    },
  };
  return payload;
}

/**
 * Send a branded text reply. Mirrors the old inline `reply` signature so the
 * handler can swap one for the other without touching any command.
 */
async function sendBranded(sock, jid, text, quoted) {
  return sock.sendMessage(jid, brandedPayload(text), quoted ? { quoted } : undefined);
}

module.exports = { brandedPayload, sendBranded, thumbnail, BRAND_TITLE, BRAND_URL };
