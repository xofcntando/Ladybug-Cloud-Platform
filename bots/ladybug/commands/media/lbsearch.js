/**
 * Ladybug Fast Search — YouTube search through lbapi.ntando.bbroot.com
 * Usage: .lbsearch <query>
 */
const api = require('../../utils/lbapi');

function listOf(data) {
  const cand = data?.result?.videos || data?.result || data?.videos || data?.results || data?.data || data?.items;
  if (Array.isArray(cand)) return cand;
  if (cand && typeof cand === 'object') {
    for (const k of ['videos', 'results', 'items', 'list']) if (Array.isArray(cand[k])) return cand[k];
  }
  return [];
}

module.exports = {
  name: 'lbsearch',
  aliases: ['ytfind', 'fastsearch', 'lbsearchyt'],
  category: 'media',
  description: 'Search YouTube quickly via Ladybug API',
  usage: '.lbsearch <query>',
  async execute(sock, msg, args, extra) {
    const q = args.join(' ').trim();
    if (!q) return extra.reply('🔎 Usage: `.lbsearch <query>`');
    try {
      const data = await api.search(q, 6);
      const items = listOf(data).slice(0, 6);
      if (!items.length) return extra.reply(`🔎 No results for *${q}*.`);
      const lines = items.map((v, i) => {
        const title = v.title || v.name || v.videoTitle || 'Untitled';
        const url = v.url || v.link || (v.videoId ? `https://youtu.be/${v.videoId}` : '') || (v.id ? `https://youtu.be/${v.id}` : '');
        const dur = v.timestamp || v.duration || v.lengthText || '';
        const author = v.author?.name || v.author || v.channel || v.uploader || '';
        return `${i + 1}. *${String(title).slice(0, 80)}*${dur ? ` _(${dur})_` : ''}${author ? `\n   ${String(author).slice(0, 40)}` : ''}${url ? `\n   ${url}` : ''}`;
      });
      return extra.reply(`🔎 *YouTube results for:* ${q}\n\n${lines.join('\n\n')}\n\nPlay one with \`.lbmusic <title or link>\`.`);
    } catch (e) {
      return extra.reply(`❌ Search failed.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
