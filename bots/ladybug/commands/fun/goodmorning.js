const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'goodmorning', aliases: ['gm', 'morning'], icon: '🌅', description: 'Good morning GIF', pool: ['wave','happy','smile','yawn'], line: (me, them, self) => self ? 'Good morning, ' + me + '! Have a great day.' : me + ' wishes ' + them + ' a good morning!' });
