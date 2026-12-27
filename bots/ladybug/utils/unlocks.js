/**
 * Unlocks - perks that open up as people USE the bot and INVITE friends.
 *
 * Each perk lists what it needs: invites (friends who joined through the person), msgs (activity the bot has
 * seen from them, counted by the contact book) or both. The catalogue, progress bars, badges, cooldown timers,
 * streaks and titles all live here so every command stays tiny.
 *
 * File: database/unlocks.json -> { users: { "<number>": { title, streak, bestStreak, lastCheckin, cd: { spin, daily, mystery, crate }, wins } } }
 * Made under Ntandomods.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const contactBook = require('./contactBook');
const invites = require('./invites');

const FILE = () => path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..', 'database'), 'unlocks.json');
const HOUR = 3600 * 1000, DAY = 24 * HOUR;

/** Perks in unlock order. need: { invites, msgs }. */
const PERKS = [
  { id: 'checkin',  icon: '📅', name: 'Daily Check-in Streak', cmd: '.checkin',     need: { msgs: 20 },               desc: 'Check in every day, the streak grows your coins (+bonus every 7th day).' },
  { id: 'spin',     icon: '🎰', name: 'Lucky Spin',            cmd: '.luckyspin',   need: { invites: 1 },             desc: 'One free spin every 24h: 100 to 5,000 coins, tiny chance of a diamond.' },
  { id: 'daily',    icon: '🎁', name: 'Inviter Daily Gift',    cmd: '.dailygift',   need: { invites: 3 },             desc: 'A daily gift that grows with every friend you bring.' },
  { id: 'title',    icon: '🏷️', name: 'Custom Title',          cmd: '.settitle',    need: { invites: 5 },             desc: 'Put your own title on your Ladybug card.' },
  { id: 'mystery',  icon: '📦', name: 'Mystery Box',           cmd: '.mysterybox',  need: { invites: 10, msgs: 100 }, desc: 'Open a mystery box every 3 days: coins and diamonds.' },
  { id: 'crate',    icon: '👑', name: 'Legend Crate',          cmd: '.legendcrate', need: { invites: 50, msgs: 500 }, desc: 'The big one: a weekly crate with serious coins and diamonds.' },
];

const BADGES = [
  { id: 'new',      icon: '🐞', name: 'Newcomer',       test: () => true },
  { id: 'chatty',   icon: '💬', name: 'Chatterbox',     test: (s) => s.msgs >= 200 },
  { id: 'regular',  icon: '🔥', name: 'Regular',        test: (s) => s.msgs >= 1000 },
  { id: 'spark',    icon: '✨', name: 'First Spark',    test: (s) => s.invites >= 1 },
  { id: 'recruit',  icon: '📣', name: 'Recruiter',      test: (s) => s.invites >= 5 },
  { id: 'leader',   icon: '🏆', name: 'Colony Leader',  test: (s) => s.invites >= 25 },
  { id: 'legend',   icon: '💎', name: 'Legend',         test: (s) => s.invites >= 100 },
  { id: 'streak7',  icon: '📆', name: '7-Day Streak',   test: (s) => s.bestStreak >= 7 },
  { id: 'streak30', icon: '🌟', name: '30-Day Streak',  test: (s) => s.bestStreak >= 30 },
];

let db = null;
const num = (v) => contactBook.resolveNumber(v);

function load() {
  if (db) return db;
  try { const raw = fs.readFileSync(FILE(), 'utf8'); const j = raw.trim() ? JSON.parse(raw) : {}; db = { users: j.users || {} }; }
  catch (_) { db = { users: {} }; }
  return db;
}
function save() {
  const f = FILE(), tmp = f + '.tmp-' + process.pid;
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, f); return true; }
  catch (e) { console.warn('[unlocks] save failed:', e.message); try { fs.unlinkSync(tmp); } catch (_) {} return false; }
}
function rec(n) {
  const d = load();
  if (!d.users[n]) d.users[n] = { title: '', streak: 0, bestStreak: 0, lastCheckin: '', cd: {}, wins: 0 };
  return d.users[n];
}

/** What this person has so far. */
function statsOf(jid) {
  const n = num(jid);
  const c = contactBook.get(n);
  const inv = invites.stats(n);
  const r = load().users[n] || {};
  return { number: n, invites: inv.total, msgs: c ? c.msgs : 0, bestStreak: r.bestStreak || 0, streak: r.streak || 0, title: r.title || '' };
}

const met = (need, s) => (need.invites || 0) <= s.invites && (need.msgs || 0) <= s.msgs;
const isUnlocked = (perk, s) => met(perk.need, s);
const perk = (id) => PERKS.find((p) => p.id === id);

