/**
 * Ladybug Fast Music — YouTube audio through lbapi.ntando.bbroot.com
 * Usage: .lbmusic <song name or YouTube link>
 */
const api = require('../../utils/lbapi');

async function sendAudio(sock, msg, extra, url, title) {
  const caption = `⚡ *Fast music*${title ? `\n\n🎵 ${title}` : ''}`;
  const fileName = `${(title || 'audio').replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'audio'}.mp3`;
  const attempts = [
    { audio: { url }, mimetype: 'audio/mpeg', fileName },
    { document: { url }, mimetype: 'audio/mpeg', fileName, caption },
    { audio: { url }, mimetype: 'audio/mp4', fileName: fileName.replace(/\.mp3$/, '.m4a') },
  ];
  for (const payload of attempts) {
    try { return await sock.sendMessage(extra.from, payload, { quoted: msg }); } catch (_) { /* try next */ }
  }
  return extra.reply(`${caption}\n\n🔗 ${url}`);
}

module.exports = {
  name: 'lbmusic',
  aliases: ['fastmusic', 'lbmp3', 'fmp3'],
  category: 'media',
  description: 'Fast YouTube audio download via Ladybug API',
  usage: '.lbmusic <song name or link>',
  async execute(sock, msg, args, extra) {
    const query = args.join(' ').trim();
    if (!query) return extra.reply('⚡ Usage: `.lbmusic <song name or YouTube link>`');
    try { await extra.react('⚡'); } catch (_) {}
    try {
      let data;
      try { data = await api.ytAudio(query); } catch (e1) {
        // fallback to the v1 play endpoint
        data = await api.play(query, 'audio', 360);
      }
      const url = api.findUrl(data, [/audio/i, /download/i, /dl/i, /url/i, /mp3/i]);
      if (!url) throw new Error(api.pickText(data, ['message', 'detail', 'error']) || 'no audio URL in the API response');
      const title = api.pickText(data, ['result.title', 'title', 'result.desc', 'desc']).slice(0, 150);
      await sendAudio(sock, msg, extra, url, title);
      try { await extra.react('✅'); } catch (_) {}
    } catch (e) {
      try { await extra.react('❌'); } catch (_) {}
      await extra.reply(`❌ Couldn't fetch that song.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
