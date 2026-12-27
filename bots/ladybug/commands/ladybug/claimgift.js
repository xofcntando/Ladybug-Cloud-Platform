/** .claimgift - collect the coins and diamonds you earned from invites. */
const contactBook = require('../../utils/contactBook');
const economy = require('../../utils/economy');
const flow = require('../../utils/inviteFlow');
const invites = require('../../utils/invites');
const f = (n) => Number(n || 0).toLocaleString('en-US');

module.exports = {
  name: 'claimgift', aliases: ['claiminvite', 'claimrewards', 'collectgift'], category: 'ladybug',
  description: 'Collect your pending invite gifts into this chat\'s wallet', usage: '.claimgift',
  async execute(sock, msg, args, extra) {
    const n = contactBook.resolveNumber(extra.sender);
    const st = invites.stats(n);
    if (!st.pendingCoins && !st.pendingDiamonds) return extra.reply('🎁 Your gift box is empty. Invite friends with *.invitebot* to fill it.');
    try {
      const g = flow.payout(economy, extra.from, extra.sender, n);
      const w = economy.getUserData(extra.from, extra.sender);
      return extra.reply(`🎁 *Gift collected!*\n+${f(g.coins)} coins` + (g.diamonds ? ` and +${g.diamonds} 💎` : '') + `\nWallet here: ${f(w.wallet)} coins\n\n_A thank-you from the Ntandomods team for spreading Ladybug._`);
    } catch (e) {
      return extra.reply('Could not pay your gift right now, nothing was lost. Try again in a minute.');
    }
  },
};
