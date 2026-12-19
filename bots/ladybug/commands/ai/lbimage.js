/**
 * Ladybug Image — AI image generation via lbapi.ntando.bbroot.com
 * Usage: .lbimage a red ladybug on a leaf
 */
const api = require('../../utils/lbapi');

module.exports = {
  name: 'lbimage',
  aliases: ['fastimage', 'lbimg'],
  category: 'ai',
  description: 'Generate an image via the Ladybug API',
  usage: '.lbimage <prompt>',
  async execute(sock, msg, args, extra) {
    const prompt = args.join(' ').trim();
    if (!prompt) return extra.reply('🎨 Usage: `.lbimage <prompt>`\nExample: `.lbimage a red ladybug on a leaf, sunset`');
    try { await extra.react('🎨'); } catch (_) {}
    try {
      const res = await api.imageBinary(prompt);
      let imageSource = null;
      let url = null;
      if (res && res.buffer && res.buffer.length && /^image\//i.test(res.contentType || '')) imageSource = res.buffer;
      else if (res && res.json) {
        url = api.findUrl(res.json, [/image/i, /url/i, /download/i, /result/i]) || api.pickText(res.json, ['url', 'image', 'image_url', 'result.url', 'data.0.url']);
        if (url && /^https?:\/\//i.test(url)) imageSource = { url };
        else if (res.json.b64_json) imageSource = Buffer.from(res.json.b64_json, 'base64');
      }
      if (!imageSource) throw new Error('no image returned by the API');
      try {
        await sock.sendMessage(extra.from, { image: imageSource, caption: `🎨 *${prompt.slice(0, 120)}*` }, { quoted: msg });
      } catch (_) {
        if (url) await extra.reply(`🎨 *${prompt.slice(0, 120)}*\n\n🔗 ${url}`);
        else throw new Error('could not send the generated image');
      }
      try { await extra.react('✅'); } catch (_) {}
    } catch (e) {
      try { await extra.react('❌'); } catch (_) {}
      await extra.reply(`❌ Image generation failed.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
