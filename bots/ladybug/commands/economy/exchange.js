/** .exchange buy|sell <diamonds> - trade coins and diamonds. */
const { economy, f, DIAMOND_BUY, DIAMOND_SELL } = require('../../utils/ecoPlus');

module.exports = {
  name: 'exchange', aliases: ['diamondshop', 'swap'], category: 'economy',
  description: 'Buy diamonds with coins or sell diamonds for coins', usage: '.exchange buy|sell <diamonds>',
  async execute(sock, msg, args, extra) {
    const mode = String(args[0] || '').toLowerCase();
    const n = Math.floor(Number(args[1]));
    if (!['buy', 'sell'].includes(mode) || !(n >= 1) || n > 1e6) {
      return extra.reply(`💎 *Diamond exchange*\nBuy: ${f(DIAMOND_BUY)} coins each\nSell: ${f(DIAMOND_SELL)} coins each\n\nUse: *.exchange buy 2* or *.exchange sell 1*`);
    }
    const r = economy.updateUser(extra.from, extra.sender, (u) => {
      u.diamonds = Number(u.diamonds) || 0;
      if (mode === 'buy') {
        const cost = n * DIAMOND_BUY;
        if (u.wallet < cost) return { err: `You need ${f(cost)} coins in your wallet (you have ${f(u.wallet)}).` };
        u.wallet -= cost; u.diamonds += n; return { text: `Bought ${n} 💎 for ${f(cost)} coins.` };
      }
      if (u.diamonds < n) return { err: `You only have ${u.diamonds} 💎.` };
      const gain = n * DIAMOND_SELL;
      u.diamonds -= n; u.wallet += gain; return { text: `Sold ${n} 💎 for ${f(gain)} coins.` };
    });
    if (r.err) return extra.reply('❌ ' + r.err);
    return extra.reply(`💎 ${r.text}\nWallet: ${f(r.user.wallet)} coins  |  Diamonds: ${f(r.user.diamonds)}`);
  },
};
