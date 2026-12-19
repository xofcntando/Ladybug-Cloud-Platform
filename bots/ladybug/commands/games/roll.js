/**
 * Dice Roll - roll dice with NdM+K notation
 * Usage: .roll  |  .roll 2d6  |  .roll d20+3
 */
module.exports = {
  name: 'roll',
  aliases: ['dice', 'd6', 'rolldice'],
  category: 'games',
  description: 'Roll dice (e.g. 2d6, d20+3)',
  usage: '.roll [NdM[+K]]',
  async execute(sock, msg, args, extra) {
    const spec = String(args[0] || 'd6').toLowerCase().replace(/\s+/g, '');
    const m = spec.match(/^(\d*)d(\d+)([+-]\d+)?$/);
    if (!m) return extra.reply('🎲 Usage: `.roll`, `.roll 2d6`, `.roll d20+3`\n(1-20 dice, 2-1000 sides)');
    const count = Math.max(1, Math.min(20, Number(m[1]) || 1));
    const sides = Math.max(2, Math.min(1000, Number(m[2]) || 6));
    const mod = Number(m[3] || 0);
    const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
    const total = rolls.reduce((a, b) => a + b, 0) + mod;
    const modText = mod ? (mod > 0 ? ` + ${mod}` : ` - ${Math.abs(mod)}`) : '';
    return extra.reply(`🎲 *Roll ${count}d${sides}${modText}*\n\n[${rolls.join(', ')}]${modText}\n*Total: ${total}*`);
  },
};
