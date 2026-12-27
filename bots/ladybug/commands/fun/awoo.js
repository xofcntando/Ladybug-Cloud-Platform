const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'awoo', aliases: ['howl'], icon: '🐺', description: 'Awoo!', source: 'public', pool: ['awoo'], line: (me) => me + ' goes awoooo!' });
