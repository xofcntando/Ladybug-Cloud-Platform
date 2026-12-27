/**
 * Invite rewards - gift the people who bring new users to the bot.
 *
 * Two ways a new person counts as invited:
 *   1. CODE   - they message the bot with the inviter's code (LB-XXXXXX), via the invite link or `.usecode`.
 *   2. GROUP  - the inviter adds them to a WhatsApp group the bot is in.
 *
 * The inviter earns coins per invite plus bigger gifts at milestones. Rewards are held as a pending gift and
 * paid out into the chat where the inviter sends `.claimgift`, because the economy is kept per chat.
 *
 * Anti-abuse: a person can be invited once ever, never by themselves, never in a loop (A invites B, B invites A),
 * only if they are genuinely new (first seen by the bot within 72h, or never seen), and each inviter has a daily cap.
 *
 * File: database/invites.json. Settings are owner-editable (.setinvite) and fall back to INVITE_* env vars.
 * Made under Ntandomods.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const contactBook = require('./contactBook');

const FILE = () => path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..', 'database'), 'invites.json');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';           // no 0/O/1/I
const CODE_RE = /\bLB-([A-HJ-NP-Z2-9]{6})\b/i;
const NEW_USER_WINDOW_MS = 72 * 3600 * 1000;
const DAY_MS = 86400000;

const MILESTONES = [
  { at: 1,   coins: 250,    diamonds: 0,   title: 'First Spark',   icon: '🐞' },
  { at: 3,   coins: 1000,   diamonds: 1,   title: 'Spotted',       icon: '✨' },
  { at: 5,   coins: 2500,   diamonds: 3,   title: 'Recruiter',     icon: '🎁' },
  { at: 10,  coins: 7500,   diamonds: 8,   title: 'Swarm Starter', icon: '🏅' },
  { at: 25,  coins: 20000,  diamonds: 20,  title: 'Colony Leader', icon: '🏆' },
  { at: 50,  coins: 50000,  diamonds: 50,  title: 'Ladybug Elite', icon: '👑' },
  { at: 100, coins: 150000, diamonds: 150, title: 'Legend',        icon: '💎' },
];

const envNum = (k, d) => { const n = Number(process.env[k]); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d; };
const DEFAULTS = () => ({ enabled: true, coins: envNum('INVITE_COINS', 500), diamonds: envNum('INVITE_DIAMONDS', 0), dailyCap: envNum('INVITE_DAILY_CAP', 20), groupAdds: true });

let db = null;
const num = (v) => contactBook.digits(v);

function load() {
  if (db) return db;
  try {
    const raw = fs.readFileSync(FILE(), 'utf8');
    const j = raw.trim() ? JSON.parse(raw) : {};
    db = { users: j.users || {}, codes: j.codes || {}, settings: j.settings || {}, log: Array.isArray(j.log) ? j.log : [] };
  } catch (_) { db = { users: {}, codes: {}, settings: {}, log: [] }; }
  return db;
}
function save() {
  const f = FILE(), tmp = f + '.tmp-' + process.pid;
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, f); return true;
  } catch (e) { console.warn('[invites] save failed:', e.message); try { fs.unlinkSync(tmp); } catch (_) {} return false; }
}

const settings = () => Object.assign(DEFAULTS(), load().settings);
function setSetting(key, value) {
  const d = load();
  if (!['enabled', 'coins', 'diamonds', 'dailyCap', 'groupAdds'].includes(key)) return { ok: false, error: 'unknown setting' };
  if (key === 'enabled' || key === 'groupAdds') d.settings[key] = !!value;
  else {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n < 0 || n > 1e9) return { ok: false, error: 'number out of range' };
    d.settings[key] = n;
  }
  return { ok: save(), settings: settings() };
}

function userRec(n) {
  const d = load();
  if (!d.users[n]) d.users[n] = { number: n, jid: '', code: '', invitedBy: '', invitedAt: 0, via: '', invited: [], total: 0, earned: 0, earnedDiamonds: 0, pendingCoins: 0, pendingDiamonds: 0, milestones: [], dayKey: '', dayCount: 0 };
  return d.users[n];
}

/** Get (or create) the personal code for a person. jid is remembered so we can message them later. */
function codeFor(number, jid) {
  const n = num(number);
  if (!n) return '';
  const d = load();
  const u = userRec(n);
  if (jid && !String(jid).endsWith('@lid')) u.jid = String(jid).split(':')[0].replace(/@.*/, '') + '@s.whatsapp.net';
  if (!u.code) {
    let code;
    do { code = 'LB-' + Array.from(crypto.randomBytes(6)).map((b) => ALPHABET[b % ALPHABET.length]).join(''); } while (d.codes[code]);
    u.code = code; d.codes[code] = n;
  }
  save();
  return u.code;
}

