/**
 * Anime reaction pack — forty commands from one API endpoint.
 *
 *   GET /v1/anime/react?action=hug  ->  { url, anime, artist, source, provider }
 *
 * Every command is built by buildReactionCommand() in utils/animeReact.js, so
 * they share one fetch path, one error path and one send path. Adding a new
 * reaction is one line in the table below, and the API's own /v1/anime/actions
 * list is the source of truth for what exists.
 *
 * Usage is the same everywhere: `.hug` on its own, `.hug @someone`, or reply to
 * a message with `.hug`. The GIF is downloaded and re-uploaded rather than
 * linked, because a remote URL makes WhatsApp fetch it again per recipient and
 * fails outright on some hosts.
 */

const { buildReactionCommand } = require('../../utils/animeReact');

// action, emoji, verb, aliases
const TABLE = [
  ['baka', '😤', 'baka', (me, them, self) => (self ? `😤 *${me}* is acting like a baka` : `😤 *${me}* calls *${them}* a baka!`), ['idiot']],
  ['bite', '😬', 'bite', ['chomp']],
  ['blush', '😳', 'blush', ['embarrassed']],
  ['bored', '🥱', 'bored', []],
  ['cry', '😭', 'cry', ['sad', 'sob']],
  ['cuddle', '🥰', 'cuddle', ['snuggle']],
  ['dance', '💃', 'dance', ['boogie']],
  ['facepalm', '🤦', 'facepalm', ['smh']],
  ['feed', '🍡', 'feed', ['nomnom']],
  ['handhold', '🤝', 'handhold', ['holdhands']],
  ['handshake', '🫱', 'handshake', ['shake']],
  ['happy', '😄', 'happy', ['joy']],
  ['highfive', '🙌', 'highfive', ['high5']],
  ['hug', '🤗', 'hug', ['hugs', 'cuddleup']],
  ['kick', '🦵', 'kick', ['boot']],
  ['kiss', '😘', 'kiss', ['smooch']],
  ['laugh', '😂', 'laugh', ['lol', 'lmao']],
  ['lurk', '👀', 'lurk', ['stalk']],
  ['nod', '🙂', 'nod', ['agree']],
  ['nom', '😋', 'nom', ['eat', 'munch']],
  ['nope', '🙅', 'nope', ['deny']],
  ['pat', '👋', 'pat', ['headpat']],
  ['peck', '😚', 'peck', ['smoochpeck']],
  ['poke', '👉', 'poke', ['boop']],
  ['pout', '😤', 'pout', ['sulk']],
  ['punch', '👊', 'punch', ['hit']],
  ['shoot', '🔫', 'shoot', ['bang']],
  ['shrug', '🤷', 'shrug', ['dunno']],
  ['slap', '🖐️', 'slap', ['smack']],
  ['sleep', '😴', 'sleep', ['sleepy', 'zzz']],
  ['smile', '🙂', 'smile', ['grin']],
  ['smug', '😏', 'smug', ['smirk']],
  ['stare', '👁️', 'stare', ['glare']],
  ['think', '🤔', 'think', ['ponder', 'hmm']],
  ['thumbsup', '👍', 'thumbsup', ['thumbs', 'ok']],
  ['tickle', '🤣', 'tickle', ['tickles']],
  ['wave', '👋', 'wave', ['hi', 'hello']],
  ['wink', '😉', 'wink', ['winks']],
  ['yawn', '🥱', 'yawn', ['tired']],
  ['yeet', '🚀', 'yeet', ['throw']],
];

module.exports = TABLE.map(([action, emoji, verb, renderOrAliases, maybeAliases]) => {
  const render = typeof renderOrAliases === 'function' ? renderOrAliases : undefined;
  const aliases = Array.isArray(renderOrAliases) ? renderOrAliases : (maybeAliases || []);
  return buildReactionCommand(action, { emoji, verb, render, aliases });
});
