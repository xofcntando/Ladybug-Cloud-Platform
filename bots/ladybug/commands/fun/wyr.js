/**
 * Would You Rather - random dilemma
 * Usage: .wyr  |  .wyr add <option A> | <option B>
 */
const QUESTIONS = [
  ['always be 10 minutes late', 'always be 20 minutes early'],
  ['have unlimited money', 'have unlimited time'],
  ['never use social media again', 'never watch movies again'],
  ['speak every language', 'play every instrument'],
  ['live without music', 'live without movies'],
  ['have a personal chef', 'have a personal driver'],
  ['always know the truth', 'never hurt anyone'],
  ['travel the world for free', 'get paid to stay home'],
  ['be famous for something silly', 'be unknown for something great'],
  ['only eat sweet food', 'only eat spicy food'],
];
const custom = [];

module.exports = {
  name: 'wyr',
  aliases: ['wouldyourather', 'dilemma'],
  category: 'fun',
  description: 'Would you rather — a random dilemma',
  usage: '.wyr   |   .wyr add <A> | <B>',
  async execute(sock, msg, args, extra) {
    const raw = args.join(' ').trim();
    if (String(args[0] || '').toLowerCase() === 'add') {
      const body = raw.slice(3).trim();
      const parts = body.split('|').map((x) => x.trim()).filter(Boolean);
      if (parts.length !== 2) return extra.reply('❓ Usage: `.wyr add <option A> | <option B>`');
      custom.push([parts[0].slice(0, 120), parts[1].slice(0, 120)]);
      if (custom.length > 200) custom.shift();
      return extra.reply(`✅ Added:\nA: ${parts[0]}\nB: ${parts[1]}`);
    }
    const pool = QUESTIONS.concat(custom);
    const [a, b] = pool[Math.floor(Math.random() * pool.length)];
    return extra.reply(`🤔 *Would you rather…*\n\n🅰️ ${a}\n\nor\n\n🅱️ ${b}\n\n_Reply A or B!_`);
  },
};
