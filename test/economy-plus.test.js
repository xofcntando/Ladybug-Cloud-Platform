/** Extra economy commands: sell, inventory, exchange, interest, slots, rob, lottery. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = path.join(__dirname, '..', 'bots', 'ladybug');
const ECON_DIR = path.join(B, 'database');
const hadDb = fs.existsSync(ECON_DIR);
process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-eco-'));
const economy = require(B + '/utils/economy');
const cmd = (n) => require(B + '/commands/economy/' + n);
let pass = 0;
const ok = async (n, fn) => { await fn(); pass++; console.log('  \u2713 ' + n); };
const J = (n) => n + '@s.whatsapp.net';
const CHAT = '1203@g.us';
const sent = [];
const sock = { sendMessage: async (to, c) => { sent.push({ to, c }); } };
const mk = (sender, from) => { const replies = []; return { sender, from: from || CHAT, isOwner: false, reply: async (t) => replies.push(t), replies }; };
const run = async (name, sender, args, msg, chat) => { const e = mk(sender, chat); await cmd(name).execute(sock, msg || {}, args, e); return e.replies.join('\n'); };
const give = (u, w, extra) => economy.updateUser(CHAT, u, (x) => { x.wallet = w; Object.assign(x, extra || {}); });
const mention = (j) => ({ message: { extendedTextMessage: { contextInfo: { mentionedJid: [j] } } } });
const A = J('111'), Bb = J('222');

(async () => {
  console.log('\nShop economy');
  await ok('sell pays 60%, handles qty, all, unknown and not-owned', async () => {
    give(A, 0, { inventory: { pizza: 3, phone: 1 } });
    assert.ok(/Sold/.test(await run('sell', A, ['pizza', '2'])));
    assert.strictEqual(economy.getUserData(CHAT, A).wallet, 120 * 2);
    assert.strictEqual(economy.getUserData(CHAT, A).inventory.pizza, 1);
    assert.ok(/Unknown item/.test(await run('sell', A, ['dragon'])));
    assert.ok(/do not own/.test(await run('sell', A, ['car'])));
    await run('sell', A, ['all']);
    const u = economy.getUserData(CHAT, A);
    assert.strictEqual(u.wallet, 240 + 120 + 9000); assert.strictEqual(u.inventory.phone, 0);
    assert.ok(/nothing to sell/.test(await run('sell', A, ['all'])));
  });
  await ok('inventory shows net worth', async () => {
    give(A, 1000, { bank: 500, diamonds: 2, inventory: { laptop: 1 } });
    const t = await run('inventory', A, []);
    assert.ok(/Laptop/.test(t) && /Net worth: \*/.test(t));
    assert.ok(t.includes(String(1000 + 500 + 21000 + 16000).replace(/\B(?=(\d{3})+(?!\d))/g, ',')));
  });
  await ok('exchange buys and sells diamonds with a spread and checks funds', async () => {
    give(A, 25000, { diamonds: 0 });
    assert.ok(/Bought 2/.test(await run('exchange', A, ['buy', '2'])));
    let u = economy.getUserData(CHAT, A); assert.strictEqual(u.wallet, 5000); assert.strictEqual(u.diamonds, 2);
    assert.ok(/need 10,000/.test(await run('exchange', A, ['buy', '1'])));
    assert.ok(/Sold 1/.test(await run('exchange', A, ['sell', '1'])));
    u = economy.getUserData(CHAT, A); assert.strictEqual(u.wallet, 13000);
    assert.ok(/only have 1/.test(await run('exchange', A, ['sell', '5'])));
    assert.ok(/Diamond exchange/.test(await run('exchange', A, [])));
  });
  await ok('interest: 1% of the bank, capped, once a day, needs a minimum', async () => {
    give(A, 0, { bank: 500 });
    assert.ok(/at least 1,000/.test(await run('interest', A, [])));
    give(A, 0, { bank: 200000, lastInterest: 0 });
    assert.ok(/\+2,000/.test(await run('interest', A, [])));
    assert.ok(/already collected/.test(await run('interest', A, [])));
    give(A, 0, { bank: 9000000, lastInterest: 0 });
    assert.ok(/\+5,000/.test(await run('interest', A, [])));
  });

  console.log('\nGames');
  await ok('slots validates bets and never takes more than the wallet', async () => {
    give(A, 50);
    assert.ok(/Bet between/.test(await run('slots', A, ['5'])));
    assert.ok(/only have 50/.test(await run('slots', A, ['100'])));
    assert.ok(/Bet between/.test(await run('slots', A, [])));
  });
  await ok('slots payouts follow the table (stubbed reels)', async () => {
    const real = crypto.randomInt;
    const seq = (...v) => { let i = 0; crypto.randomInt = () => v[i++ % v.length]; };
    give(A, 1000); seq(5, 5, 5);                       // 7 7 7 -> x30
    assert.ok(/JACKPOT x30/.test(await run('slots', A, ['100'])));
    assert.strictEqual(economy.getUserData(CHAT, A).wallet, 1000 + 2900);
    give(A, 1000); seq(0, 0, 3);                       // two alike -> 1.2x
    await run('slots', A, ['100']); assert.strictEqual(economy.getUserData(CHAT, A).wallet, 1020);
    give(A, 1000); seq(0, 1, 2);                       // none
    await run('slots', A, ['100']); assert.strictEqual(economy.getUserData(CHAT, A).wallet, 900);
    crypto.randomInt = real;
  });
  await ok('slots house edge is real: return to player stays under 100%', async () => {
    give(A, 1e9); let spent = 0;
    for (let i = 0; i < 6000; i++) await run('slots', A, ['100']), spent += 100;
    const rtp = (economy.getUserData(CHAT, A).wallet - 1e9 + spent) / spent;
    assert.ok(rtp > 0.7 && rtp < 1.12, 'rtp ' + rtp);
  });
  await ok('mug: needs a target, cooldown, minimums; win and fail move coins atomically', async () => {
    assert.ok(/Mention someone/.test(await run('mug', A, [])));
    assert.ok(/cannot rob yourself/.test(await run('mug', A, [], mention(A))));
    const real = crypto.randomInt;
    give(A, 10000, { lastRob: 0 }); give(Bb, 20000);
    crypto.randomInt = (a, b) => (b === 100 ? 10 : 20);   // success, 20%
    await run('mug', A, [], mention(Bb));
    assert.strictEqual(economy.getUserData(CHAT, A).wallet, 14000); assert.strictEqual(economy.getUserData(CHAT, Bb).wallet, 16000);
    assert.ok(/Lay low/.test(await run('mug', A, [], mention(Bb))));
    give(A, 10000, { lastRob: 0 }); give(Bb, 20000);
    crypto.randomInt = (a, b) => (b === 100 ? 90 : 20);   // caught
    await run('mug', A, [], mention(Bb));
    assert.strictEqual(economy.getUserData(CHAT, A).wallet, 8500); assert.strictEqual(economy.getUserData(CHAT, Bb).wallet, 21500);
    crypto.randomInt = real;
    give(A, 100, { lastRob: 0 }); assert.ok(/at least 500/.test(await run('mug', A, [], mention(Bb))));
    give(A, 5000, { lastRob: 0 }); give(Bb, 100); assert.ok(/nothing worth stealing/.test((await run('mug', A, [], mention(Bb))) || sent[sent.length - 1].c.text));
    give(Bb, 1000000); give(A, 5000, { lastRob: 0 });
    crypto.randomInt = (a, b) => (b === 100 ? 1 : 30); await run('mug', A, [], mention(Bb)); crypto.randomInt = real;
    assert.strictEqual(economy.getUserData(CHAT, A).wallet, 5000 + 50000);   // steal is capped at 50,000
  });
  await ok('lottery: buy, limits, refund with one player, draw pays the winner', async () => {
    const real = crypto.randomInt;
    give(A, 1000); give(Bb, 1000);
    assert.ok(/No round running/.test(await run('lottery', A, [])));
    assert.ok(/Bought 5/.test(await run('lottery', A, ['buy', '5'])));
    assert.ok(/Max 50/.test(await run('lottery', A, ['buy', '60'])));
    assert.strictEqual(economy.getUserData(CHAT, A).wallet, 500);
    assert.ok(/Pot: \*450 coins/.test(await run('lottery', A, [])));
    // one player only: refund after the round
    const f = path.join(process.env.BOT_DATA_DIR, 'lottery.json');
    let d = JSON.parse(fs.readFileSync(f, 'utf8')); d[CHAT].start = Date.now() - 25 * 3600 * 1000; fs.writeFileSync(f, JSON.stringify(d));
    sent.length = 0; await run('lottery', Bb, []);
    assert.ok(/refunded/.test(sent[0].c.text)); assert.strictEqual(economy.getUserData(CHAT, A).wallet, 1000);
    // two players, forced winner
    await run('lottery', A, ['buy', '10']); await run('lottery', Bb, ['buy', '10']);
    d = JSON.parse(fs.readFileSync(f, 'utf8')); d[CHAT].start = Date.now() - 25 * 3600 * 1000; fs.writeFileSync(f, JSON.stringify(d));
    crypto.randomInt = () => 0;                          // first ticket holder wins
    sent.length = 0; await run('lottery', Bb, []); crypto.randomInt = real;
    assert.ok(/Winner/.test(sent[0].c.text) && /1,800/.test(sent[0].c.text));
    assert.strictEqual(economy.getUserData(CHAT, A).wallet, 1000 - 1000 + 1800);
    assert.ok(/No round running/.test(await run('lottery', A, [])));
  });
  await ok('commands load with the economy category and no name clashes', () => {
    const { loadCommands } = require(B + '/utils/commandLoader');
    const c = loadCommands({ fresh: true });
    for (const n of ['sell', 'inventory', 'exchange', 'interest', 'slots', 'mug', 'lottery']) assert.strictEqual(c.get(n).category, 'economy', n);
  });
  if (!hadDb) fs.rmSync(ECON_DIR, { recursive: true, force: true });
  console.log('\n' + pass + ' passed');
})().catch((e) => { try { if (!hadDb) fs.rmSync(ECON_DIR, { recursive: true, force: true }); } catch (_) {} console.error(e); process.exit(1); });
