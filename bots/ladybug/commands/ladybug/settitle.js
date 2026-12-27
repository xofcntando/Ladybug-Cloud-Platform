/** .settitle - custom title on your Ladybug card (unlocked at 5 invites). */
const unlocks = require('../../utils/unlocks');

module.exports = {
  name: 'settitle', aliases: ['mytitle', 'lbtitle'], category: 'ladybug',
  description: 'Unlocked at 5 invites: set a custom title on your card', usage: '.settitle <text>',
  async execute(sock, msg, args, extra) {
    const locked = unlocks.gate('title', extra.sender);
    if (locked) return extra.reply(locked);
    if (!args.length) return extra.reply('Use: *.settitle Bug Whisperer*');
    const r = unlocks.setTitle(extra.sender, args.join(' '));
    return extra.reply(r.ok ? `🏷️ Title set: *${r.title}*\nSee it on *.ladybugcard*` : '⚠️ ' + r.error);
  },
};
