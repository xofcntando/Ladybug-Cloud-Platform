/**
 * .lottery [buy <tickets>] - one pot per chat. Tickets cost 100 coins (max 50 each), 10% of the pot is burned.
 * A round lasts 24h from its first ticket and is drawn the next time anyone uses .lottery in that chat.
 * With fewer than 2 players the tickets are refunded.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { economy, f, wait } = require('../../utils/ecoPlus');
const PRICE = 100, MAX_TICKETS = 50, ROUND = 24 * 3600 * 1000;
const FILE = () => path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..', '..', 'database'), 'lottery.json');

const load = () => { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) || {}; } catch (_) { return {}; } };
const save = (d) => { const t = FILE() + '.tmp'; fs.mkdirSync(path.dirname(FILE()), { recursive: true }); fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, FILE()); };
const tagOf = (j) => '@' + String(j).split('@')[0].split(':')[0];

/** Draw if the round is over. Returns a result object or null. */
function settle(chat, d) {
  const r = d[chat];
  if (!r || !r.start || Date.now() - r.start < ROUND) return null;
  const players = Object.keys(r.t);
  delete d[chat];
  if (players.length < 2) {
    for (const p of players) economy.adjustWallet(chat, p, r.t[p] * PRICE);
    return { refunded: players, tickets: r.t };
  }
  const total = players.reduce((a, p) => a + r.t[p], 0);
  let x = crypto.randomInt(0, total), winner = players[0];
  for (const p of players) { if (x < r.t[p]) { winner = p; break; } x -= r.t[p]; }
  const pot = Math.floor(total * PRICE * 0.9);
  economy.adjustWallet(chat, winner, pot);
  return { winner, pot, total, players: players.length };
}

module.exports = {
  name: 'lottery', aliases: ['lotto', 'jackpot'], category: 'economy', groupOnly: true,
  description: 'Chat lottery: 100 coins a ticket, one winner takes the pot', usage: '.lottery [buy <tickets>]',
  async execute(sock, msg, args, extra) {
    const chat = extra.from, d = load();
    const done = settle(chat, d);
    if (done) {
      save(d);
      const who = done.winner ? [done.winner] : done.refunded;
      const text = done.winner ? `🎟️ *Lottery drawn!*\nWinner: ${tagOf(done.winner)} takes *${f(done.pot)} coins* (${done.total} tickets, ${done.players} players). Congratulations!`
        : '🎟️ The last lottery had fewer than 2 players, so every ticket was refunded.';
      await sock.sendMessage(chat, { text, mentions: who }, { quoted: msg });
    }
    if (String(args[0] || '').toLowerCase() === 'buy') {
      const n = Math.floor(Number(args[1] || 1));
      if (!(n >= 1)) return extra.reply('Use: *.lottery buy 5*');
      const round = d[chat] || (d[chat] = { start: 0, t: {} });
      const key = String(extra.sender);
      const have = round.t[key] || 0;
      if (have + n > MAX_TICKETS) return extra.reply(`❌ Max ${MAX_TICKETS} tickets each. You hold ${have}.`);
      const paid = economy.deductWallet(chat, extra.sender, n * PRICE);
      if (!paid.ok) return extra.reply(`❌ ${n} ticket${n > 1 ? 's' : ''} cost ${f(n * PRICE)} coins, you have ${f(paid.user ? paid.user.wallet : 0)}.`);
      if (!round.start) round.start = Date.now();
      round.t[key] = have + n;
      save(d);
      return extra.reply(`🎟️ Bought ${n} ticket${n > 1 ? 's' : ''}. You hold *${round.t[key]}*.\nPot now: ${f(Object.values(round.t).reduce((a, b) => a + b, 0) * PRICE * 0.9)} coins`);
    }
    const round = d[chat];
    if (!round || !round.start) return extra.reply(`🎟️ *Lottery*\nNo round running. Start one: *.lottery buy 1* (${PRICE} coins a ticket).`);
    const total = Object.values(round.t).reduce((a, b) => a + b, 0);
    return extra.reply(`🎟️ *Lottery*\nPot: *${f(Math.floor(total * PRICE * 0.9))} coins*  |  Tickets: ${total}  |  Players: ${Object.keys(round.t).length}\nYou hold: ${round.t[String(extra.sender)] || 0}\nDraw in: ${wait(Math.max(0, round.start + ROUND - Date.now()))}\n\nBuy: *.lottery buy 5*`);
  },
};
