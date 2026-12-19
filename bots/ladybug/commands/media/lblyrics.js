/**
 * Ladybug Lyrics — song lyrics via lbapi.ntando.bbroot.com
 * Usage: .lblyrics <song name>
 */
const api = require('../../utils/lbapi');

module.exports = {
  name: 'lblyrics',
  aliases: ['fastlyrics', 'lblyric'],
  category: 'media',
  description: 'Find song lyrics via Ladybug API',
  usage: '.lblyrics <song name>',
  async execute(sock, msg, args, extra) {
    const q = args.join(' ').trim();
    if (!q) return extra.reply('🎵 Usage: `.lblyrics <song name>`');
    try {
      const data = await api.lyrics(q);
      const text = api.pickText(data, ['lyrics', 'result.lyrics', 'result', 'text', 'data.lyrics']);
      if (!text || typeof text !== 'string') return extra.reply(`🎵 No lyrics found for *${q}*.`);
      const shown = text.length > 3500 ? text.slice(0, 3500) + '…' : text;
      const title = api.pickText(data, ['title', 'result.title', 'result.track', 'track']);
      const artist = api.pickText(data, ['artist', 'result.artist', 'author']);
      return extra.reply(`🎵 *${title || q}*${artist ? ` — ${artist}` : ''}\n\n${shown}`);
    } catch (e) {
      return extra.reply(`❌ Lyrics failed.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
