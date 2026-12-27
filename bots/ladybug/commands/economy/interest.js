/** .interest - daily bank interest: 1% of your bank, max 5,000, bank must hold 1,000+. */
const { economy, f, wait } = require('../../utils/ecoPlus');
const DAY = 86400000, MIN_BANK = 1000, CAP = 5000;

module.exports = {
  name: 'interest', aliases: ['bankinterest', 'collectinterest'], category: 'economy',
  description: 'Collect daily interest on the coins in your bank', usage: '.interest',
  async execute(sock, msg, args, extra) {
    const r = economy.updateUser(extra.from, extra.sender, (u) => {
      if ((u.bank || 0) < MIN_BANK) return { err: 'low' };
      const left = (u.lastInterest || 0) + DAY - Date.now();
      if (left > 0) return { err: 'wait', left };
      const gain = Math.min(CAP, Math.floor(u.bank * 0.01));
      u.bank += gain; u.lastInterest = Date.now();
      return { gain };
    });
    if (r.err === 'low') return extra.reply(`🏦 Keep at least ${f(MIN_BANK)} coins in the bank to earn interest (*.dep <amount>*).`);
    if (r.err === 'wait') return extra.reply(`🏦 Interest already collected. Next in *${wait(r.left)}*.`);
    return extra.reply(`🏦 *Interest paid:* +${f(r.gain)} coins (1% of your bank, max ${f(CAP)})\nBank: ${f(r.user.bank)} coins`);
  },
};
