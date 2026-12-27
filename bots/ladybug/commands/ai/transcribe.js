/**
 * Speech to text. Reply to a voice note, audio or video with .transcribe
 * Needs a speech key in the bot's environment variables (Groq is free): LADYBUG_STT_KEY
 */
const T = require('../../utils/aitools');

module.exports = {
  name: 'transcribe',
  aliases: ['stt', 'vn2text', 'voice2text', 'totext'],
  category: 'ai',
  description: 'Turn a voice note or audio into text (reply to it)',
  usage: '.transcribe  (reply to a voice note)',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((text) => sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg }));
    const react = (e) => Promise.resolve(extra?.react ? extra.react(e) : sock.sendMessage(msg.key.remoteJid, { react: { text: e, key: msg.key } })).catch(() => {});
    if (!T.sttConfigured()) {
      return reply('🎙️ Speech to text is not switched on yet.\n\nOwner: add `LADYBUG_STT_KEY` (a free Groq key from console.groq.com/keys) in this bot\'s Settings > Environment variables, then restart.');
    }
    let media;
    try { media = await T.downloadQuotedAudio(sock, msg); } catch (e) { return reply('❌ I could not download that audio. Send it again and reply to it.'); }
    if (!media) return reply('🎙️ Reply to a voice note, audio or video with `.transcribe`.');
    await react('🎙️');
    try {
      const text = await T.transcribeBuffer(media.buf, media.mime);
      if (!text) { await react('❌'); return reply('❌ I could not hear any speech in that.'); }
      await reply(`🎙️ *Transcript*\n\n${text.length > 3500 ? text.slice(0, 3490) + '…' : text}`);
      await react('✅');
    } catch (e) {
      await react('❌');
      return reply(`❌ Transcription failed.\n\n_${String(e.message || e).slice(0, 160)}_`);
    }
  },
};
