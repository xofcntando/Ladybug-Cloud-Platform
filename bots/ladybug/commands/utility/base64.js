/** Base64 encode/decode. Usage: .base64 enc <text> | .base64 dec <text> */
module.exports = {
  name: 'base64', aliases: ['b64'], category: 'utility',
  description: 'Encode or decode Base64', usage: '.base64 enc|dec <text>',
  async execute(sock, msg, args, extra) {
    const mode = (args[0] || '').toLowerCase(); const text = args.slice(1).join(' ');
    if (!['enc', 'encode', 'dec', 'decode'].includes(mode) || !text) return extra.reply('🔤 Usage:\n`.base64 enc hello`\n`.base64 dec aGVsbG8=`');
    try {
      if (mode.startsWith('enc')) return extra.reply('🔤 *Encoded*\n\n' + Buffer.from(text, 'utf8').toString('base64'));
      if (!/^[A-Za-z0-9+/_-]+=*$/.test(text)) return extra.reply('❌ That is not valid Base64.');
      return extra.reply('🔤 *Decoded*\n\n' + Buffer.from(text, 'base64').toString('utf8'));
    } catch (e) { return extra.reply('❌ Could not convert that.'); }
  },
};
