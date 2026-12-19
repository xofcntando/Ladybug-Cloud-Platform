/**
 * Reminder - ping yourself after a delay
 * Usage: .remind 10m drink water  |  .remind 30s check oven  |  .remind 1h call mom
 */
const pending = new Map(); // id -> { timer, chat, text, at }
let seq = 0;

function parseDelay(word) {
  const m = String(word || '').toLowerCase().match(/^(\d+(?:\.\d+)?)(s|sec|secs|m|min|mins|h|hr|hrs|d|day|days)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2][0];
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60000 : unit === 'h' ? 3600000 : 86400000;
  const ms = Math.round(n * mult);
  return ms >= 1000 && ms <= 7 * 86400000 ? ms : null;
}

module.exports = {
  name: 'remind',
  aliases: ['reminder', 'remindme'],
  category: 'utility',
  description: 'Set a reminder that pings this chat later',
  usage: '.remind <10s|5m|1h|1d> <what>',
  async execute(sock, msg, args, extra) {
    if (String(args[0] || '').toLowerCase() === 'list') {
      const mine = [...pending.values()].filter((p) => p.chat === extra.from);
      if (!mine.length) return extra.reply('⏰ No active reminders in this chat.');
      return extra.reply('⏰ *Active reminders*\n\n' + mine.map((p) => `• in ${Math.max(0, Math.round((p.at - Date.now()) / 60000))} min: ${p.text}`).join('\n'));
    }
    if (String(args[0] || '').toLowerCase() === 'cancel' || String(args[0] || '').toLowerCase() === 'clear') {
      let n = 0;
      for (const [id, p] of pending) if (p.chat === extra.from) { clearTimeout(p.timer); pending.delete(id); n++; }
      return extra.reply(n ? `🗑️ Cancelled ${n} reminder(s) in this chat.` : '⏰ No reminders to cancel.');
    }
    const delay = parseDelay(args[0]);
    const text = args.slice(1).join(' ').trim();
    if (!delay || !text) return extra.reply('⏰ Usage: `.remind <time> <what>`\n\nExamples:\n`.remind 10m drink water`\n`.remind 1h call mom`\n`.remind list`\n`.remind cancel`\n\nTime: 10s, 5m, 1h, 1d (max 7 days).');
    const id = ++seq;
    const at = Date.now() + delay;
    const timer = setTimeout(() => {
      pending.delete(id);
      const who = msg.key.participant || msg.key.remoteJid;
      sock.sendMessage(extra.from, { text: `⏰ *Reminder!*\n\n${text}\n\n_Set by @${String(who).split('@')[0]}_`, mentions: [who] }).catch(() => {});
    }, delay);
    if (timer.unref) timer.unref();
    pending.set(id, { timer, chat: extra.from, text, at });
    if (pending.size > 500) { const first = pending.keys().next().value; clearTimeout(pending.get(first).timer); pending.delete(first); }
    const mins = Math.round(delay / 60000);
    const label = delay < 60000 ? `${Math.round(delay / 1000)} second(s)` : mins < 60 ? `${mins} minute(s)` : `${(delay / 3600000).toFixed(1)} hour(s)`;
    return extra.reply(`⏰ *Reminder set* for ${label}:\n\n${text}`);
  },
};
