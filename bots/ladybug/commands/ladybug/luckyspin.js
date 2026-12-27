const { makePerk } = require('../../utils/perkCmd');
const unlocks = require('../../utils/unlocks');
module.exports = makePerk({ name: 'luckyspin', aliases: ['lbspin', 'freespin'], perkId: 'spin', key: 'spin', cooldownMs: unlocks.DAY, title: 'Lucky Spin', icon: '🎰',
  description: 'Unlocked at 1 invite: a free spin every 24h', roll: () => unlocks.spin(),
  line: (p) => (p.diamonds ? '💎 JACKPOT! The wheel landed on a diamond!' : p.coins >= 2500 ? '🔥 Big win!' : 'The wheel spins... and stops.') });
