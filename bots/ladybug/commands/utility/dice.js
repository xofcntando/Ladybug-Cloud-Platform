/** Dice and coin. Usage: .dice [NdM] | .flip */
const crypto = require('crypto');
module.exports = {
  name: 'dice', aliases: ['roll', 'flip', 'coin'], category: 'utility',
  description: 'Roll dice (2d6, d20) or flip a coin', usage: '.dice 2d6  |  .flip',
  async execute(sock, msg, args, extra) {
    const used = String(extra.commandName || extra.command || '').toLowerCase();
    if (['flip', 'coin'].includes(used) || /^(heads|tails|flip|coin)$/i.test(args[0] || '')) {
      return extra.reply('🪙 *' + (crypto.randomInt(2) ? 'Heads' : 'Tails') + '*');
    }
    const m = String(args[0] || '1d6').toLowerCase().match(/^(\d{0,2})d(\d{1,4})$/);
    if (!m) return extra.reply('🎲 Usage: `.dice 2d6`, `.dice d20`, `.flip`');
    const n = Math.max(1, Math.min(20, parseInt(m[1] || '1', 10))), s = Math.max(2, parseInt(m[2], 10));
    const rolls = Array.from({ length: n }, () => crypto.randomInt(s) + 1);
    return extra.reply(`🎲 *${n}d${s}*\n\nRolls: ${rolls.join(', ')}\nTotal: *${rolls.reduce((a, b) => a + b, 0)}*`);
  },
};
