/**
 * World Clock - current time in cities/timezones
 * Usage: .clock  |  .clock Africa/Harare  |  .clock New York
 */
const ZONES = {
  'harare': 'Africa/Harare', 'nairobi': 'Africa/Nairobi', 'lagos': 'Africa/Lagos', 'johannesburg': 'Africa/Johannesburg', 'cairo': 'Africa/Cairo', 'accra': 'Africa/Accra', 'cape town': 'Africa/Johannesburg', 'kinshasa': 'Africa/Kinshasa',
  'london': 'Europe/London', 'paris': 'Europe/Paris', 'berlin': 'Europe/Berlin', 'madrid': 'Europe/Madrid', 'rome': 'Europe/Rome', 'amsterdam': 'Europe/Amsterdam', 'moscow': 'Europe/Moscow', 'istanbul': 'Europe/Istanbul', 'athens': 'Europe/Athens', 'stockholm': 'Europe/Stockholm', 'lisbon': 'Europe/Lisbon', 'dubai': 'Asia/Dubai',
  'new york': 'America/New_York', 'los angeles': 'America/Los_Angeles', 'chicago': 'America/Chicago', 'toronto': 'America/Toronto', 'mexico city': 'America/Mexico_City', 'sao paulo': 'America/Sao_Paulo', 'buenos aires': 'America/Argentina/Buenos_Aires', 'vancouver': 'America/Vancouver',
  'delhi': 'Asia/Kolkata', 'mumbai': 'Asia/Kolkata', 'india': 'Asia/Kolkata', 'karachi': 'Asia/Karachi', 'dhaka': 'Asia/Dhaka', 'bangkok': 'Asia/Bangkok', 'singapore': 'Asia/Singapore', 'hong kong': 'Asia/Hong_Kong', 'shanghai': 'Asia/Shanghai', 'beijing': 'Asia/Shanghai', 'tokyo': 'Asia/Tokyo', 'seoul': 'Asia/Seoul', 'jakarta': 'Asia/Jakarta', 'manila': 'Asia/Manila', 'dubai uae': 'Asia/Dubai', 'riyadh': 'Asia/Riyadh', 'jeddah': 'Asia/Riyadh',
  'sydney': 'Australia/Sydney', 'melbourne': 'Australia/Melbourne', 'perth': 'Australia/Perth', 'auckland': 'Pacific/Auckland', 'fiji': 'Pacific/Fiji',
};
const DEFAULT = ['Africa/Harare', 'Europe/London', 'Asia/Dubai', 'Asia/Tokyo', 'America/New_York', 'Australia/Sydney'];

function timeIn(zone, date = new Date()) {
  try {
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
    const day = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }).format(date);
    return `${time} (${day})`;
  } catch (_) { return null; }
}

module.exports = {
  name: 'clock',
  aliases: ['worldclock', 'timezone', 'whattime'],
  category: 'utility',
  description: 'Show the current time in world timezones',
  usage: '.clock [city or Area/City]',
  async execute(sock, msg, args, extra) {
    const query = args.join(' ').trim();
    if (!query) {
      const lines = DEFAULT.map((z) => `🕒 *${z.split('/').pop().replace(/_/g, ' ')}*: ${timeIn(z)}`);
      return extra.reply(`🌍 *World clock*\n\n${lines.join('\n')}\n\nUse \`.clock <city>\` or \`.clock Area/City\`.`);
    }
    const zone = ZONES[query.toLowerCase()] || (Intl.supportedValuesOf && Intl.supportedValuesOf('timeZone').includes(query) ? query : null);
    if (!zone) return extra.reply(`❌ Unknown timezone *${query}*. Try a city like \`New York\`, \`Harare\`, \`Tokyo\`, or \`Area/City\` like \`Europe/Paris\`.`);
    const t = timeIn(zone);
    if (!t) return extra.reply(`❌ Could not read timezone *${zone}*.`);
    return extra.reply(`🕒 *${zone.replace(/_/g, ' ')}*\n\n${t}`);
  },
};
