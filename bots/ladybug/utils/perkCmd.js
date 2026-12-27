/** Factory for "unlocked reward" commands: gate -> cooldown -> prize -> pay into this chat's wallet. */
const economy = require('./economy');
const contactBook = require('./contactBook');
const flow = require('./inviteFlow');
const unlocks = require('./unlocks');
const invites = require('./invites');
const f = (n) => Number(n || 0).toLocaleString('en-US');

/**
 * o: { name, aliases, perkId, key, cooldownMs, title, icon, roll(stats) -> {coins, diamonds}, line(prize, stats) -> string }
 */
function makePerk(o) {
  return {
    name: o.name, aliases: o.aliases || [], category: 'ladybug',
    description: o.description, usage: '.' + o.name,
    async execute(sock, msg, args, extra) {
      const locked = unlocks.gate(o.perkId, extra.sender);
      if (locked) return extra.reply(locked);
      const left = unlocks.cooldownLeft(extra.sender, o.key, o.cooldownMs);
      if (left) return extra.reply(`${o.icon} Come back in *${unlocks.fmtLeft(left)}* for your next ${o.title}.`);
      const st = unlocks.statsOf(extra.sender);
      const prize = o.roll(st);
      try { flow.pay(economy, extra.from, extra.sender, prize); }
      catch (e) { return extra.reply('Could not pay that out right now, nothing was used. Try again in a minute.'); }
      unlocks.startCooldown(extra.sender, o.key);
      const w = economy.getUserData(extra.from, extra.sender);
      return extra.reply(`${o.icon} *${o.title}*\n${o.line(prize, st)}\n\n+${f(prize.coins)} coins` + (prize.diamonds ? ` and +${prize.diamonds} 💎` : '') + `\nWallet here: ${f(w.wallet)} coins\n\n_Unlocked with your invites and activity. A gift from the Ntandomods team._`);
    },
  };
}
module.exports = { makePerk };
