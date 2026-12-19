/**
 * Date Calculator - age from birthdate, or days between two dates
 * Usage: .age 2000-05-14   |   .age 2026-01-01 2026-12-31
 */
function parseDate(s) {
  const m = String(s || '').match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d;
}

module.exports = {
  name: 'age',
  aliases: ['datecalc', 'daysbetween', 'howold'],
  category: 'utility',
  description: 'Calculate age or days between two dates',
  usage: '.age <YYYY-MM-DD>  |  .age <from> <to>',
  async execute(sock, msg, args, extra) {
    if (!args[0]) return extra.reply('📅 Usage:\n`.age 2000-05-14` — age today\n`.age 2026-01-01 2026-12-31` — days between');
    const a = parseDate(args[0]);
    if (!a) return extra.reply('❌ Use date format YYYY-MM-DD, e.g. `.age 2000-05-14`');
    if (args[1]) {
      const b = parseDate(args[1]);
      if (!b) return extra.reply('❌ Second date must be YYYY-MM-DD.');
      const days = Math.round(Math.abs(b - a) / 86400000);
      return extra.reply(`📅 *Between ${args[0]} and ${args[1]}*\n\n*${days}* day(s) · ${(days / 7).toFixed(1)} weeks · ${(days / 365.25).toFixed(2)} years`);
    }
    const now = new Date();
    if (a > now) return extra.reply(`📅 ${args[0]} is in the future (${Math.ceil((a - now) / 86400000)} day(s) from now).`);
    let years = now.getFullYear() - a.getFullYear();
    let months = now.getMonth() - a.getMonth();
    let days = now.getDate() - a.getDate();
    if (days < 0) { months--; days += new Date(now.getFullYear(), now.getMonth(), 0).getDate(); }
    if (months < 0) { years--; months += 12; }
    const totalDays = Math.floor((now - a) / 86400000);
    const next = new Date(now.getFullYear(), a.getMonth(), a.getDate());
    if (next < now) next.setFullYear(next.getFullYear() + 1);
    const toNext = Math.ceil((next - now) / 86400000);
    return extra.reply(`📅 *Born ${args[0]}*\n\nAge: *${years} year(s), ${months} month(s), ${days} day(s)*\nTotal days: ${totalDays}\nNext birthday in: ${toNext} day(s)`);
  },
};
