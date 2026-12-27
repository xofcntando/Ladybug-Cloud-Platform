/** Shared bits for the extra economy commands. */
const economy = require('./economy');
const f = economy.fmtCoins;

const DIAMOND_BUY = 10000;   // coins per diamond when buying
const DIAMOND_SELL = 8000;   // coins per diamond when selling
const SELL_RATE = 0.6;       // shop items sell back at 60%
const MAX_ABS = 1e12;

/** 1k, 2.5m, 1b, all/half (needs the wallet). Returns an integer or 0. */
function parseAmount(raw, wallet) {
  const t = String(raw || '').trim().toLowerCase().replace(/,/g, '');
  if (t === 'all' || t === 'max') return Math.floor(wallet || 0);
  if (t === 'half') return Math.floor((wallet || 0) / 2);
  const m = t.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!m) return 0;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1;
  const n = Math.floor(Number(m[1]) * mult);
  return Number.isFinite(n) && n > 0 && n <= MAX_ABS ? n : 0;
}

const itemOf = (key) => {
  const k = String(key || '').toLowerCase();
  return economy.SHOP.find((s) => s.id === k || s.name.toLowerCase().includes(k)) || null;
};

const mentionOf = (msg) => {
  const m = msg?.message || {};
  const ctx = m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || {};
  return (ctx.mentionedJid || [])[0] || ctx.participant || '';
};

const wait = (ms) => economy.formatWait(ms);

module.exports = { economy, f, parseAmount, itemOf, mentionOf, wait, DIAMOND_BUY, DIAMOND_SELL, SELL_RATE };
