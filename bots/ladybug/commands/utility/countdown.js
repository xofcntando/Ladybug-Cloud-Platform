/** Countdown to a date. Usage: .countdown 2027-01-01 */
module.exports = {
  name: 'countdown', aliases: ['daysuntil', 'until'], category: 'utility',
  description: 'How long until a date', usage: '.countdown <YYYY-MM-DD> [HH:MM]',
  async execute(sock, msg, args, extra) {
    const m = String(args[0] || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return extra.reply('⏳ Usage: `.countdown 2027-01-01` or `.countdown 2027-01-01 18:30`');
    const t = (args[1] || '00:00').split(':').map(Number);
    const target = new Date(+m[1], +m[2] - 1, +m[3], t[0] || 0, t[1] || 0);
    if (isNaN(target)) return extra.reply('❌ That date is not valid.');
    const diff = target - Date.now(); const abs = Math.abs(diff);
    const d = Math.floor(abs / 864e5), h = Math.floor(abs / 36e5) % 24, mi = Math.floor(abs / 6e4) % 60;
    return extra.reply(`⏳ *${args[0]}${args[1] ? ' ' + args[1] : ''}*\n\n${diff >= 0 ? 'In' : 'Passed'}: *${d}d ${h}h ${mi}m*${diff >= 0 ? '' : ' ago'}`);
  },
};
