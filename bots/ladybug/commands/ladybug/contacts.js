/** .contacts - owner: check the saved-number book, export it as a .vcf. */
const contactBook = require('../../utils/contactBook');

module.exports = {
  name: 'contacts', aliases: ['savedcontacts', 'contactbook'], category: 'ladybug', ownerOnly: true,
  description: 'Owner: saved numbers (bot + users). .contacts | check <number> | export', usage: '.contacts [check <number>|export]',
  async execute(sock, msg, args, extra) {
    if (!extra.isOwner) return extra.reply('Owner only.');
    const sub = String(args[0] || '').toLowerCase();
    if (sub === 'check') {
      const n = contactBook.digits(args[1]);
      const u = n && contactBook.get(n);
      return extra.reply(u ? `✅ +${n} is saved\nName: ${u.name || '-'}\nFirst seen: ${new Date(u.firstSeen).toISOString().slice(0, 16).replace('T', ' ')} UTC\nMessages: ${u.msgs} (DM ${u.chats.dm}, groups ${u.chats.group})` : `❌ +${n || '?'} is not saved yet.`);
    }
    if (sub === 'export') {
      const body = contactBook.exportVcf();
      if (!body.trim()) return extra.reply('No phone numbers saved yet.');
      await sock.sendMessage(extra.from, { document: Buffer.from(body, 'utf8'), mimetype: 'text/vcard', fileName: 'ladybug-contacts.vcf', caption: `📇 ${contactBook.count()} saved contacts` }, { quoted: msg });
      return;
    }
    const me = contactBook.botInfo();
    const users = contactBook.all();
    const lidOnly = users.filter((u) => u.lidOnly).length;
    return extra.reply(['📇 *Contact book*', '', `Bot number: ${me ? '+' + me.number + ' (saved)' : 'not saved yet'}`, `Saved people: *${users.length}*` + (lidOnly ? ` (${lidOnly} known only by WhatsApp ID)` : ''), `Disk writes: ${contactBook.stats.saves}, failures: ${contactBook.stats.failures}`, '', '*.contacts check <number>*  |  *.contacts export*'].join('\n'));
  },
};
