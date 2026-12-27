const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'thankyou', aliases: ['thanksgif', 'thx'], icon: '🙏', description: 'Thank-you GIF', pool: ['thumbsup','happy','nod','handshake'], line: (me, them, self) => self ? 'Thank you for using Ladybug, ' + me + '!' : me + ' says thank you to ' + them + '!' });
