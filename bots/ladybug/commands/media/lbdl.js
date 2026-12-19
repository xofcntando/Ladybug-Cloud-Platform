/**
 * Ladybug Fast Download — universal link downloader backed by lbapi.ntando.bbroot.com
 * Usage: .lbdl <url>
 */
const api = require('../../utils/lbapi');

function pickTitle(data) {
  return api.pickText(data, ['result.title', 'result.desc', 'title', 'desc', 'result.caption', 'data.title', 'caption']).slice(0, 180);
}

async function sendMedia(sock, msg, extra, url, title, isAudio) {
  const caption = `⚡ *Fast download*${title ? `\n\n📝 ${title}` : ''}\n\n> ${require('../../config').botName || 'Ladybug Mini'}`;
  if (isAudio || /\.(mp3|m4a|opus|ogg)(\?|$)/i.test(url)) {
    try {
      return await sock.sendMessage(extra.from, { audio: { url }, mimetype: 'audio/mpeg', fileName: `${(title || 'audio').slice(0, 60)}.mp3` }, { quoted: msg });
    } catch (_) {
      try { return await sock.sendMessage(extra.from, { document: { url }, mimetype: 'audio/mpeg', fileName: `${(title || 'audio').slice(0, 60)}.mp3`, caption }, { quoted: msg }); }
      catch (_) { /* fall through to text */ }
    }
  }
  try {
    return await sock.sendMessage(extra.from, { video: { url }, mimetype: 'video/mp4', caption }, { quoted: msg });
  } catch (_) {
    try { return await sock.sendMessage(extra.from, { image: { url }, caption }, { quoted: msg }); }
    catch (_) { return extra.reply(`${caption}\n\n🔗 ${url}`); }
  }
}

module.exports = {
  name: 'lbdl',
  aliases: ['lbfast', 'fastlink', 'quickmedia'],
  category: 'media',
  description: 'Fast downloader (YouTube audio/video and direct links) via Ladybug API',
  usage: '.lbdl <link>',
  async execute(sock, msg, args, extra) {
    const all = args.join(' ');
    const url = (all.match(/https?:\/\/\S+/i) || [])[0];
    if (!url) return extra.reply('⚡ Usage: `.lbdl [mp3|mp4] <link>`\nWorks with YouTube links (and direct media links).');
    const wantsAudio = /\bmp3\b|\baudio\b|\bmusic\b/i.test(all) || /\.(mp3|m4a|ogg|opus)(\?|$)/i.test(url);
    try { await extra.react('⚡'); } catch (_) {}
    try {
      const isYt = /youtu\.?be|youtube\.com/i.test(url);
      let data;
      if (isYt) data = await api.universalDownload(url, wantsAudio ? 'mp3' : 'mp4');
      else {
        try { data = await api.call('/v1/download/proxy', { params: { url }, timeoutMs: 30000 }); }
        catch (_) { data = await api.universalDownload(url, wantsAudio ? 'mp3' : 'mp4'); }
      }
      const mediaUrl = api.findUrl(data, [/^download$/i, /^dl_url$/i, /^dl$/i, /download/i, /video/i, /audio/i, /url/i]);
      if (!mediaUrl) {
        const txt = api.pickText(data, ['message', 'detail', 'error', 'result.message']);
        throw new Error(txt || 'no media URL in the API response');
      }
      const title = pickTitle(data);
      await sendMedia(sock, msg, extra, mediaUrl, title, wantsAudio);
      try { await extra.react('✅'); } catch (_) {}
    } catch (e) {
      try { await extra.react('❌'); } catch (_) {}
      await extra.reply(`❌ Couldn't download that link.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
