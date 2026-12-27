/** Voice note summary: transcribe, then boil it down to key points. Reply to a voice note with .vnsum */
const T = require('../../utils/aitools');

module.exports = {
  name: 'vnsum',
  aliases: ['voicesum', 'vnsummary', 'vnsummarize'],
  category: 'ai',
  description: 'Transcribe a voice note and summarize it (reply to it)',
  usage: '.vnsum  (reply to a voice note)',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((text) => sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg }));
    const react = (e) => Promise.resolve(extra?.react ? extra.react(e) : sock.sendMessage(msg.key.remoteJid, { react: { text: e, key: msg.key } })).catch(() => {});
    if (!T.sttConfigured()) return reply('🎙️ Speech to text is not switched on yet. Owner: set `LADYBUG_STT_KEY` (free Groq key) in Settings > Environment variables.');
    let media;
    try { media = await T.downloadQuotedAudio(sock, msg); } catch (e) { return reply('❌ I could not download that audio.'); }
    if (!media) return reply('🎙️ Reply to a voice note with `.vnsum`.');
    await react('🎙️');
    try {
      const text = await T.transcribeBuffer(media.buf, media.mime);
      if (!text) { await react('❌'); return reply('❌ I could not hear any speech in that.'); }
      const sum = text.length < 160 ? '' : await T.askAI('Summarize the speech in the same language as 2-4 short bullet points: the key facts, requests and action items. No preamble.', `Transcript:\n"""\n${text.slice(0, T.MAX_INPUT)}\n"""`);
      await reply(`🎙️ *Voice note*\n\n${sum ? `*Summary*\n${sum}\n\n` : ''}*Transcript*\n${text.length > 2800 ? text.slice(0, 2790) + '…' : text}`);
      await react('✅');
    } catch (e) { await react('❌'); return reply(`❌ Failed.\n\n_${String(e.message || e).slice(0, 160)}_`); }
  },
};
