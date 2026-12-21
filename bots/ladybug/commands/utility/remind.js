/**
 * Reminder - ping yourself after a delay
 * Usage: .remind 10m drink water  |  .remind 30s check oven  |  .remind 1h call mom
 *        .remind list | .remind cancel [id] | .remind snooze <id> <time>
 *
 * Reminders are persisted to $BOT_DATA_DIR/reminders.json so a restart does
 * not silently drop them; on load any still-future reminders are rescheduled.
 */

const fs = require('fs');
const path = require('path');
const jsonStore = require('../../utils/jsonStore');

const DB_DIR = process.env.BOT_DATA_DIR || path.join(__dirname, '..', '..', 'database');
const FILE = path.join(DB_DIR, 'reminders.json');
const MAX_REMINDERS = 500;

const timers = new Map(); // id -> Timeout
let activeSock = null;
let items = loadAll();
let seq = items.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);

function loadAll() {
  try {
    const list = jsonStore.read(FILE, [], { ttl: 0 });
    return Array.isArray(list) ? list.filter((r) => r && r.id && r.chat && r.text && r.at) : [];
  } catch (_) {
    return [];
  }
}

function persist() {
  try {
    jsonStore.write(FILE, items.slice(-MAX_REMINDERS));
  } catch (e) {
    console.error('[remind] could not save:', e.message);
  }
}

function parseDelay(word) {
  const m = String(word || '').toLowerCase().match(/^(\d+(?:\.\d+)?)(s|sec|secs|m|min|mins|h|hr|hrs|d|day|days)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2][0];
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60000 : unit === 'h' ? 3600000 : 86400000;
  const ms = Math.round(n * mult);
  return ms >= 1000 && ms <= 7 * 86400000 ? ms : null;
}

