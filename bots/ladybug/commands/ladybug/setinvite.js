/** .setinvite - owner: tune the invite gifts. */
const invites = require('../../utils/invites');

module.exports = {
  name: 'setinvite', aliases: ['invitesettings'], category: 'ladybug', ownerOnly: true,
  description: 'Owner: set invite coins, diamonds, daily cap, group-add rewards, on/off', usage: '.setinvite coins 500 | diamonds 1 | cap 20 | groups on|off | on|off',
  async execute(sock, msg, args, extra) {
    if (!extra.isOwner) return extra.reply('Owner only.');
    const [k, v] = [String(args[0] || '').toLowerCase(), String(args[1] || '').toLowerCase()];
    const flag = (x) => ['on', 'true', 'yes', '1'].includes(x);
    let r = null;
    if (k === 'on' || k === 'off') r = invites.setSetting('enabled', k === 'on');
    else if (k === 'coins' || k === 'diamonds') r = invites.setSetting(k, v);
    else if (k === 'cap') r = invites.setSetting('dailyCap', v);
    else if (k === 'groups') r = invites.setSetting('groupAdds', flag(v));
    if (r && !r.ok) return extra.reply('⚠️ ' + (r.error || 'Could not save.'));
    const s = (r && r.settings) || invites.settings();
    return extra.reply(`🎁 *Invite gift settings*\nStatus: ${s.enabled ? 'on' : 'off'}\nCoins per invite: ${s.coins}\nDiamonds per invite: ${s.diamonds}\nDaily cap per inviter: ${s.dailyCap || 'none'}\nGroup adds count: ${s.groupAdds ? 'yes' : 'no'}\n\nChange: .setinvite coins 500 | diamonds 1 | cap 20 | groups on|off | on|off`);
  },
};
