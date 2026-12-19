/**
 * Ladybug AI — ask the Ladybug API AI endpoint
 * Usage: .lbai <question>
 */
const api = require('../../utils/lbapi');

module.exports = {
  name: 'lbai',
  aliases: ['lbask', 'fastai'],
  category: 'ai',
  description: 'Ask a question via the Ladybug API AI endpoint',
  usage: '.lbai <question>',
  async execute(sock, msg, args, extra) {
    const q = args.join(' ').trim();
    if (!q) return extra.reply('🤖 Usage: `.lbai <question>`');
    try { await extra.react('🤖'); } catch (_) {}
    try {
      const data = await api.ask(q);
      const answer = api.pickText(data, ['answer', 'response', 'result', 'result.answer', 'result.text', 'text', 'message', 'data.answer', 'choices.0.message.content', 'reply']);
      if (!answer) return extra.reply('🤖 The API returned no answer.');
      const shown = answer.length > 3500 ? answer.slice(0, 3500) + '…' : answer;
      return extra.reply(`🤖 *Ladybug AI*\n\n${shown}`);
    } catch (e) {
      return extra.reply(`❌ AI request failed.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
