const { makeTextTool, quotedText } = require('../../utils/aitools');

const TONES = ['professional', 'friendly', 'short', 'funny', 'formal', 'casual', 'polite'];

module.exports = makeTextTool({
  name: 'rewrite',
  aliases: ['reword', 'tone'],
  icon: '✍️',
  title: 'Rewritten',
  description: 'Rewrite text in a tone (professional, friendly, short, funny)',
  usage: '.rewrite [professional|friendly|short|funny|formal] <text>',
  build: (args, msg) => {
    const a = args.slice();
    const tone = TONES.includes((a[0] || '').toLowerCase()) ? a.shift().toLowerCase() : 'professional';
    const q = quotedText(msg);
    const text = (a.join(' ') + (q ? '\n\n' + q : '')).trim();
    return text ? `Tone: ${tone}\n${text}` : '';
  },
  system: 'Rewrite the text in the requested tone (first line says "Tone: ..."). Keep the meaning and the language. Return only the rewritten text, no preamble.',
});
