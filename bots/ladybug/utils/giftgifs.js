/**
 * Ntandomods Gift GIF pack - one engine, many commands.
 *
 * Every command sends a playing GIF with a warm line "from the Ntandomods team".
 * GIFs come from the Ladybug API reaction endpoint (same one as .hug / .pat), so a themed
 * command just lists which reaction pools it may draw from. A few brand new reactions
 * (bonk, glomp, lick, awoo, cringe) come from the public waifu.pics SFW endpoint.
 */
const anime = require('./animeReact');

const TEAM = 'Ntandomods team';

function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
function num(jid) { return String(jid || '').split('@')[0].split(':')[0]; }

/** mention, replied-to author, or the sender themselves */
function resolveTarget(msg, sender, extra) {
  const content = extra?.content || msg.message || {};
  const ctx = content.extendedTextMessage?.contextInfo || content.imageMessage?.contextInfo || content.videoMessage?.contextInfo || {};
  const mentioned = ctx.mentionedJid || [];
  if (mentioned.length) return { jid: mentioned[0], self: false };
  if (ctx.participant) return { jid: ctx.participant, self: ctx.participant === sender };
  return { jid: sender, self: true };
}

async function publicGif(category) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(`https://api.waifu.pics/sfw/${encodeURIComponent(category)}`, { signal: ctrl.signal, headers: { 'user-agent': 'LadybugBot/2.1' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!j.url) throw new Error('no url');
    return j.url;
  } finally { clearTimeout(t); }
}

async function gifFor(pool, source) {
  const tried = [];
  for (let i = 0; i < 3; i++) {
    const action = pick(pool); tried.push(action);
    try {
      const url = source === 'public' ? await publicGif(action) : (await anime.getReaction(action)).url;
      return await anime.fetchGif(url);
    } catch (_) { /* try another pool entry */ }
  }
  throw new Error('no GIF available right now');
}

/**
 * o: { name, aliases, icon, description, pool: [actions], source: 'api'|'public',
 *      line(me, them, self) -> string }
 */
function makeGiftGif(o) {
  return {
    name: o.name,
    aliases: o.aliases || [],
    category: 'fun',
    description: o.description,
    usage: `.${o.name} [@user]  (or reply to someone)`,
    async execute(sock, msg, args, extra) {
      const from = extra?.from || msg.key.remoteJid;
      const sender = extra?.sender || msg.key.participant || from;
      const reply = extra?.reply || ((text) => sock.sendMessage(from, { text }, { quoted: msg }));
      try {
        const t = resolveTarget(msg, sender, extra);
        const note = args.filter((a) => !a.startsWith('@')).join(' ').trim().slice(0, 120);
        const buf = await gifFor(o.pool, o.source);
        const me = '@' + num(sender), them = '@' + num(t.jid);
        const caption = `${o.icon} ${o.line(me, them, t.self)}${note ? `\n💬 ${note}` : ''}\n\n🎁 _A gift from the ${TEAM}_`;
        const mentions = Array.from(new Set([sender, t.jid]));
        await anime.sendReactionMedia(sock, from, msg, buf, caption, mentions);
      } catch (e) {
        await reply(`${o.icon} I could not fetch the GIF right now. Try again in a moment.`);
      }
    },
  };
}

module.exports = { makeGiftGif, TEAM };
