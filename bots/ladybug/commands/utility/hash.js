/**
 * Hash - md5 / sha1 / sha256 of any text
 * Usage: .hash hello  |  .hash sha256 hello
 */
const crypto = require('crypto');

module.exports = {
  name: 'hash',
  aliases: ['checksum', 'digest'],
  category: 'utility',
  description: 'Hash text with MD5, SHA1 or SHA256',
  usage: '.hash [md5|sha1|sha256] <text>',
  async execute(sock, msg, args, extra) {
    const algos = ['md5', 'sha1', 'sha256'];
    let algo = algos[0];
    let text = args.join(' ');
    if (algos.includes(String(args[0] || '').toLowerCase())) { algo = args[0].toLowerCase(); text = args.slice(1).join(' '); }
    if (!text.trim()) return extra.reply('🔐 Usage: `.hash [md5|sha1|sha256] <text>`\nExample: `.hash sha256 ladybug`');
    const lines = algos.map((a) => `*${a.toUpperCase()}*: \`${crypto.createHash(a).update(text).digest('hex')}\``);
    return extra.reply(`🔐 *Hashes of:* ${text.slice(0, 80)}\n\n${lines.join('\n')}`);
  },
};
