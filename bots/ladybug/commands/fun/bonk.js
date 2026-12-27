const { makeGiftGif } = require('../../utils/giftgifs');
module.exports = makeGiftGif({ name: 'bonk', aliases: ['gohorny'], icon: '🔨', description: 'Bonk someone (playful)', source: 'public', pool: ['bonk'], line: (me, them, self) => self ? me + ' bonks themselves' : me + ' bonks ' + them + '. Behave!' });
