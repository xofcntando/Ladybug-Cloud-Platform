const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'cringe', aliases: ['yikes', 'cringey'], icon: '😬', description: 'Cringe reaction', source: 'public', pool: ['cringe'], line: (me, them, self) => self ? me + ' is cringing' : me + ' cringes at ' + them });