const extractCode = (text) => { const m = String(text || '').match(CODE_RE); return m ? 'LB-' + m[1].toUpperCase() : ''; };

/** wa.me link that opens a chat with the bot and pre-fills the code. */
function linkFor(code) {
  const bot = contactBook.botInfo();
  if (!bot || !bot.number) return '';
  return `https://wa.me/${bot.number}?text=${encodeURIComponent('Hi Ladybug! I was invited with code ' + code)}`;
}

const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const isNewEnough = (n) => { const c = contactBook.get(n); return !c || Date.now() - c.firstSeen <= NEW_USER_WINDOW_MS; };

/**
 * Credit an invite. via: 'code' | 'group'. Returns
 * { ok, reason?, inviter, invitee, coins, diamonds, total, milestone? }.
 */
function credit({ inviter, invitee, via, groupId }) {
  const s = settings();
  if (!s.enabled) return { ok: false, reason: 'off' };
  const a = num(inviter), b = num(invitee);
  if (!a || !b) return { ok: false, reason: 'bad-number' };
  if (a === b) return { ok: false, reason: 'self' };
  const bot = contactBook.botInfo();
  if (bot && (b === bot.number || a === bot.number)) return { ok: false, reason: 'bot' };
  const d = load();
  const invRec = userRec(b);
  if (invRec.invitedBy) return { ok: false, reason: 'already-invited' };
  const me = userRec(a);
  if (me.invitedBy === b) return { ok: false, reason: 'loop' };
  if (!isNewEnough(b)) return { ok: false, reason: 'not-new' };
  const now = Date.now(), dk = dayKey(now);
  if (me.dayKey !== dk) { me.dayKey = dk; me.dayCount = 0; }
  if (s.dailyCap && me.dayCount >= s.dailyCap) return { ok: false, reason: 'daily-cap' };

  invRec.invitedBy = a; invRec.invitedAt = now; invRec.via = via;
  me.invited.push({ n: b, at: now, via }); if (me.invited.length > 500) me.invited = me.invited.slice(-500);
  me.total++; me.dayCount++;
  me.pendingCoins += s.coins; me.earned += s.coins;
  me.pendingDiamonds += s.diamonds; me.earnedDiamonds += s.diamonds;
  let milestone = null;
  for (const m of MILESTONES) {
    if (me.total >= m.at && !me.milestones.includes(m.at)) {
      me.milestones.push(m.at);
      me.pendingCoins += m.coins; me.earned += m.coins;
      me.pendingDiamonds += m.diamonds; me.earnedDiamonds += m.diamonds;
      milestone = m;                                   // the biggest one reached by this invite
    }
  }
  d.log.push({ at: now, inviter: a, invitee: b, via, groupId: groupId || '' });
  if (d.log.length > 1000) d.log = d.log.slice(-1000);
  save();
  return { ok: true, inviter: a, invitee: b, inviterJid: me.jid || '', coins: s.coins, diamonds: s.diamonds, total: me.total, milestone, pendingCoins: me.pendingCoins, pendingDiamonds: me.pendingDiamonds };
}

/** Invitee typed or sent a code. */
function redeemCode(invitee, code) {
  const owner = load().codes[String(code || '').toUpperCase()];
  if (!owner) return { ok: false, reason: 'unknown-code' };
  return credit({ inviter: owner, invitee, via: 'code' });
}

