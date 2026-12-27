/** .usecode LB-XXXXXX - tell the bot who invited you (new users only). */
const contactBook = require('../../utils/contactBook');
const invites = require('../../utils/invites');
const flow = require('../../utils/inviteFlow');

module.exports = {
  name: 'usecode', aliases: ['joincode', 'invitedby', 'redeemcode'], category: 'ladybug',
  description: 'Enter the invite code of the friend who brought you', usage: '.usecode LB-XXXXXX',
  async execute(sock, msg, args, extra) {
    const reply = extra.reply;
    const code = invites.extractCode(args.join(' '));
    if (!code) return reply('Send the code like this: *.usecode LB-ABC123*\nYour friend can get theirs with *.invitebot*.');
    contactBook.ensureSaved(sock, { sender: extra.sender, isGroup: extra.isGroup, pushName: extra.pushName });
    const invitee = contactBook.resolveNumber(extra.sender);
    const r = invites.redeemCode(invitee, code);
    if (!r.ok) return reply('⚠️ ' + (invites.REASONS[r.reason] || 'That code could not be used.'));
    await reply('👋 *Welcome to Ladybug!*\nCode accepted, your friend just earned a gift from the Ntandomods team. Send *.menu* to explore, and *.invitebot* for your own code.');
    await flow.announce(sock, r, extra.pushName || '');
  },
};
