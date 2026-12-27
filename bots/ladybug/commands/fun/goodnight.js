const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'goodnight', aliases: ['gn', 'sweetdreams'], icon: '🌙', description: 'Good night GIF', pool: ['sleep','yawn','wave','cuddle'], line: (me, them, self) => self ? 'Good night, ' + me + '. Sleep well.' : me + ' wishes ' + them + ' sweet dreams!' });
