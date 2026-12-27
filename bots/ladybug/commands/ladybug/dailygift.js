const { makePerk } = require('../../utils/perkCmd');
const unlocks = require('../../utils/unlocks');
module.exports = makePerk({ name: 'dailygift', aliases: ['inviterdaily', 'lbdaily'], perkId: 'daily', key: 'daily', cooldownMs: unlocks.DAY, title: 'Inviter Daily Gift', icon: '🎁',
  description: 'Unlocked at 3 invites: a daily gift that grows with every friend you bring', roll: (s) => unlocks.dailyGift(s.invites),
  line: (p, s) => `You have brought *${s.invites}* friends, so today's gift is bigger.` });
