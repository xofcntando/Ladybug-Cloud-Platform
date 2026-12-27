/** .slots <bet> - three reels. Two alike returns 1.2x, three alike 5x to 30x. */
const crypto = require('crypto');
const { economy, f, parseAmount } = require('../../utils/ecoPlus');
const REELS = [['🍒', 5], ['🍋', 8], ['🔔', 10], ['⭐', 15], ['💎', 25], ['7️⃣', 30]];
const MIN = 10, MAX = 100000;

module.exports = {
  name: 'slots', aliases: ['slot', 'spinslots'], category: 'economy',
  description: 'Play the slot machine', usage: '.slots <bet|all>',
  async execute(sock, msg, args, extra) {
    const w = economy.getUserData(extra.from, extra.sender).wallet;
    const bet = parseAmount(args[0], Math.min(w, MAX));
    if (!bet || bet < MIN || bet > MAX) return extra.reply(`🎰 Bet between ${f(MIN)} and ${f(MAX)} coins: *.slots 100*`);
    const pick = () => REELS[crypto.randomInt(0, REELS.length)];
    const r = economy.updateUser(extra.from, extra.sender, (u) => {
      if (u.wallet < bet) return { err: true };
      const a = [pick(), pick(), pick()];
      const same = a[0][0] === a[1][0] && a[1][0] === a[2][0];
      const two = !same && (a[0][0] === a[1][0] || a[1][0] === a[2][0] || a[0][0] === a[2][0]);
      const payout = same ? bet * a[0][1] : two ? Math.floor(bet * 1.2) : 0;
      u.wallet += payout - bet;
      return { a, same, payout };
    });
    if (r.err) return extra.reply(`❌ You only have ${f(w)} coins in your wallet.`);
    const line = `🎰 | ${r.a.map((x) => x[0]).join(' | ')} |`;
    const out = r.same ? `🎉 *JACKPOT x${r.a[0][1]}!* +${f(r.payout - bet)} coins` : r.payout ? `✨ Two alike, +${f(r.payout - bet)} coins` : `💀 No luck, -${f(bet)} coins`;
    return extra.reply(`${line}\n${out}\nWallet: ${f(r.user.wallet)} coins`);
  },
};
