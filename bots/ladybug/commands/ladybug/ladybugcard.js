/** .ladybugcard - your profile: rank, title, badges, invites, streak. */
const contactBook = require('../../utils/contactBook');
const unlocks = require('../../utils/unlocks');
const invites = require('../../utils/invites');

module.exports = {
  name: 'ladybugcard', aliases: ['lbcard', 'profilecard', 'mycard'], category: 'ladybug',
  description: 'Your Ladybug profile card', usage: '.ladybugcard',
  async execute(sock, msg, args, extra) {
    const s = unlocks.statsOf(extra.sender);
    const c = contactBook.get(s.number);
    const inv = invites.stats(s.number);
    const open = unlocks.PERKS.filter((p) => unlocks.isUnlocked(p, s)).length;
    const badges = unlocks.badgesOf(s).map((b) => b.icon).join(' ');
    return extra.reply([
      '🐞 *Ladybug card*', '',
      `Name: *${extra.pushName || (c && c.name) || '+' + s.number}*`,
      `Number: +${s.number}`,
      `Rank: *${unlocks.rankOf(s)}*` + (s.title ? `  |  Title: *${s.title}*` : ''),
      `Invited: *${s.invites}* friends` + (inv.code ? `  |  Code: ${inv.code}` : ''),
      `Activity: ${s.msgs} messages` + (s.streak ? `  |  Streak: ${s.streak} days 🔥` : ''),
      `Unlocks: ${open}/${unlocks.PERKS.length}`,
      `Badges: ${badges}`,
      c ? `With me since: ${new Date(c.firstSeen).toISOString().slice(0, 10)}` : '',
      '', (unlocks.isUnlocked(unlocks.perk('title'), s) ? 'Change your title: *.settitle <text>*' : 'Unlock a custom title at 5 invites.'),
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n'));
  },
};
