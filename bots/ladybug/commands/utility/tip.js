/**
 * Tip Calculator - split a bill with tip
 * Usage: .tip 50 10 2   (bill, tip %, people)
 */
module.exports = {
  name: 'tip',
  aliases: ['tipcalc', 'splitbill'],
  category: 'utility',
  description: 'Calculate a tip and split a bill',
  usage: '.tip <bill> [tip %] [people]',
  async execute(sock, msg, args, extra) {
    const bill = Number(args[0]);
    if (!isFinite(bill) || bill <= 0) return extra.reply('💵 Usage: `.tip <bill> [tip %] [people]`\nExample: `.tip 50 10 2`');
    const pct = args[1] !== undefined && isFinite(Number(args[1])) ? Number(args[1]) : 10;
    const people = args[2] !== undefined && Number(args[2]) >= 1 ? Math.floor(Number(args[2])) : 1;
    const tip = bill * pct / 100;
    const total = bill + tip;
    return extra.reply(`💵 *Tip calculator*\n\nBill: ${bill.toFixed(2)}\nTip (${pct}%): ${tip.toFixed(2)}\nTotal: *${total.toFixed(2)}*\nSplit between ${people}: *${(total / people).toFixed(2)} each*`);
  },
};
