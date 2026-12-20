/**
 * Menu - deliberately tiny. One short plain-text list, no sections, no numbers, no cards.
 * `.menu` and `.help` print the same thing. The full command library is still available
 * by setting LADYBUG_FULL=1 on the bot.
 */
const config = require('../../config');

function build() {
  const p = config.prefix || '.';
  return [
    `*${config.botName || 'Ladybug Mini'}*`,
    '',
    `${p}song <name>  - music`,
    `${p}video <name>  - video`,
    `${p}tiktok / ${p}instagram / ${p}facebook <link>  - download`,
    `${p}ai <question>  - ask AI`,
    `${p}img <idea>  - make a picture`,
    `${p}sticker  - reply to a photo`,
    `${p}tts <text>  - text to voice`,
    `${p}translate <lang> <text>`,
    `${p}weather <city>`,
    `${p}ping`,
    '',
    `Groups (admins): ${p}kick ${p}promote ${p}tagall ${p}mute ${p}antilink ${p}welcome`,
  ].join('\n');
}

module.exports = {
  name: 'menu',
  aliases: ['help', 'commands', 'list'],
  category: 'general',
  description: 'Short list of commands',
  usage: '.menu',
  async execute(sock, msg, args, extra) {
    return extra.reply(build());
  },
};
