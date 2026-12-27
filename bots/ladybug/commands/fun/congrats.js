const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'congrats', aliases: ['congratulations', 'gz'], icon: '🎉', description: 'Congratulations GIF', pool: ['highfive','dance','happy','thumbsup'], line: (me, them, self) => self ? 'Congratulations, ' + me + '!' : me + ' congratulates ' + them + '! Well done!' });
