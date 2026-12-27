/** .invitebonus - owner: hand a bonus gift to someone's gift box. */
const contactBook = require('../../utils/contactBook');
const invites = require('../../utils/invites');

module.exports = {
  name: 'invitebonus', aliases: ['giveinvitegift', 'giftinviter'], category: 'ladybug', ownerOnly: true,
  description: 'Owner: add bonus coins/diamonds to a person\'s invite gift box', usage: '.invitebonus @user <coins> [diamonds]',
  async execute(sock, msg, args, extra) {
    if (!extra.isOwner) return extra.reply('Owner only.');
    const ctx = (msg.message?.extendedTextMessage || {}).contextInfo || {};
    const target = (ctx.mentionedJid || [])[0] || ctx.participant || '';
    const nums = args.filter((a) => /^\d+$/.test(a) && a.length < 10).map(Number);
    if (!target || !nums.length) return extra.reply('Use: *.invitebonus @user 1000 [diamonds]* (or reply to their message).');
    const n = contactBook.resolveNumber(target);
    const r = invites.addBonus(n, nums[0], nums[1] || 0);
    if (!r.ok) return extra.reply('Could not add the bonus.');
    const text = `🎁 *Bonus gift* from the Ntandomods team: +${nums[0].toLocaleString('en-US')} coins` + (nums[1] ? ` and +${nums[1]} 💎` : '') + ' in your gift box. Send *.claimgift* to collect!';
    try { await sock.sendMessage(n + '@s.whatsapp.net', { text }); } catch (_) {}
    return extra.reply(`Added to +${n}'s gift box (now ${r.pendingCoins} coins pending).`);
  },
};
