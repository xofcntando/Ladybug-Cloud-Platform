const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'lick', aliases: ['licks'], icon: '😛', description: 'Playful lick', source: 'public', pool: ['lick'], line: (me, them, self) => self ? me + ' licks the air' : me + ' licks ' + them + '. Ew!' });
