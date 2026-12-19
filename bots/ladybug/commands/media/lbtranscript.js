/**
 * Ladybug Transcript — YouTube transcript via lbapi.ntando.bbroot.com
 * Usage: .lbtranscript <YouTube link or video id>
 */
const api = require('../../utils/lbapi');

module.exports = {
  name: 'lbtranscript',
  aliases: ['lbtrans', 'yttranscript'],
  category: 'media',
  description: 'Fetch a YouTube transcript via Ladybug API',
  usage: '.lbtranscript <link or id>',
  async execute(sock, msg, args, extra) {
    const target = args.join(' ').trim();
    if (!target) return extra.reply('📄 Usage: `.lbtranscript <YouTube link or id>`');
    try {
      const data = await api.transcript(target);
      const text = api.pickText(data, ['transcript', 'text', 'result.transcript', 'result.text', 'data.transcript', 'captions']) ||
        (Array.isArray(data?.segments) ? data.segments.map((s) => s.text || s).join(' ') : '') ||
        (typeof data?.result === 'string' ? data.result : '');
      if (!text) return extra.reply('❌ No transcript found for that video (captions may be disabled).');
      const clean = String(text).replace(/\s+/g, ' ').trim();
      const shown = clean.length > 3500 ? clean.slice(0, 3500) + '…' : clean;
      return extra.reply(`📄 *Transcript*\n\n${shown}${clean.length > 3500 ? '\n\n_(truncated)_' : ''}`);
    } catch (e) {
      return extra.reply(`❌ Transcript failed.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
