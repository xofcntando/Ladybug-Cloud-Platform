/** UUID v4 generator. Usage: .uuid [count] */
const crypto = require('crypto');
module.exports = {
  name: 'uuidgen', aliases: ['newid'], category: 'utility',
  description: 'Generate random UUIDs', usage: '.uuidgen [1-10]',
  async execute(sock, msg, args, extra) {
    const n = Math.max(1, Math.min(10, parseInt(args[0], 10) || 1));
    return extra.reply('🆔 *UUID*\n\n' + Array.from({ length: n }, () => crypto.randomUUID()).join('\n'));
  },
};
