const { makePerk } = require('../../utils/perkCmd');
const unlocks = require('../../utils/unlocks');
module.exports = makePerk({ name: 'mysterybox', aliases: ['mbox', 'lbbox'], perkId: 'mystery', key: 'mystery', cooldownMs: 3 * unlocks.DAY, title: 'Mystery Box', icon: '📦',
  description: 'Unlocked at 10 invites + 100 messages: a mystery box every 3 days', roll: () => unlocks.mystery(),
  line: (p) => (p.diamonds ? 'The box rattles... and something sparkles inside!' : 'You pop the lid and look inside...') });
