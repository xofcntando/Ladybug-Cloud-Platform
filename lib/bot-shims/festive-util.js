/**
 * Ladybug festive pack - shared helpers (copied to utils/festive.js by the platform).
 * State lives in $BOT_DATA_DIR/festive.json, which the platform mirrors to the cloud, so wish lists
 * and Secret Santa groups survive restarts and redeploys.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..', 'database'), 'festive.json');
let cache = null;

function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { cache = {}; }
  cache.enabled = cache.enabled !== false; // festive touches are on by default in season
  cache.wishlists = cache.wishlists || {};
  cache.santa = cache.santa || {};
  return cache;
}
function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(cache));
    fs.renameSync(FILE + '.tmp', FILE);
  } catch (e) { /* never break a command over a save */ }
}

const DAY = 86400000;
/** Next occurrence of month/day (0-based month) at 00:00 UTC; today counts as "now". */
function nextDate(month, day, now = Date.now()) {
  const y = new Date(now).getUTCFullYear();
  let t = Date.UTC(y, month, day);
  if (t + DAY <= now) t = Date.UTC(y + 1, month, day);
  return t;
}
function until(ts, now = Date.now()) {
  const ms = Math.max(0, ts - now);
  return { days: Math.floor(ms / DAY), hours: Math.floor((ms % DAY) / 3600000), minutes: Math.floor((ms % 3600000) / 60000), ms };
}
const isToday = (month, day, now = Date.now()) => { const d = new Date(now); return d.getUTCMonth() === month && d.getUTCDate() === day; };

/** Festive season: 1 Dec - 6 Jan. */
function inSeason(now = Date.now()) {
  const d = new Date(now); const m = d.getUTCMonth(), day = d.getUTCDate();
  return m === 11 || (m === 0 && day <= 6);
}

function banner() {
  const s = load();
  if (!s.enabled || !inSeason()) return '';
  if (isToday(11, 25)) return '🎄🎁 *MERRY CHRISTMAS!* 🎁🎄';
  if (isToday(0, 1)) return '🎆🥂 *HAPPY NEW YEAR!* 🥂🎆';
  const c = until(nextDate(11, 25));
  if (new Date().getUTCMonth() === 11) return `🎄 Christmas is ${c.days} day${c.days === 1 ? '' : 's'} away • ❄️ Festive mode on`;
  return '🎆 Happy New Year! • Festive mode on';
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];
function hash(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Dress a download / shazam caption in Christmas style while festive mode is on and it is the season. */
function dress(text, kind) {
  const st = load();
  if (!st.enabled || !inSeason()) return text;
  const head = kind === 'shazam' ? '🎄🎧 *XMAS SHAZAM* 🎧🎄' : kind === 'done' ? '🎁 *YOUR XMAS DOWNLOAD IS READY* 🎁' : '🎄❄️ *XMAS DOWNLOAD* ❄️🎄';
  const foot = isToday(11, 25) ? '🎅 Merry Christmas!' : isToday(0, 1) ? '🎆 Happy New Year!' : '🎅 Ho ho ho, enjoy! ⛄';
  return `${head}\n──────────────────\n${text}\n──────────────────\n🎁❄️🎄❄️🎁\n${foot}`;
}
function dressed() { const st = load(); return st.enabled && inSeason(); }

module.exports = { dress, dressed, load, save, nextDate, until, isToday, inSeason, banner, pick, hash, DAY };
