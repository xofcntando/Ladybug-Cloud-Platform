/** .inventory - items, diamonds, wallet, bank and net worth. */
const { economy, f } = require('../../utils/ecoPlus');

module.exports = {
  name: 'inventory', aliases: ['inv', 'networth', 'wealth'], category: 'economy',
  description: 'Your items, diamonds and net worth', usage: '.inventory',
  async execute(sock, msg, args, extra) {
    const u = economy.getUserData(extra.from, extra.sender);
    const items = Object.entries(u.inventory || {}).filter(([, q]) => q > 0).map(([id, q]) => ({ it: economy.SHOP.find((s) => s.id === id), q })).filter((x) => x.it);
    const itemsValue = items.reduce((a, x) => a + Math.floor(x.it.price * 0.6) * x.q, 0);
    const worth = economy.totalWealth(u) + itemsValue + (u.diamonds || 0) * 8000;
    return extra.reply(['🎒 *Your inventory*', '',
      items.length ? items.map((x) => `${x.it.emoji} ${x.it.name.replace(/^\S+\s/, '')} x${x.q}`).join('\n') : 'No items yet. Browse *.shop*',
      '', `💰 Wallet: ${f(u.wallet)}`, `🏦 Bank: ${f(u.bank)}`, `💎 Diamonds: ${f(u.diamonds)}`,
      `📈 Net worth: *${f(worth)}* coins`, '', '*.sell* items back  |  *.exchange* diamonds  |  *.interest* bank bonus'].join('\n'));
  },
};
