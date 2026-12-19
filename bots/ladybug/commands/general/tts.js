/**
 * TTS - Text to Speech Command
 */

const { generateSpeech, parseTtsInput, MAX_CHARS } = require('../../utils/tts');
const { toPTT } = require('../../utils/converter');

module.exports = {
  name: 'tts',
  aliases: ['speak', 'say'],
  category: 'general',
  description: 'Convert text to speech',
  usage: '.tts [lang] <text>',
  
  async execute(sock, msg, args, extra) {
    try {
      const chatId = extra.from;
      const { text, lang } = parseTtsInput(args);

      if (!text) {
        return extra.reply(
          'Please provide text to convert to speech.\n\n' +
          'Example: `.tts hi how are you`\n' +
          'Example: `.tts hi namaste kaise ho`\n' +
          'Lang codes: en, hi, id, es, fr, de, pt, ar, ja, ko'
        );
      }

      if (text.length > MAX_CHARS) {
        await extra.reply(`Text too long — max ${MAX_CHARS} characters. Trimming...`);
      }

      await extra.react('🎙️');

      const mp3Buffer = await generateSpeech(text, lang);

      let audioBuffer = mp3Buffer;
      let mimetype = 'audio/ogg; codecs=opus';

      try {
        audioBuffer = await toPTT(mp3Buffer, 'mp3');
      } catch (convErr) {
        console.error('TTS opus conversion failed:', convErr.message || convErr);
        audioBuffer = mp3Buffer;
        mimetype = 'audio/mpeg';
      }

      // Try voice note, then normal audio, then a document, then a text notice so a
      // client that rejects one shape still displays the result.
      const attempts = [
        { audio: audioBuffer, mimetype, ptt: true },
        { audio: audioBuffer, mimetype, ptt: false },
        { document: audioBuffer, mimetype, fileName: 'speech.mp3' },
      ];
      let sent = false;
      let lastErr = null;
      for (const payload of attempts) {
        try { await sock.sendMessage(chatId, payload, { quoted: msg }); sent = true; break; }
        catch (e) { lastErr = e; }
      }
      if (!sent) {
        await extra.reply(`🔊 Could not play the voice note here (${(lastErr && lastErr.message) || 'send failed'}).`);
      }

      await extra.react('✅');

    } catch (error) {
      console.error('TTS command error:', error);
      try { await extra.react('❌'); } catch { /* ignore */ }
      await extra.reply(`Failed to generate speech: ${error.message}`);
    }
  }
};
