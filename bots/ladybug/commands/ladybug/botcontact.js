/** .botcontact - sends the bot's contact card so people can save the number. */
const contactBook = require('../../utils/contactBook');

module.exports = {
  name: 'botcontact', aliases: ['botcard', 'savebot', 'botnumber'], category: 'ladybug',
  description: 'Get the bot\'s contact card and save its number', usage: '.botcontact',
  async execute(sock, msg, args, extra) {
    const me = contactBook.saveSelf(sock) || contactBook.botInfo();
    if (!me) return extra.reply('I could not read my own number yet, try again in a moment.');
    const name = (me.name && me.name !== 'Ladybug' ? me.name : 'Ladybug Bot');
    await sock.sendMessage(extra.from, { contacts: { displayName: name, contacts: [{ vcard: contactBook.vcard(name, me.number) }] } }, { quoted: msg });
    return extra.reply(`📇 My number: *+${me.number}*\nTap the card above to save me, then invite friends with *.invitebot*.`);
  },
};
