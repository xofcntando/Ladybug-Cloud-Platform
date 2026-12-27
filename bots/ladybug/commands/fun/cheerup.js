const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'cheerup', aliases: ['staystrong', 'support'], icon: '🫶', description: 'Cheer-up GIF', pool: ['hug','pat','cuddle','handhold'], line: (me, them, self) => self ? 'Cheer up, ' + me + '! Better days are coming.' : me + ' cheers ' + them + ' up. You got this!' });
