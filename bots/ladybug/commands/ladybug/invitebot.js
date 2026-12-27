/** .invitebot - your personal invite code and link; friends who join with it earn you gifts. */
const contactBook = require('../../utils/contactBook');
const invites = require('../../utils/invites');
const { MILESTONES } = invites;

module.exports = {
  name: 'invitebot', aliases: ['myinvite', 'invitecode', 'refer', 'referral'], category: 'ladybug',
  description: 'Get your invite code and link, earn gifts for every friend who joins', usage: '.invitebot',
  async execute(sock, msg, args, extra) {
    const reply = extra.reply;
    const s = invites.settings();
    if (!s.enabled) return reply('🎁 Invite gifts are switched off right now.');
    const n = contactBook.resolveNumber(extra.sender);
    contactBook.ensureSaved(sock, { sender: extra.sender, isGroup: extra.isGroup, pushName: extra.pushName });
    const code = invites.codeFor(n, extra.sender);
    const link = invites.linkFor(code);
    const st = invites.stats(n);
    const lines = [
      '🐞 *Invite friends, earn gifts*',
      '',
      `Your code: *${code}*`,
      link ? `Your link: ${link}` : '',
      '',
      `For every new friend who joins with your code you get *${s.coins.toLocaleString('en-US')} coins*` + (s.diamonds ? ` + ${s.diamonds} 💎` : '') + ', plus bonus gifts at milestones.',
      `Adding a new person to a group I am in counts too.`,
      '',
      `Invited so far: *${st.total}*` + (st.next ? `  |  Next gift at ${st.next.at} (${st.next.icon} ${st.next.title})` : '  |  Top rank reached!'),
      '',
      'Friends can also type: *.usecode ' + code + '*',
      '*.invitestats* your numbers  |  *.invitegifts* all rewards  |  *.claimgift* collect',
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
    return reply(lines.join('\n'));
  },
};
