const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'partytime', aliases: ['party', 'celebrate'], icon: '🥳', description: 'Party GIF', pool: ['dance','happy','highfive','laugh'], line: (me, them, self) => self ? me + ' starts the party!' : me + ' invites ' + them + ' to the party!' });
