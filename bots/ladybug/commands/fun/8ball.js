/**
 * Magic 8 Ball - yes/no answers to any question
 * Usage: .8ball will I pass my exam?
 */
const ANSWERS = [
  'Yes, definitely.', 'It is certain.', 'Without a doubt.', 'Yes — absolutely.', 'You may rely on it.', 'Most likely.',
  'Outlook good.', 'Signs point to yes.', 'Ask again later.', 'Better not tell you now.', 'Cannot predict now.',
  'Concentrate and ask again.', 'Don\'t count on it.', 'My reply is no.', 'My sources say no.', 'Outlook not so good.', 'Very doubtful.',
];

module.exports = {
  name: '8ball',
  aliases: ['magic8', 'eightball', 'ask8'],
  category: 'fun',
  description: 'Ask the Magic 8 Ball a yes/no question',
  usage: '.8ball <question>',
  async execute(sock, msg, args, extra) {
    const q = args.join(' ').trim();
    if (!q) return extra.reply('🎱 Ask a question: `.8ball will I pass my exam?`');
    const answer = ANSWERS[Math.floor(Math.random() * ANSWERS.length)];
    return extra.reply(`🎱 *Question:* ${q}\n\n*Answer:* ${answer}`);
  },
};
