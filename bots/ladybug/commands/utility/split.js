/** Bill splitter. Usage: .split 120 4 10 */
module.exports = {
  name: 'split', aliases: ['billsplit', 'splitbill'], category: 'utility',
  description: 'Split a bill between people with optional tip', usage: '.split <total> <people> [tip%]',
  async execute(sock, msg, args, extra) {
    const total = parseFloat(args[0]), people = parseInt(args[1], 10), tip = parseFloat(args[2] || '0');
    if (!(total > 0) || !(people >= 1) || !(tip >= 0)) return extra.reply('💸 Usage: `.split 120 4 10` (total, people, tip %)');
    const withTip = total * (1 + tip / 100);
    return extra.reply(`💸 *Bill split*\n\nTotal: ${total.toFixed(2)}\nTip (${tip}%): ${(withTip - total).toFixed(2)}\nGrand total: ${withTip.toFixed(2)}\n\nEach of ${people}: *${(withTip / people).toFixed(2)}*`);
  },
};
