const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'goodluck', aliases: ['gl', 'bestofluck'], icon: '🍀', description: 'Good luck GIF', pool: ['thumbsup','wink','nod','highfive'], line: (me, them, self) => self ? 'Good luck, ' + me + '! You will do great.' : me + ' wishes ' + them + ' the very best of luck!' });
