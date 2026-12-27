/** .sell <item|all> [qty] - sell shop items back for 60% of the price. */
const { economy, f, itemOf, SELL_RATE } = require('../../utils/ecoPlus');

module.exports = {
  name: 'sell', aliases: ['sellitem'], category: 'economy',
  description: 'Sell items from your inventory (60% of the shop price)', usage: '.sell <item|all> [qty]',
  async execute(sock, msg, args, extra) {
    const key = String(args[0] || '').toLowerCase();
    if (!key) return extra.reply('Use: *.sell pizza 2* or *.sell all*\nSee your items with *.inventory*.');
    const r = economy.updateUser(extra.from, extra.sender, (u) => {
      const inv = u.inventory || (u.inventory = {});
      const list = key === 'all' ? Object.keys(inv).filter((id) => inv[id] > 0).map((id) => [economy.SHOP.find((s) => s.id === id), inv[id]]).filter(([it]) => it) : null;
      let total = 0, sold = [];
      if (list) {
        if (!list.length) return { err: 'empty' };
        for (const [it, q] of list) { total += Math.floor(it.price * SELL_RATE) * q; sold.push(`${it.emoji} ${it.name.replace(/^\S+\s/, '')} x${q}`); inv[it.id] = 0; }
      } else {
        const it = itemOf(key);
        if (!it) return { err: 'item' };
        const have = inv[it.id] || 0;
        const want = Math.min(have, Math.max(1, Math.floor(Number(args[1])) || 1));
        if (!have) return { err: 'none', it };
        total = Math.floor(it.price * SELL_RATE) * want; sold.push(`${it.emoji} ${it.name.replace(/^\S+\s/, '')} x${want}`); inv[it.id] = have - want;
      }
      u.wallet += total;
      return { total, sold };
    });
    if (r.err === 'empty') return extra.reply('🎒 You have nothing to sell.');
    if (r.err === 'item') return extra.reply('❌ Unknown item. See *.shop* for the list.');
    if (r.err === 'none') return extra.reply(`❌ You do not own any ${r.it.name}.`);
    return extra.reply(`💸 *Sold* ${r.sold.join(', ')}\n+${f(r.total)} coins\nWallet: ${f(r.user.wallet)} coins`);
  },
};
