/**
 * Contact book - the bot remembers its OWN number and the number of everyone who writes to it,
 * and does so BEFORE it answers anything.
 *
 * Why: invite rewards, gifts, owner broadcasts and support all need a reliable number for every person
 * the bot talks to, and the bot must know which number it is itself (to build invite links, vCards and
 * to tell "me" from "them"). WhatsApp may hand us a phone JID or a LID, so both are kept when known.
 *
 * File: database/contacts.json
 *   { bot: { number, jid, lid, name, savedAt },
 *     users: { "<number>": { number, jid, lid, name, firstSeen, lastSeen, msgs, chats:{dm,group}, savedAt } } }
 *
 * New numbers are written synchronously (temp file + rename, then read back) so the record is on disk before
 * the first reply goes out. Repeat messages only touch memory and flush at most every 30 seconds.
 * Made under Ntandomods.
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.BOT_DATA_DIR || path.join(__dirname, '..', 'database');
const FILE = () => path.join(process.env.BOT_DATA_DIR || DATA_DIR, 'contacts.json');
const MAX_USERS = 100000;
const FLUSH_MS = 30000;

let db = null;
let dirty = false;
let timer = null;
const stats = { saves: 0, failures: 0, lastError: '' };

const digits = (v) => String(v || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const isLid = (jid) => /@(hosted\.)?lid$/.test(String(jid || ''));
const cleanName = (n) => {
  const t = String(n || '').replace(/[\r\n\u0000-\u001f]/g, ' ').trim().slice(0, 60);
  return t && !/^\+?\d+$/.test(t) ? t : '';
};

function load() {
  if (db) return db;
  try {
    const raw = fs.readFileSync(FILE(), 'utf8');
    const j = raw.trim() ? JSON.parse(raw) : {};
    db = { bot: j.bot || null, users: j.users && typeof j.users === 'object' ? j.users : {} };
  } catch (_) {
    db = { bot: null, users: {} };
  }
  return db;
}

/** Atomic write: temp file, rename, then read back to prove it landed. */
function flush() {
  if (!db) return true;
  clearTimeout(timer); timer = null;
  const file = FILE();
  const tmp = file + '.tmp-' + process.pid;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, file);
    JSON.parse(fs.readFileSync(file, 'utf8'));
    dirty = false; stats.saves++;
    return true;
  } catch (e) {
    stats.failures++; stats.lastError = e.message;
    try { fs.unlinkSync(tmp); } catch (_) {}
    return false;
  }
}

function flushSoon() {
  dirty = true;
  if (!timer) { timer = setTimeout(flush, FLUSH_MS); if (timer.unref) timer.unref(); }
}

/** Save the linked WhatsApp account (this bot). Safe to call on every message; writes only on change. */
function saveSelf(sock) {
  const u = sock && sock.user;
  if (!u || !u.id) return null;
  const d = load();
  const next = {
    number: digits(u.id), jid: digits(u.id) + '@s.whatsapp.net',
    lid: u.lid ? String(u.lid).split(':')[0].split('@')[0] + '@lid' : (d.bot && d.bot.lid) || '',
    name: cleanName(u.name || u.verifiedName || u.notify) || (d.bot && d.bot.name) || 'Ladybug',
  };
  if (!next.number) return null;
  const cur = d.bot;
  if (cur && cur.number === next.number && cur.lid === next.lid && cur.name === next.name) return cur;
  d.bot = Object.assign({}, next, { savedAt: Date.now() });
  if (!flush() && !flush()) console.warn('[contacts] could not save the bot number:', stats.lastError);
  else console.log('[contacts] saved bot number ' + next.number);
  return d.bot;
}

/**
 * Save the person behind a message. Returns { record, isNew, saved }.
 * jid: their phone JID when resolved (preferred), else the raw JID. `lid` optional extra form.
 */
