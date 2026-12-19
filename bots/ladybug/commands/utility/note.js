/**
 * Notes - quick personal notes stored on the bot
 * Usage: .note add shopping | milk, eggs
 *        .note list
 *        .note del <id>
 */
const fs = require('fs');
const path = require('path');
const DB_DIR = process.env.BOT_DATA_DIR || path.join(__dirname, '..', '..', 'database');
const FILE = path.join(DB_DIR, 'notes.json');

function load() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch (_) { return {}; } }
function save(data) { try { fs.mkdirSync(DB_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); return true; } catch (_) { return false; } }
const keyOf = (extra, msg) => String(extra.sender || msg.key.participant || msg.key.remoteJid || '').split('@')[0];

module.exports = {
  name: 'note',
  aliases: ['notes', 'memo'],
  category: 'utility',
  description: 'Save, list and delete personal notes',
  usage: '.note add <text> | .note list | .note del <id>',
  async execute(sock, msg, args, extra) {
    const sub = String(args[0] || '').toLowerCase();
    const key = keyOf(extra, msg);
    const db = load();
    const list = db[key] || [];
    if (sub === 'add' || sub === 'save' || sub === 'new') {
      const text = args.slice(1).join(' ').trim();
      if (!text) return extra.reply('📝 Usage: `.note add <text>`');
      const id = (list.length ? Math.max(...list.map((n) => n.id)) : 0) + 1;
      list.push({ id, text: text.slice(0, 500), at: Date.now() });
      db[key] = list.slice(-100);
      if (!save(db)) return extra.reply('❌ Could not save the note.');
      return extra.reply(`📝 *Note #${id} saved.*\n\n${text}`);
    }
    if (sub === 'del' || sub === 'delete' || sub === 'remove') {
      const id = Number(args[1]);
      const next = list.filter((n) => n.id !== id);
      if (next.length === list.length) return extra.reply('❌ Note not found. Use `.note list` to see ids.');
      db[key] = next;
      save(db);
      return extra.reply(`🗑️ Note #${id} deleted.`);
    }
    if (!sub || sub === 'list' || sub === 'all') {
      if (!list.length) return extra.reply('📝 No notes yet. Add one: `.note add shopping | milk, eggs`');
      return extra.reply('📝 *Your notes*\n\n' + list.map((n) => `*#${n.id}* ${n.text}`).join('\n') + '\n\nDelete: `.note del <id>`');
    }
    // .note <text> shorthand
    const text = args.join(' ').trim();
    const id = (list.length ? Math.max(...list.map((n) => n.id)) : 0) + 1;
    list.push({ id, text: text.slice(0, 500), at: Date.now() });
    db[key] = list.slice(-100);
    if (!save(db)) return extra.reply('❌ Could not save the note.');
    return extra.reply(`📝 *Note #${id} saved.*\n\n${text}`);
  },
};
