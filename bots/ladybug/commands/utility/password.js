/** Secure password generator. Usage: .password [length] [nosymbols] */
const crypto = require('crypto');
module.exports = {
  name: 'password', aliases: ['genpass', 'passgen'], category: 'utility',
  description: 'Generate a strong random password', usage: '.password [length 8-64] [nosymbols]',
  async execute(sock, msg, args, extra) {
    let len = parseInt(args.find((a) => /^\d+$/.test(a)), 10) || 16;
    len = Math.max(8, Math.min(64, len));
    const noSym = args.some((a) => /^no-?sym/i.test(a));
    const set = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789' + (noSym ? '' : '!@#$%^&*-_=+?');
    let out = ''; for (let i = 0; i < len; i++) out += set[crypto.randomInt(set.length)];
    return extra.reply(`🔐 *Password (${len})*\n\n\`${out}\`\n\nCopy it now. Never reuse it.`);
  },
};
