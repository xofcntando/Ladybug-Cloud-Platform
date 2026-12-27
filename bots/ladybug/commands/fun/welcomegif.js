const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'welcomegif', aliases: ['hello2', 'greet'], icon: '👋', description: 'Welcome GIF', pool: ['wave','happy','highfive','hug'], line: (me, them, self) => self ? 'Welcome, ' + me + '!' : me + ' welcomes ' + them + ' warmly!' });
