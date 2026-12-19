/**
 * Ladybug TTS — text to speech via lbapi.ntando.bbroot.com
 * Usage: .lbtts <text>
 */
const api = require('../../utils/lbapi');

module.exports = {
  name: 'lbtts',
  aliases: ['fastvoice', 'lbvoice'],
  category: 'general',
  description: 'Convert text to speech via the Ladybug API',
  usage: '.lbtts <text>',
  async execute(sock, msg, args, extra) {
    const text = args.join(' ').trim();
    if (!text) return extra.reply('🔊 Usage: `.lbtts <text>`');
    try { await extra.react('🔊'); } catch (_) {}
    try {
      const res = await api.ttsBinary(text.slice(0, 500));
      let audioSource = null;
      let url = null;
      if (res && res.buffer && res.buffer.length) audioSource = res.buffer;
      else if (res && res.json) {
        url = api.findUrl(res.json, [/audio/i, /url/i, /download/i, /result/i]) || api.pickText(res.json, ['url', 'audio', 'audio_url', 'result.url']);
        if (url && /^https?:\/\//i.test(url)) audioSource = { url };
      }
      if (!audioSource) throw new Error('no audio returned by the API');
      const attempts = [
        { audio: audioSource, mimetype: 'audio/mpeg', ptt: true },
        { audio: audioSource, mimetype: 'audio/mpeg' },
        { document: audioSource, mimetype: 'audio/mpeg', fileName: 'speech.mp3' },
      ];
      let sent = false;
      for (const p of attempts) { try { await sock.sendMessage(extra.from, p, { quoted: msg }); sent = true; break; } catch (_) {} }
      if (!sent) await extra.reply(`🔊 ${text.slice(0, 200)}\n\n🔗 ${url}`);
      try { await extra.react('✅'); } catch (_) {}
    } catch (e) {
      try { await extra.react('❌'); } catch (_) {}
      await extra.reply(`❌ TTS failed.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
