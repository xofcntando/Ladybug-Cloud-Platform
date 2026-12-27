/** .checkin - daily check-in streak (unlocked by chatting with the bot). */
const economy = require('../../utils/economy');
const flow = require('../../utils/inviteFlow');
const unlocks = require('../../utils/unlocks');
const f = (n) => Number(n || 0).toLocaleString('en-US');

module.exports = {
  name: 'checkin', aliases: ['streak', 'lbcheckin'], category: 'ladybug',
  description: 'Unlocked at 20 messages: daily check-in, the streak grows your coins', usage: '.checkin',
  async execute(sock, msg, args, extra) {
    const locked = unlocks.gate('checkin', extra.sender);
    if (locked) return extra.reply(locked);
    const r = unlocks.checkin(extra.sender);
    if (r.already) return extra.reply(`📅 You already checked in today. Streak: *${r.streak}* days 🔥\nCome back tomorrow to keep it going.`);
    try { flow.pay(economy, extra.from, extra.sender, r); }
    catch (e) { return extra.reply('Could not pay your check-in right now. Try again in a minute.'); }
    const next = 7 - (r.streak % 7);
    return extra.reply(`📅 *Checked in!* Streak: *${r.streak}* days 🔥` + (r.best > r.streak ? `  (best ${r.best})` : '') + `\n+${f(r.coins)} coins` + (r.diamonds ? ` and +${r.diamonds} 💎` : '') + (r.bonus ? '\n🎉 7-day bonus!' : `\nBonus in ${next} day${next === 1 ? '' : 's'}.`) + '\n\nMiss a day and the streak restarts.');
  },
};
