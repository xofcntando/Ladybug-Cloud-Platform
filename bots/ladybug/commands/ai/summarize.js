/**
 * Summarize Command — `.summarize <text>` or reply to a message
 * Made under Ntandomods
 *
 * Uses the Ladybug API chat endpoint (same one as .chatgpt) with the older
 * AI provider as fallback, so summarizing works wherever AI chat works.
 */

const lb = require('../../utils/lbapi');
const APIs = require('../../utils/api');
const theme = require('../../utils/ladybugTheme');

const MAX_INPUT = 6000;
const SYSTEM = 'You are Ladybug Mini. Summarize the text the user gives you in the same language, as 3-5 short plain-text bullet points. Keep only the key facts, decisions and action items. Do not add a preamble.';

function quotedText(msg) {
  const q = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  if (!q) return '';
  return q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption || '';
}

module.exports = {
  name: 'summarize',
  aliases: ['summary', 'tldr', 'brief'],
  category: 'ai',
  description: 'Summarize long text or a replied message',
  usage: '.summarize <text>  |  reply to a message with .summarize',
  quotedText,

  async execute(sock, msg, args, extra) {
    const chatId = extra?.from || msg.key.remoteJid;
    const reply = extra?.reply || ((text) => sock.sendMessage(chatId, { text }, { quoted: msg }));
    const react = (emoji) => Promise.resolve(extra?.react ? extra.react(emoji) : sock.sendMessage(chatId, { react: { text: emoji, key: msg.key } })).catch(() => {});

    const typed = args.join(' ').trim();
    const quoted = quotedText(msg);
    const input = (quoted && typed ? `${typed}\n\n${quoted}` : quoted || typed).trim();

    if (!input) {
      return reply(
        `${theme.header('Summarize')}\n` +
        `${theme.line(`${theme.ICON.sparkle} Give me text to shorten, or reply to a long message.`)}\n` +
        `${theme.divider()}\n` +
        `${theme.row(theme.ICON.leaf, 'Usage', '.summarize <text>')}\n` +
        `${theme.row(theme.ICON.leaf, 'Reply', '.summarize (on a quoted message)')}\n` +
        theme.footer()
      );
    }

    if (input.length > MAX_INPUT) {
      return reply(`${theme.ICON.cross} That text is too long (${input.length} chars). Trim it to about ${MAX_INPUT} characters first.`);
    }

    await react('📝');
    try {
      const prompt = `${SYSTEM}\n\nText to summarize:\n"""\n${input}\n"""`;
      let answer = '';
      if (lb.enabled()) {
        const res = await lb.request('/v1/chatgpt42/chat', {
          method: 'POST',
          form: { prompt, system: SYSTEM, model: 'gpt-4o-mini' },
          timeout: 60000,
        });
        if (res.ok) answer = res.data?.text || res.data?.raw?.result || '';
      }
      if (!answer.trim()) {
        try {
          const old = await APIs.chatAI(prompt);
          answer = old.response || old.msg || old.data?.msg || '';
          if (typeof answer !== 'string') answer = '';
        } catch (_) { answer = ''; }
      }
      if (!answer.trim()) {
        await react('❌');
        return reply(`${theme.ICON.cross} I could not summarize that right now. Try again in a moment.`);
      }
      const shown = answer.length > 3500 ? `${answer.slice(0, 3490)}…` : answer;
      await reply(`${theme.header('Summary')}\n${shown}`);
      await react('✅');
    } catch (error) {
      await react('❌');
      await reply(`${theme.ICON.cross} Summarize failed: ${error.message}`);
    }
  },
};
