/** .invitestats - how many people you invited and what you have earned. */
const contactBook = require('../../utils/contactBook');
const invites = require('../../utils/invites');
const f = (n) => Number(n || 0).toLocaleString('en-US');

module.exports = {
  name: 'invitestats', aliases: ['myinvites', 'invites', 'invitecount'], category: 'ladybug',
  description: 'Your invite count, earnings and next milestone', usage: '.invitestats',
  async execute(sock, msg, args, extra) {
    const n = contactBook.resolveNumber(extra.sender);
    const st = invites.stats(n);
    if (!st.code) return extra.reply('You have no invite code yet. Send *.invitebot* to get one.');
    const lines = [
      '📊 *Your invites*', '',
      `Code: *${st.code}*`,
      `People invited: *${st.total}*`,
      `Earned in total: ${f(st.earned)} coins` + (st.earnedDiamonds ? ` + ${st.earnedDiamonds} 💎` : ''),
      `Waiting in your gift box: *${f(st.pendingCoins)} coins*` + (st.pendingDiamonds ? ` + ${st.pendingDiamonds} 💎` : '') + (st.pendingCoins || st.pendingDiamonds ? '  (send *.claimgift*)' : ''),
      st.next ? `Next milestone: ${st.next.icon} ${st.next.title} at ${st.next.at} invites (${st.next.at - st.total} to go)` : 'Top milestone reached, legend!',
    ];
    if (st.recent.length) lines.push('', '*Latest joiners*', ...st.recent.map((r) => `- +${r.n} (${r.via === 'group' ? 'added to a group' : 'code'})`));
    if (st.invitedBy) lines.push('', `You joined through +${st.invitedBy}`);
    return extra.reply(lines.join('\n'));
  },
};
