/** Lists the Ntandomods Gift GIF pack. */
const LIST = [
  ['🎁', 'ntgift', 'surprise gift GIF'], ['🙏', 'thankyou', 'say thanks'], ['🎉', 'congrats', 'congratulate'],
  ['🎂', 'birthday', 'birthday wish'], ['🌅', 'goodmorning', 'good morning'], ['🌙', 'goodnight', 'good night'],
  ['🫶', 'cheerup', 'cheer someone up'], ['👋', 'welcomegif', 'welcome someone'], ['🍀', 'goodluck', 'wish luck'],
  ['🥳', 'partytime', 'party'], ['🔨', 'bonk', 'playful bonk'], ['🫂', 'glomp', 'big tackle hug'],
  ['😛', 'lick', 'playful lick'], ['🐺', 'awoo', 'awoo'], ['😬', 'cringe', 'cringe'],
];
module.exports = {
  name: 'giftpack', aliases: ['giftgifs', 'gifpack'], category: 'fun',
  description: 'List the Ntandomods Gift GIF commands', usage: '.giftpack',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((text) => sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg }));
    const p = '.';
    return reply('🎁 *Ntandomods Gift GIF pack*\n_Free GIFs from the Ntandomods team, thank you for using Ladybug!_\n\n' +
      LIST.map(([i, c, d]) => `${i} ${p}${c} - ${d}`).join('\n') + '\n\nUse with `@someone` or reply to a message. Add a note: `.congrats @sam great work!`');
  },
};