function humanDelay(ms) {
  if (ms < 60000) return `${Math.round(ms / 1000)} second(s)`;
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} minute(s)`;
  const hours = ms / 3600000;
  if (hours < 24) return `${hours.toFixed(1)} hour(s)`;
  return `${(ms / 86400000).toFixed(1)} day(s)`;
}

function clearTimer(id) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}

function fire(rem) {
  timers.delete(rem.id);
  items = items.filter((r) => r.id !== rem.id);
  persist();
  const who = rem.sender || rem.chat;
  const payload = {
    text: `⏰ *Reminder!*\n\n${rem.text}\n\n_Set by @${String(who).split('@')[0].split(':')[0]}_`,
    mentions: [who],
  };
  const sock = rem._sock || activeSock;
  if (sock && typeof sock.sendMessage === 'function') {
    Promise.resolve(sock.sendMessage(rem.chat, payload)).catch(() => {});
  } else {
    // No live socket yet (fresh restart): keep it in the store and retry as
    // soon as the next command gives us a socket.
    rem.overdue = true;
    items.push(rem);
    persist();
  }
}

/** Remember the live socket and deliver/reschedule anything that is due. */
function bindSocket(sock) {
  activeSock = sock;
  for (const rem of [...items]) {
    if (rem.at <= Date.now()) {
      clearTimer(rem.id);
      fire(rem);
    } else if (!timers.has(rem.id)) {
      schedule(rem, sock);
    }
  }
}

function schedule(rem, sock) {
  clearTimer(rem.id);
  const delay = Math.max(0, Number(rem.at) - Date.now());
  if (delay > 7 * 86400000) return;
  const timer = setTimeout(() => fire(rem), delay);
  if (timer.unref) timer.unref();
  timers.set(rem.id, timer);
  if (sock) rem._sock = sock;
}

// Reschedule persisted reminders on module load. They will fire on next send
// attempt using the socket captured when the command runs after restart; if
// none is available the reminder is still kept until a command touches it.
for (const rem of items) {
  if (rem.at > Date.now()) {
    const timer = setTimeout(() => {
      // Late-loaded reminders without a live socket are left in the store
      // and marked overdue rather than silently disappearing.
      if (rem._sock || activeSock) fire(rem);
      else {
        clearTimer(rem.id);
        rem.overdue = true;
        persist();
      }
    }, Math.min(rem.at - Date.now(), 2147483647));
    if (timer.unref) timer.unref();
    timers.set(rem.id, timer);
  } else {
    rem.overdue = true;
  }
}

module.exports = {
  name: 'remind',
  aliases: ['reminder', 'remindme'],
  category: 'utility',
  description: 'Set, list, snooze or cancel reminders that ping this chat',
  usage: '.remind <10s|5m|1h|1d> <what> | list | cancel [id] | snooze <id> <time>',
  parseDelay,

  async execute(sock, msg, args, extra) {
    try {
      bindSocket(sock);
      const chat = extra.from || msg.key.remoteJid;
      const sender = extra.sender || msg.key.participant || chat;
      const first = String(args[0] || '').toLowerCase();
      const mine = () => items.filter((r) => r.chat === chat);

      if (first === 'list' || first === 'all') {
        const list = mine();
        if (!list.length) return extra.reply('⏰ No active reminders in this chat.');
        let out = '⏰ *Active reminders*\n';
        for (const r of list) {
          const mins = Math.max(0, Math.round((r.at - Date.now()) / 60000));
          out += `\n*#${r.id}* ${r.overdue ? '_overdue_' : `in ${mins} min`} — ${r.text}`;
        }
        out += `\n\nCancel: \`.remind cancel <id>\` · Snooze: \`.remind snooze <id> 10m\``;
        return extra.reply(out);
      }

      if (first === 'cancel' || first === 'delete' || first === 'del') {
        const target = args[1] && /^\d+$/.test(args[1]) ? Number(args[1]) : null;
        const targets = mine().filter((r) => (target === null ? true : Number(r.id) === target));
        if (!targets.length) return extra.reply('⏰ No matching reminder in this chat.');
        for (const r of targets) clearTimer(r.id);
        const ids = new Set(targets.map((r) => r.id));
        items = items.filter((r) => !ids.has(r.id));
        persist();
        return extra.reply(`🗑️ Cancelled ${targets.length} reminder(s) in this chat.`);
      }

      if (first === 'clear') {
        const targets = mine();
        for (const r of targets) clearTimer(r.id);
        items = items.filter((r) => r.chat !== chat);
        persist();
        return extra.reply(targets.length ? `🗑️ Cancelled ${targets.length} reminder(s) in this chat.` : '⏰ No reminders to cancel.');
      }

      if (first === 'snooze') {
        const id = Number(args[1]);
        const delay = parseDelay(args[2]);
        const rem = mine().find((r) => Number(r.id) === id);
        if (!rem || !delay) return extra.reply('⏰ Usage: `.remind snooze <id> <time>` (e.g. `.remind snooze 3 10m`)');
        rem.at = Date.now() + delay;
        rem.overdue = false;
        persist();
        schedule(rem, sock);
        return extra.reply(`⏰ Reminder *#${rem.id}* snoozed for ${humanDelay(delay)}.`);
      }

      const delay = parseDelay(args[0]);
      const text = args.slice(1).join(' ').trim();
      if (!delay || !text) {
        return extra.reply('⏰ Usage: `.remind <time> <what>`\n\nExamples:\n`.remind 10m drink water`\n`.remind 1h call mom`\n`.remind list`\n`.remind cancel [id]`\n`.remind snooze <id> 10m`\n\nTime: 10s, 5m, 1h, 1d (max 7 days).');
      }

      // Keep the store bounded: drop the oldest reminder when full.
      if (items.length >= MAX_REMINDERS) {
        const oldest = items.slice().sort((a, b) => a.at - b.at)[0];
        if (oldest) { clearTimer(oldest.id); items = items.filter((r) => r.id !== oldest.id); }
      }

      const id = ++seq;
      const rem = {
        id,
        chat,
        sender,
        text: text.slice(0, 500),
        at: Date.now() + delay,
        createdAt: Date.now(),
      };
      items.push(rem);
      persist();
      schedule(rem, sock);

      return extra.reply(`⏰ *Reminder #${id} set* for ${humanDelay(delay)}:\n\n${rem.text}\n\n_Manage with \`.remind list\` or \`.remind cancel ${id}\`._`);
    } catch (error) {
      await extra.reply(`❌ Reminder failed: ${error.message}`);
    }
  },
};
