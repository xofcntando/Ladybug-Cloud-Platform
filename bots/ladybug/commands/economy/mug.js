/** .mug @user - risky: 45% to steal 10-30% of their wallet (max 50,000), otherwise you pay a fine. Bank coins are safe. */
const crypto = require('crypto');
const { economy, f, mentionOf, wait } = require('../../utils/ecoPlus');
const COOLDOWN = 2 * 3600 * 1000, MIN_WALLET = 500, MAX_STEAL = 50000, MAX_FINE = 10000;

module.exports = {
  name: 'mug', aliases: ['pickpocket', 'robmember'], category: 'economy', groupOnly: true,
  description: 'Try to rob another member (risky, 2h cooldown). Keep coins in the bank to be safe.', usage: '.mug @user',
  async execute(sock, msg, args, extra) {
    const target = mentionOf(msg);
    if (!target) return extra.reply('Mention someone or reply to them: *.mug @user*');
    if (target === extra.sender) return extra.reply('❌ You cannot rob yourself.');
    const r = economy.withUsers(extra.from, [extra.sender, target], (me, them) => {
      if (me === them) return { err: 'self' };
      const left = (me.lastRob || 0) + COOLDOWN - Date.now();
      if (left > 0) return { err: 'wait', left };
      if (me.wallet < MIN_WALLET) return { err: 'poor' };
      if (them.wallet < MIN_WALLET) return { err: 'victimpoor' };
      me.lastRob = Date.now();
      if (crypto.randomInt(0, 100) < 45) {
        const amt = Math.min(MAX_STEAL, Math.floor(them.wallet * (crypto.randomInt(10, 31) / 100)));
        them.wallet -= amt; me.wallet += amt;
        return { win: true, amt };
      }
      const fine = Math.min(MAX_FINE, Math.floor(me.wallet * 0.15));
      me.wallet -= fine; them.wallet += fine;
      return { win: false, amt: fine };
    });
    const tag = '@' + String(target).split('@')[0].split(':')[0];
    const send = (text) => sock.sendMessage(extra.from, { text, mentions: [target] }, { quoted: msg });
    if (r.err === 'wait') return extra.reply(`🕵️ Lay low for *${wait(r.left)}* before your next heist.`);
    if (r.err === 'poor') return extra.reply(`❌ You need at least ${f(MIN_WALLET)} coins in your wallet to risk a heist.`);
    if (r.err === 'victimpoor') return send(`🤷 ${tag} has nothing worth stealing (under ${f(MIN_WALLET)} coins in the wallet).`);
    if (r.err) return extra.reply('❌ Could not do that.');
    return send(r.win ? `🕵️ *Heist success!* You grabbed ${f(r.amt)} coins from ${tag}.` : `🚨 *Caught!* You paid ${tag} a fine of ${f(r.amt)} coins.`);
  },
};