/** Someone added people to a group the bot is in. participants: array of jids or {id|jid}. */
function recordGroupAdd(author, participants, groupId) {
  const s = settings();
  if (!s.enabled || !s.groupAdds) return [];
  const a = num(author);
  if (!a) return [];
  const out = [];
  for (const p of participants || []) {
    const jid = typeof p === 'string' ? p : (p && (p.phoneNumber || p.id || p.jid)) || '';
    if (!jid || num(jid) === a) continue;
    const r = credit({ inviter: a, invitee: jid, via: 'group', groupId });
    if (r.ok) out.push(r);
  }
  return out;
}

/** Owner bonus gift on top of the automatic rewards. */
function addBonus(number, coins, diamonds) {
  const n = num(number);
  if (!n) return { ok: false };
  const u = userRec(n);
  u.pendingCoins += Math.max(0, Math.floor(coins) || 0); u.pendingDiamonds += Math.max(0, Math.floor(diamonds) || 0);
  save();
  return { ok: true, pendingCoins: u.pendingCoins, pendingDiamonds: u.pendingDiamonds };
}

/** Take the pending gift out of the account (caller pays it into the economy). */
function takePending(number) {
  const n = num(number);
  const u = load().users[n];
  if (!u || (!u.pendingCoins && !u.pendingDiamonds)) return { coins: 0, diamonds: 0 };
  const out = { coins: u.pendingCoins, diamonds: u.pendingDiamonds };
  u.pendingCoins = 0; u.pendingDiamonds = 0;
  save();
  return out;
}
/** Put a pending gift back (payout failed). */
function restorePending(number, g) { const u = userRec(num(number)); u.pendingCoins += g.coins; u.pendingDiamonds += g.diamonds; save(); }

function stats(number) {
  const n = num(number);
  const u = load().users[n];
  const total = u ? u.total : 0;
  const next = MILESTONES.find((m) => m.at > total) || null;
  return { number: n, code: u ? u.code : '', total, earned: u ? u.earned : 0, earnedDiamonds: u ? u.earnedDiamonds : 0, pendingCoins: u ? u.pendingCoins : 0, pendingDiamonds: u ? u.pendingDiamonds : 0, invitedBy: u ? u.invitedBy : '', recent: u ? u.invited.slice(-5).reverse() : [], next, reached: u ? u.milestones : [] };
}

function top(limit = 10) {
  return Object.values(load().users).filter((u) => u.total > 0).sort((a, b) => b.total - a.total || b.earned - a.earned).slice(0, limit).map((u) => ({ number: u.number, total: u.total }));
}

/** Text for the inviter's DM. */
function notice(r, inviteeName) {
  const who = inviteeName ? `*${inviteeName}*` : `+${r.invitee}`;
  let t = `🎁 *Invite gift from the Ntandomods team*\n${who} just joined Ladybug with your invite!\n\n+${r.coins.toLocaleString('en-US')} coins` + (r.diamonds ? ` and +${r.diamonds} 💎` : '') + ` added to your gift box.`;
  if (r.milestone) t += `\n\n${r.milestone.icon} *Milestone: ${r.milestone.title}* (${r.milestone.at} invites)\nBonus: ${r.milestone.coins.toLocaleString('en-US')} coins` + (r.milestone.diamonds ? ` + ${r.milestone.diamonds} 💎` : '');
  t += `\n\nTotal invites: *${r.total}*\nSend *.claimgift* to collect ${r.pendingCoins.toLocaleString('en-US')} coins` + (r.pendingDiamonds ? ` + ${r.pendingDiamonds} 💎` : '') + '.';
  return t;
}

const REASONS = {
  off: 'Invite rewards are switched off right now.',
  'bad-number': 'I could not read that number.',
  self: 'You cannot invite yourself.',
  bot: 'That is the bot itself.',
  'already-invited': 'You already joined with an invite, a person can only be invited once.',
  loop: 'That person was invited by you, so the invite does not count the other way round.',
  'not-new': 'Invite codes only work for people who just met Ladybug (within 72 hours).',
  'daily-cap': 'That inviter reached today\'s invite limit. Try again tomorrow.',
  'unknown-code': 'That invite code does not exist. Check it and try again.',
};

function _reset() { db = null; }

module.exports = { MILESTONES, REASONS, settings, setSetting, codeFor, extractCode, linkFor, credit, redeemCode, recordGroupAdd, addBonus, takePending, restorePending, stats, top, notice, _reset };
