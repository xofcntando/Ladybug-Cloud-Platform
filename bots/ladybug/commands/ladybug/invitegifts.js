/** .invitegifts - the full invite reward table. */
const invites = require('../../utils/invites');
const f = (n) => Number(n || 0).toLocaleString('en-US');

module.exports = {
  name: 'invitegifts', aliases: ['invitereward', 'invitemilestones', 'invitegift'], category: 'ladybug',
  description: 'See what you earn for inviting friends', usage: '.invitegifts',
  async execute(sock, msg, args, extra) {
    const s = invites.settings();
    const rows = invites.MILESTONES.map((m) => `${m.icon} ${String(m.at).padStart(3)} invites - ${m.title}: ${f(m.coins)} coins` + (m.diamonds ? ` + ${m.diamonds} 💎` : ''));
    return extra.reply([
      '🎁 *Invite gifts*', '',
      `Every new friend: *${f(s.coins)} coins*` + (s.diamonds ? ` + ${s.diamonds} 💎` : ''),
      '', '*Milestone bonuses*', ...rows, '',
      `Daily limit: ${s.dailyCap || 'none'} invites per person`,
      'Get your code with *.invitebot*, collect with *.claimgift*. More perks open as you invite and chat: *.unlocks*',
      '', '_Gifts from the Ntandomods team._',
    ].join('\n'));
  },
};
