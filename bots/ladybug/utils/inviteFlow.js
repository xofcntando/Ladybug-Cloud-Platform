/**
 * Glue between the message handler and the invite rewards:
 *   onDm()       - a person messaged the bot; if the text carries an invite code, credit the inviter
 *   onGroupAdd() - someone was added to a group; credit whoever added them
 *   payout()     - move a pending gift into the economy of the chat where it was claimed
 * Never throws into the handler.
 */
const contactBook = require('./contactBook');
const invites = require('./invites');
const unlocks = require('./unlocks');

const jidOf = (n) => n + '@s.whatsapp.net';

async function tell(sock, jid, text, mentions) {
  try { await sock.sendMessage(jid, mentions ? { text, mentions } : { text }); } catch (e) { console.warn('[invites] could not message ' + jid + ': ' + e.message); }
}

function unlockText(list) {
  if (!list.length) return '';
  return '\n\n🔓 *Unlocked!*\n' + list.map((p) => `${p.icon} ${p.name} - send *${p.cmd}*`).join('\n');
}

async function announce(sock, r, name) {
  const to = r.inviterJid || jidOf(r.inviter);
  let extra = '';
  try {
    const s = unlocks.statsOf(r.inviter);
    extra = unlockText(unlocks.newlyUnlocked({ invites: r.total - 1, msgs: s.msgs }, { invites: r.total, msgs: s.msgs }));
  } catch (_) {}
  await tell(sock, to, invites.notice(r, name) + extra);
}

/** The person just crossed a usage threshold (messages). Tell them what opened. */
async function onActivity(sock, { sender, msgs }) {
  try {
    if (!msgs) return;
    const s = unlocks.statsOf(sender);
    const list = unlocks.newlyUnlocked({ invites: s.invites, msgs: msgs - 1 }, { invites: s.invites, msgs });
    if (list.length) await tell(sock, jidOf(contactBook.resolveNumber(sender)), '🎉 *You have been active with Ladybug, thank you!*' + unlockText(list));
  } catch (e) { console.warn('[unlocks] onActivity:', e.message); }
}

/** body: plain text of the DM. Returns the credit result when a code was redeemed here. */
async function onDm(sock, { sender, body, name }) {
  try {
    const code = invites.extractCode(body);
    if (!code) return null;
    const invitee = contactBook.resolveNumber(sender);
    const r = invites.redeemCode(invitee, code);
    if (!r.ok) return r;
    await tell(sock, jidOf(invitee), `👋 *Welcome to Ladybug!*\nYou joined with an invite code, so your friend just earned a gift from the Ntandomods team. Send *.menu* to see what I can do, and *.invitebot* to get your own code.`);
    await announce(sock, r, name);
    return r;
  } catch (e) { console.warn('[invites] onDm:', e.message); return null; }
}

/** update: Baileys group-participants.update payload ({ id, author, participants, action }). */
async function onGroupAdd(sock, update) {
  try {
    if (!update || update.action !== 'add' || !update.author) return [];
    const author = contactBook.resolveNumber(update.author);
    const rs = invites.recordGroupAdd(author, update.participants, update.id);
    for (const r of rs) await announce(sock, r, '');
    return rs;
  } catch (e) { console.warn('[invites] onGroupAdd:', e.message); return []; }
}

/** Pay the sender's pending gift into the economy of `chatId`. Returns { coins, diamonds } paid. */
function payout(economy, chatId, sender, number) {
  const g = invites.takePending(number);
  if (!g.coins && !g.diamonds) return g;
  try {
    if (g.coins) economy.adjustWallet(chatId, sender, g.coins);
    if (g.diamonds) economy.updateUser(chatId, sender, (u) => { u.diamonds = (Number(u.diamonds) || 0) + g.diamonds; });
    return g;
  } catch (e) {
    invites.restorePending(number, g);       // never lose a gift
    throw e;
  }
}

/** Pay a reward { coins, diamonds } into the economy of `chatId`. */
function pay(economy, chatId, sender, g) {
  if (g.coins) economy.adjustWallet(chatId, sender, g.coins);
  if (g.diamonds) economy.updateUser(chatId, sender, (u) => { u.diamonds = (Number(u.diamonds) || 0) + g.diamonds; });
}

module.exports = { onActivity, pay, onDm, onGroupAdd, payout, announce };
