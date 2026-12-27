/**
 * Shared helpers for the AI text tools (.rewrite, .proofread, .explain, ...) and
 * speech to text (.transcribe, .vnsum). Zero new dependencies.
 *
 * Text AI: Ladybug API chat first, the older provider as fallback (same chain as .summarize).
 * Speech to text: any OpenAI-compatible /audio/transcriptions endpoint.
 *   LADYBUG_STT_KEY   API key (Groq has a free tier: console.groq.com/keys)
 *   LADYBUG_STT_BASE  default https://api.groq.com/openai/v1
 *   LADYBUG_STT_MODEL default whisper-large-v3-turbo
 */
const lb = require('./lbapi');
const APIs = require('./api');

const MAX_INPUT = 6000;

function quotedMessage(msg) {
  return msg.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
}
function quotedText(msg) {
  const q = quotedMessage(msg);
  if (!q) return '';
  return q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption || '';
}
/** Text the user typed plus/or the message they replied to. */
function inputFrom(msg, args) {
  const typed = (args || []).join(' ').trim();
  const quoted = quotedText(msg).trim();
  return (quoted && typed ? `${typed}\n\n${quoted}` : quoted || typed).trim();
}

async function askAI(system, prompt) {
  let answer = '';
  try {
    if (lb.enabled()) {
      const res = await lb.request('/v1/chatgpt42/chat', { method: 'POST', form: { prompt, system, model: 'gpt-4o-mini' }, timeout: 60000 });
      if (res.ok) answer = res.data?.text || res.data?.raw?.result || '';
    }
  } catch (_) { answer = ''; }
  if (!String(answer).trim()) {
    try {
      const old = await APIs.chatAI(`${system}\n\n${prompt}`);
      answer = old.response || old.msg || old.data?.msg || '';
      if (typeof answer !== 'string') answer = '';
    } catch (_) { answer = ''; }
  }
  return String(answer).trim();
}

/**
 * Build a command from a system prompt. opts: name, aliases, description, usage, icon, system,
 * title, build(inputText, args) -> user prompt (optional), minInput (optional).
 */
function makeTextTool(o) {
  return {
    name: o.name,
    aliases: o.aliases || [],
    category: 'ai',
    description: o.description,
    usage: o.usage,
    async execute(sock, msg, args, extra) {
      const chatId = extra?.from || msg.key.remoteJid;
      const reply = extra?.reply || ((text) => sock.sendMessage(chatId, { text }, { quoted: msg }));
      const react = (e) => Promise.resolve(extra?.react ? extra.react(e) : sock.sendMessage(chatId, { react: { text: e, key: msg.key } })).catch(() => {});
      const input = (o.build ? o.build(args, msg) : inputFrom(msg, args)).trim();
      if (!input || input.length < (o.minInput || 2)) return reply(`${o.icon} Usage: \`${o.usage}\`\nYou can also reply to a message with the command.`);
      if (input.length > MAX_INPUT) return reply(`❌ That is too long (${input.length} chars). Keep it under ${MAX_INPUT}.`);
      await react(o.icon);
      const answer = await askAI(o.system, `${o.prefix || 'Input'}:\n"""\n${input}\n"""`);
      if (!answer) { await react('❌'); return reply('❌ The AI did not answer. Try again in a moment.'); }
      await reply(`${o.icon} *${o.title}*\n\n${answer.length > 3500 ? answer.slice(0, 3490) + '…' : answer}`);
      await react('✅');
    },
  };
}

/* ------------------------------------------------------------------ speech to text */
async function downloadQuotedAudio(sock, msg) {
  const { downloadMediaMessage } = require('@whiskeysockets/baileys');
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const q = ctx?.quotedMessage;
  if (!q) return null;
  const node = q.audioMessage || q.videoMessage || q.documentMessage;
  if (!node) return null;
  const target = { key: { remoteJid: msg.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: q };
  const buf = await downloadMediaMessage(target, 'buffer', {}, { logger: undefined, reuploadRequest: sock.updateMediaMessage });
  return { buf, mime: node.mimetype || 'audio/ogg', seconds: node.seconds || 0 };
}

function sttConfigured() { return !!String(process.env.LADYBUG_STT_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || '').trim(); }

async function transcribeBuffer(buf, mime) {
  const key = String(process.env.LADYBUG_STT_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || '').trim();
  if (!key) throw new Error('NO_STT_KEY');
  const isOpenAI = !process.env.LADYBUG_STT_KEY && !process.env.GROQ_API_KEY && !!process.env.OPENAI_API_KEY;
  const base = String(process.env.LADYBUG_STT_BASE || (isOpenAI ? 'https://api.openai.com/v1' : 'https://api.groq.com/openai/v1')).replace(/\/+$/, '');
  const model = process.env.LADYBUG_STT_MODEL || (isOpenAI ? 'whisper-1' : 'whisper-large-v3-turbo');
  if (!buf || !buf.length) throw new Error('That audio is empty.');
  if (buf.length > 24 * 1024 * 1024) throw new Error('That audio is too large (24 MB max).');
  const ext = (String(mime).split(';')[0].split('/')[1] || 'ogg').replace('mpeg', 'mp3').replace('x-wav', 'wav').replace('mp4', 'm4a');
  const form = new FormData();
  form.append('file', new Blob([buf], { type: String(mime).split(';')[0] }), `voice.${ext}`);
  form.append('model', model);
  form.append('response_format', 'json');
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 60000);
  try {
    const r = await fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: ctrl.signal });
    if (!r.ok) { const body = await r.text().catch(() => ''); throw new Error(`Speech service said ${r.status}. ${body.slice(0, 120)}`); }
    const j = await r.json();
    return String(j.text || '').trim();
  } finally { clearTimeout(t); }
}

module.exports = { askAI, makeTextTool, inputFrom, quotedText, downloadQuotedAudio, transcribeBuffer, sttConfigured, MAX_INPUT };
