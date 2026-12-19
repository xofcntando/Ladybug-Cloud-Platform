/**
 * Ladybug Fast Video — YouTube video through lbapi.ntando.bbroot.com
 * Usage: .lbvideo <name or link>  |  .lbvideo 720 <name or link>
 */
const api = require('../../utils/lbapi');

module.exports = {
  name: 'lbvideo',
  aliases: ['fastvideo', 'lbmp4', 'fmp4'],
  category: 'media',
  description: 'Fast YouTube video download via Ladybug API',
  usage: '.lbvideo [quality] <video name or link>',
  async execute(sock, msg, args, extra) {
    const words = [...args];
    let quality = '720';
    if (/^(360|480|720|1080)$/.test(String(words[0] || ''))) quality = words.shift();
    const query = words.join(' ').trim();
    if (!query) return extra.reply('⚡ Usage: `.lbvideo [360|480|720|1080] <video name or link>`');
    try { await extra.react('⚡'); } catch (_) {}
    try {
      let data;
      try { data = await api.ytVideo(query, quality); } catch (e1) {
        data = await api.play(query, 'video', Number(quality) || 360);
      }
      const url = api.findUrl(data, [/video/i, /download/i, /dl/i, /url/i, /mp4/i]);
      if (!url) throw new Error(api.pickText(data, ['message', 'detail', 'error']) || 'no video URL in the API response');
      const title = api.pickText(data, ['result.title', 'title', 'result.desc', 'desc']).slice(0, 150);
      const caption = `⚡ *Fast video*${title ? `\n\n🎬 ${title}` : ''}\n\n_${quality}p_`;
      try {
        await sock.sendMessage(extra.from, { video: { url }, mimetype: 'video/mp4', caption }, { quoted: msg });
      } catch (_) {
        try { await sock.sendMessage(extra.from, { document: { url }, mimetype: 'video/mp4', fileName: `${(title || 'video').slice(0, 60)}.mp4`, caption }, { quoted: msg }); }
        catch (_) { await extra.reply(`${caption}\n\n🔗 ${url}`); }
      }
      try { await extra.react('✅'); } catch (_) {}
    } catch (e) {
      try { await extra.react('❌'); } catch (_) {}
      await extra.reply(`❌ Couldn't fetch that video.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
