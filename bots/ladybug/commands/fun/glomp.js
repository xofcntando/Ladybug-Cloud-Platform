const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'glomp', aliases: ['tackle', 'bearhug'], icon: '🫂', description: 'Glomp (a big tackle hug)', source: 'public', pool: ['glomp'], line: (me, them, self) => self ? me + ' wants a glomp' : me + ' glomps ' + them + '!' });