function bar(have, need) { const r = need ? Math.min(1, have / need) : 1; const n = Math.round(r * 10); return '█'.repeat(n) + '░'.repeat(10 - n); }
function needText(p, s) {
  const bits = [];
  if (p.need.invites) bits.push(`${Math.min(s.invites, p.need.invites)}/${p.need.invites} invites`);
  if (p.need.msgs) bits.push(`${Math.min(s.msgs, p.need.msgs)}/${p.need.msgs} messages`);
  return bits.join(' + ');
}
function progress(p, s) {
  const parts = [];
  if (p.need.invites) parts.push(Math.min(1, s.invites / p.need.invites));
  if (p.need.msgs) parts.push(Math.min(1, s.msgs / p.need.msgs));
  const r = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 1;
  const n = Math.round(r * 10);
  return '█'.repeat(n) + '░'.repeat(10 - n);
}

/** Perks that this change of invites/messages just opened. */
function newlyUnlocked(before, after) {
  return PERKS.filter((p) => !met(p.need, before) && met(p.need, after));
}

function badgesOf(s) { return BADGES.filter((b) => b.test(s)); }

/** Gate helper for perk commands: returns an error text, or '' when open. */
function gate(id, jid) {
  const p = perk(id), s = statsOf(jid);
  if (isUnlocked(p, s)) return '';
  return `🔒 *${p.name}* is locked.\nNeeds: ${needText(p, s)}\n${progress(p, s)}\n\nInvite friends with *.invitebot* and keep chatting with me to unlock it. See everything with *.unlocks*.`;
}

/** Cooldown: returns ms remaining, or 0 (and does NOT start it). */
function cooldownLeft(jid, key, ms) {
  const last = (load().users[num(jid)] || { cd: {} }).cd?.[key] || 0;
  return Math.max(0, last + ms - Date.now());
}
function startCooldown(jid, key) { const r = rec(num(jid)); r.cd[key] = Date.now(); save(); }
function fmtLeft(ms) {
  const m = Math.ceil(ms / 60000);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 48) return h + 'h ' + (mm ? mm + 'm' : '');
  return Math.ceil(h / 24) + ' days';
}

const rnd = (min, max) => crypto.randomInt(min, max + 1);
function weighted(table) {
  const total = table.reduce((a, t) => a + t.w, 0);
  let x = crypto.randomInt(0, total);
  for (const t of table) { if (x < t.w) return t; x -= t.w; }
  return table[0];
}

/** Daily check-in. Returns { already, streak, coins, diamonds, bonus }. */
function checkin(jid) {
  const n = num(jid), r = rec(n);
  const today = new Date().toISOString().slice(0, 10);
  if (r.lastCheckin === today) return { already: true, streak: r.streak };
  const yesterday = new Date(Date.now() - DAY).toISOString().slice(0, 10);
  r.streak = r.lastCheckin === yesterday ? r.streak + 1 : 1;
  r.bestStreak = Math.max(r.bestStreak || 0, r.streak);
  r.lastCheckin = today;
  let coins = 100 + 25 * Math.min(r.streak, 30), diamonds = 0, bonus = false;
  if (r.streak % 7 === 0) { coins += 500; diamonds += 1; bonus = true; }
  save();
  return { already: false, streak: r.streak, best: r.bestStreak, coins, diamonds, bonus };
}

const SPIN = [
  { w: 40, coins: 100 }, { w: 28, coins: 250 }, { w: 16, coins: 500 }, { w: 10, coins: 1000 },
  { w: 4, coins: 2500 }, { w: 1.5 * 2, coins: 5000 }, { w: 1, coins: 1000, diamonds: 1 },
];
function spin() { const t = weighted(SPIN.map((x) => Object.assign({}, x, { w: Math.round(x.w * 10) }))); return { coins: t.coins, diamonds: t.diamonds || 0 }; }
const dailyGift = (invitesTotal) => ({ coins: 300 + 100 * Math.min(invitesTotal, 50), diamonds: invitesTotal >= 25 ? 1 : 0 });
const mystery = () => ({ coins: rnd(1000, 5000), diamonds: crypto.randomInt(0, 100) < 30 ? rnd(1, 3) : 0 });
const crate = () => ({ coins: rnd(20000, 60000), diamonds: rnd(10, 25) });

function setTitle(jid, text) {
  const t = String(text || '').replace(/[\u0000-\u001f@<>]/g, '').replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (t.length < 2) return { ok: false, error: 'Title must be 2 to 20 characters, no links or @.' };
  rec(num(jid)).title = t; save();
  return { ok: true, title: t };
}

function rankOf(s) {
  if (s.invites >= 100) return 'Legend';
  if (s.invites >= 50) return 'Ladybug Elite';
  if (s.invites >= 25) return 'Colony Leader';
  if (s.invites >= 10) return 'Swarm Starter';
  if (s.invites >= 5) return 'Recruiter';
  if (s.invites >= 1) return 'Spotted';
  return 'Newcomer';
}

function _reset() { db = null; }

module.exports = { PERKS, BADGES, statsOf, isUnlocked, perk, needText, progress, bar, newlyUnlocked, badgesOf, gate, cooldownLeft, startCooldown, fmtLeft, checkin, spin, dailyGift, mystery, crate, setTitle, rankOf, _reset, HOUR, DAY };
