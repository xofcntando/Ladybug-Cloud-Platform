/** .invitetop - the best inviters. */
const invites = require('../../utils/invites');

module.exports = {
  name: 'invitetop', aliases: ['topinviters', 'invitelb'], category: 'ladybug',
  description: 'Leaderboard of people who invited the most friends', usage: '.invitetop',
  async execute(sock, msg, args, extra) {
    const list = invites.top(10);
    if (!list.length) return extra.reply('No invites yet. Be the first: *.invitebot*');
    const medal = ['🥇', '🥈', '🥉'];
    const mentions = list.map((u) => u.number + '@s.whatsapp.net');
    const text = '🏆 *Top inviters*\n\n' + list.map((u, i) => `${medal[i] || (i + 1) + '.'} @${u.number} - ${u.total} invited`).join('\n');
    return sock.sendMessage(extra.from, { text, mentions }, { quoted: msg });
  },
};