function saveUser({ jid, lid, name, isGroup }) {
  const d = load();
  const raw = String(jid || '');
  const num = digits(raw);
  if (!num || num.length < 5) return { record: null, isNew: false, saved: false };
  const now = Date.now();
  let rec = d.users[num];
  let isNew = false;
  let changed = false;
  if (!rec) {
    if (Object.keys(d.users).length >= MAX_USERS) return { record: null, isNew: false, saved: false };
    rec = d.users[num] = { number: num, jid: '', lid: '', name: '', firstSeen: now, lastSeen: now, msgs: 0, chats: { dm: 0, group: 0 }, savedAt: now, lidOnly: false };
    isNew = true; changed = true;
  }
  const wantJid = isLid(raw) ? '' : num + '@s.whatsapp.net';
  if (wantJid && rec.jid !== wantJid) { rec.jid = wantJid; changed = true; }
  const lidForm = lid ? digits(lid) + '@lid' : (isLid(raw) ? num + '@lid' : '');
  if (lidForm && rec.lid !== lidForm) { rec.lid = lidForm; changed = true; }
  const lidOnly = !rec.jid;
  if (rec.lidOnly !== lidOnly) { rec.lidOnly = lidOnly; changed = true; }
  const nm = cleanName(name);
  if (nm && rec.name !== nm) { rec.name = nm; changed = true; }
  rec.lastSeen = now; rec.msgs++;
  rec.chats[isGroup ? 'group' : 'dm']++;
  let saved = true;
  if (changed) {
    saved = flush() || flush();          // write now, retry once
    if (!saved) console.warn('[contacts] could not save ' + num + ':', stats.lastError);
  } else flushSoon();
  return { record: rec, isNew, saved };
}

/**
 * The one call the message handler makes before it does anything else.
 * Saves the bot's own number and the sender's number (DMs always, groups for people who talk to the bot).
 */
function ensureSaved(sock, { sender, from, isGroup, pushName, fromMe }) {
  const self = saveSelf(sock);
  if (fromMe) return { self, user: null, isNew: false, saved: !!self };
  const r = saveUser({ jid: sender, name: pushName, isGroup: !!isGroup });
  return { self, user: r.record, isNew: r.isNew, saved: !!self && r.saved };
}

/** Phone number for any JID: the number itself, or the phone number we saved for that LID. */
function resolveNumber(jid) {
  const raw = String(jid || '');
  const n = digits(raw);
  if (!n) return '';
  if (!isLid(raw)) return n;
  const d = load();
  if (d.users[n] && !d.users[n].lidOnly) return n;
  const hit = Object.values(d.users).find((u) => u.lid && digits(u.lid) === n && u.number !== n);
  return hit ? hit.number : n;
}

const get = (number) => load().users[digits(number)] || null;
const isSaved = (number) => !!get(number);
const botInfo = () => load().bot;
const count = () => Object.keys(load().users).length;
const all = () => Object.values(load().users);

const esc = (s) => String(s).replace(/([,;\\])/g, '\\$1');
/** vCard 3.0 for one contact. */
function vcard(name, number) {
  const n = digits(number);
  return ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + esc(name || '+' + n), 'N:' + esc(name || '+' + n) + ';;;;',
    `TEL;type=CELL;type=VOICE;waid=${n}:+${n}`, 'END:VCARD'].join('\n');
}
/** One .vcf file with every saved person (phone numbers only; LID-only entries are skipped). */
function exportVcf(limit = 5000) {
  return all().filter((u) => !u.lidOnly).sort((a, b) => b.lastSeen - a.lastSeen).slice(0, limit)
    .map((u) => vcard(u.name || 'Ladybug user ' + u.number, u.number)).join('\n') + '\n';
}

function _reset() { db = null; dirty = false; clearTimeout(timer); timer = null; }
process.on('exit', () => { try { if (dirty) flush(); } catch (_) {} });

module.exports = { resolveNumber, ensureSaved, saveSelf, saveUser, get, isSaved, botInfo, count, all, vcard, exportVcf, flush, stats, digits, _reset };
