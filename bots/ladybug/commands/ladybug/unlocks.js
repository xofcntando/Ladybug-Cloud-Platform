/** .unlocks - every perk, what it needs and how far along you are. */
const unlocks = require('../../utils/unlocks');

module.exports = {
  name: 'unlocks', aliases: ['perks', 'unlockables', 'rewardsmap'], category: 'ladybug',
  description: 'See what you can unlock by using the bot and inviting friends', usage: '.unlocks',
  async execute(sock, msg, args, extra) {
    const s = unlocks.statsOf(extra.sender);
    const rows = unlocks.PERKS.map((p) => {
      const open = unlocks.isUnlocked(p, s);
      return open
        ? `✅ ${p.icon} *${p.name}*  -  ${p.cmd}\n     ${p.desc}`
        : `🔒 ${p.icon} *${p.name}*  -  ${p.cmd}\n     ${unlocks.progress(p, s)} ${unlocks.needText(p, s)}\n     ${p.desc}`;
    });
    return extra.reply(['🔓 *Ladybug unlocks*', `Invites: *${s.invites}*  |  Activity: *${s.msgs}* messages  |  Rank: *${unlocks.rankOf(s)}*`, '', ...rows, '', 'More friends: *.invitebot*  |  Your badges: *.badges*  |  Your card: *.ladybugcard*'].join('\n'));
  },
};
