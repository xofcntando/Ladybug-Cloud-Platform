const { makePerk } = require('../../utils/perkCmd');
const unlocks = require('../../utils/unlocks');
module.exports = makePerk({ name: 'legendcrate', aliases: ['lbcrate', 'legendbox'], perkId: 'crate', key: 'crate', cooldownMs: 7 * unlocks.DAY, title: 'Legend Crate', icon: '👑',
  description: 'Unlocked at 50 invites + 500 messages: a weekly crate with big prizes', roll: () => unlocks.crate(),
  line: () => '👑 Only true Ladybug legends get to open this one.' });
