/** .badges - collectible badges earned by chatting and inviting. */
const unlocks = require('../../utils/unlocks');

module.exports = {
  name: 'badges', aliases: ['mybadges', 'lbbadges'], category: 'ladybug',
  description: 'Your Ladybug badges and the ones still to earn', usage: '.badges',
  async execute(sock, msg, args, extra) {
    const s = unlocks.statsOf(extra.sender);
    const have = new Set(unlocks.badgesOf(s).map((b) => b.id));
    const lines = unlocks.BADGES.map((b) => (have.has(b.id) ? `${b.icon} *${b.name}*` : `🔒 ${b.name}`));
    return extra.reply(['🏅 *Your badges* (' + have.size + '/' + unlocks.BADGES.length + ')', '', ...lines, '', 'Chat with me and bring friends to collect them all.'].join('\n'));
  },
};
