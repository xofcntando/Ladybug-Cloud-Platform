const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'birthday', aliases: ['bday', 'hbd'], icon: '🎂', description: 'Birthday wish GIF', pool: ['dance','happy','cuddle','highfive'], line: (me, them, self) => self ? 'Happy birthday, ' + me + '!' : me + ' wishes ' + them + ' a very happy birthday!' });
