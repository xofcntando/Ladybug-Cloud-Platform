/** Time in any timezone. Usage: .worldtime Africa/Harare | .worldtime London */
const ALIAS = { london: 'Europe/London', harare: 'Africa/Harare', johannesburg: 'Africa/Johannesburg', lagos: 'Africa/Lagos', nairobi: 'Africa/Nairobi', dubai: 'Asia/Dubai', mumbai: 'Asia/Kolkata', delhi: 'Asia/Kolkata', tokyo: 'Asia/Tokyo', sydney: 'Australia/Sydney', paris: 'Europe/Paris', berlin: 'Europe/Berlin', newyork: 'America/New_York', ny: 'America/New_York', la: 'America/Los_Angeles', chicago: 'America/Chicago', saopaulo: 'America/Sao_Paulo', utc: 'UTC' };
module.exports = {
  name: 'worldtime', aliases: ['time', 'tz', 'timein'], category: 'utility',
  description: 'Current time in any city or timezone', usage: '.worldtime <city | Area/City>',
  async execute(sock, msg, args, extra) {
    const q = args.join('').toLowerCase().replace(/[^a-z/_]/g, '');
    if (!q) return extra.reply('🕒 Usage: `.worldtime london` or `.worldtime Africa/Harare`');
    const zone = ALIAS[q] || args.join('_');
    try {
      const f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'full', timeStyle: 'medium' });
      return extra.reply(`🕒 *${zone}*\n\n${f.format(new Date())}`);
    } catch (e) { return extra.reply('❌ Unknown place. Try a city like `london` or a zone like `Africa/Harare`.'); }
  },
};
