/**
 * Pick / Choose - pick one option at random
 * Usage: .pick pizza | burger | sushi   OR   .pick pizza, burger, sushi
 */
module.exports = {
  name: 'pick',
  aliases: ['choose', 'decide', 'pickone'],
  category: 'utility',
  description: 'Pick one option at random from a list',
  usage: '.pick a | b | c   or   .pick a, b, c',
  async execute(sock, msg, args, extra) {
    const raw = args.join(' ').trim();
    if (!raw) return extra.reply('🎯 Usage: `.pick pizza | burger | sushi` or `.pick pizza, burger, sushi`');
    let options = raw.includes('|') ? raw.split('|') : raw.split(',');
    options = options.map((o) => o.trim()).filter(Boolean);
    if (options.length < 2) return extra.reply('🎯 Give me at least two options separated by `|` or `,`.');
    const pick = options[Math.floor(Math.random() * options.length)];
    return extra.reply(`🎯 *I pick:* ${pick}\n\n_Out of ${options.length} options._`);
  },
};
