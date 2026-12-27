/** Contact book (bot + user numbers saved before replying) and invite gifts. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ECON = path.join(__dirname, '..', 'bots', 'ladybug', 'database', 'economy.json');
const hadEcon = fs.existsSync(ECON);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-invite-'));
process.env.BOT_DATA_DIR = dir;

const B = path.join(__dirname, '..', 'bots', 'ladybug');
const book = require(B + '/utils/contactBook');
const invites = require(B + '/utils/invites');
const flow = require(B + '/utils/inviteFlow');
const economy = require(B + '/utils/economy');
let pass = 0;
const ok = async (n, fn) => { await fn(); pass++; console.log('  \u2713 ' + n); };
const sent = [];
const sock = { user: { id: '15550001111:7@s.whatsapp.net', lid: '999111@lid', name: 'Ladybug Mini' }, sendMessage: async (to, c) => { sent.push({ to, c }); } };
const J = (n) => n + '@s.whatsapp.net';
const mkExtra = (sender, from) => { const replies = []; return { sender, from: from || sender, isGroup: false, isOwner: false, pushName: 'Tester', reply: async (t) => replies.push(t), replies }; };
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const cmd = (n) => require(B + '/commands/ladybug/' + n);

(async () => {
  console.log('\nContact book');
  await ok('saves the bot number on its own', () => {
    book.saveSelf(sock);
    assert.strictEqual(load('contacts.json').bot.number, '15550001111');
    assert.strictEqual(load('contacts.json').bot.lid, '999111@lid');
  });
  await ok('saves a new sender on disk before anything replies', () => {
    const r = book.ensureSaved(sock, { sender: J('263771000001'), isGroup: false, pushName: 'Tendai' });
    assert.ok(r.isNew && r.saved);
    const u = load('contacts.json').users['263771000001'];
    assert.strictEqual(u.name, 'Tendai'); assert.strictEqual(u.jid, J('263771000001'));
  });
  await ok('repeat messages do not duplicate and count up', () => {
    const r = book.ensureSaved(sock, { sender: J('263771000001'), isGroup: false, pushName: 'Tendai' });
    assert.ok(!r.isNew); assert.strictEqual(book.get('263771000001').msgs, 2); assert.strictEqual(book.count(), 1);
  });
  await ok('LID senders are kept and resolved to the phone number', () => {
    book.saveUser({ jid: J('263771000002'), lid: '88001@lid' });
    assert.strictEqual(book.resolveNumber('88001@lid'), '263771000002');
    assert.strictEqual(book.saveUser({ jid: '77001@lid' }).record.lidOnly, true);
  });
  await ok('the bot\'s own messages never become a user', () => {
    const before = book.count(); book.ensureSaved(sock, { sender: J('15550001111'), fromMe: true });
    assert.strictEqual(book.count(), before);
  });
  await ok('vCard and export are valid', () => {
    assert.ok(book.vcard('Tendai', '263771000001').includes('waid=263771000001'));
    assert.ok(book.exportVcf().includes('BEGIN:VCARD'));
  });
  await ok('a failed disk write is reported, not thrown', () => {
    book._reset(); const real = fs.renameSync; fs.renameSync = () => { throw new Error('disk full'); };
    const r = book.saveUser({ jid: J('263771000009') }); fs.renameSync = real;
    assert.strictEqual(r.saved, false); assert.ok(book.stats.failures > 0);
    book._reset();
  });

  console.log('\nInvite codes and rewards');
  const A = '263771000001', Bn = '263771000002';
  await ok('code is stable, well formed and the link uses the bot number', () => {
    const c = invites.codeFor(A, J(A));
    assert.ok(/^LB-[A-HJ-NP-Z2-9]{6}$/.test(c)); assert.strictEqual(invites.codeFor(A), c);
    assert.ok(invites.linkFor(c).startsWith('https://wa.me/15550001111?text='));
    assert.strictEqual(invites.extractCode('hi i was invited with code ' + c.toLowerCase()), c);
  });
  await ok('a new user redeeming the code credits the inviter and notifies them', async () => {
    book.saveUser({ jid: J('263771000003'), name: 'Rudo' });
    const code = invites.codeFor(A);
    const r = await flow.onDm(sock, { sender: J('263771000003'), body: 'Hi Ladybug! I was invited with code ' + code, name: 'Rudo' });
    assert.ok(r.ok, JSON.stringify(r));
    assert.strictEqual(r.total, 1); assert.ok(r.milestone && r.milestone.at === 1);
    assert.ok(sent.some((m) => m.to === J(A) && /joined Ladybug/.test(m.c.text)));
    assert.ok(sent.some((m) => m.to === J('263771000003') && /Welcome/.test(m.c.text)));
    assert.strictEqual(invites.stats(A).pendingCoins, 500 + 250);
  });
  await ok('the same person cannot be invited twice or by themselves, loops are blocked', () => {
    const code = invites.codeFor(A);
    assert.strictEqual(invites.redeemCode('263771000003', code).reason, 'already-invited');
    assert.strictEqual(invites.redeemCode(A, code).reason, 'self');
    const cB = invites.codeFor('263771000003');
    assert.strictEqual(invites.redeemCode(A, cB).reason, 'loop');
    assert.strictEqual(invites.redeemCode('263771000050', 'LB-NOPE22').reason, 'unknown-code');
  });
  await ok('people the bot has known for days do not count as new', () => {
    book.saveUser({ jid: J('263771000060') });
    book.get('263771000060').firstSeen = Date.now() - 5 * 86400000;
    assert.strictEqual(invites.redeemCode('263771000060', invites.codeFor(A)).reason, 'not-new');
  });
  await ok('adding people to a group rewards the adder', async () => {
    const rs = await flow.onGroupAdd(sock, { id: '1@g.us', action: 'add', author: J(A), participants: [J('263771000070'), { id: J('263771000071') }, J(A)] });
    assert.strictEqual(rs.length, 2); assert.strictEqual(invites.stats(A).total, 3);
    assert.ok(invites.stats(A).reached.includes(3));
  });
  await ok('daily cap stops runaway farming', () => {
    invites.setSetting('dailyCap', 3);
    assert.strictEqual(invites.redeemCode('263771000080', invites.codeFor(A)).reason, 'daily-cap');
    invites.setSetting('dailyCap', 20);
  });
  await ok('switching rewards off blocks credit', () => {
    invites.setSetting('enabled', false);
    assert.strictEqual(invites.redeemCode('263771000081', invites.codeFor(A)).reason, 'off');
    invites.setSetting('enabled', true);
  });

  console.log('\nCommands');
  await ok('.invitebot shows code + link, .invitestats shows totals', async () => {
    const e = mkExtra(J(A)); await cmd('invitebot').execute(sock, {}, [], e);
    assert.ok(/LB-/.test(e.replies[0]) && /wa\.me/.test(e.replies[0]));
    const e2 = mkExtra(J(A)); await cmd('invitestats').execute(sock, {}, [], e2);
    assert.ok(/People invited: \*3\*/.test(e2.replies[0]));
  });
  await ok('.usecode works for a new user and rejects bad codes', async () => {
    book.saveUser({ jid: J('263771000090'), name: 'New' });
    const e = mkExtra(J('263771000090')); await cmd('usecode').execute(sock, {}, [invites.codeFor(Bn)], e);
    assert.ok(/Welcome/.test(e.replies[0]));
    const e2 = mkExtra(J('263771000091')); await cmd('usecode').execute(sock, {}, ['LB-ZZZZZZ'], e2);
    assert.ok(/does not exist/.test(e2.replies[0]));
  });
  await ok('.claimgift pays coins and diamonds into the wallet once', async () => {
    const chat = '120363@g.us';
    const before = economy.getUserData(chat, J(A)).wallet;
    const pending = invites.stats(A).pendingCoins;
    const e = mkExtra(J(A), chat); await cmd('claimgift').execute(sock, {}, [], e);
    assert.ok(/Gift collected/.test(e.replies[0]));
    const u = economy.getUserData(chat, J(A));
    assert.strictEqual(u.wallet, before + pending); assert.ok(u.diamonds >= 1);
    const e2 = mkExtra(J(A), chat); await cmd('claimgift').execute(sock, {}, [], e2);
    assert.ok(/empty/.test(e2.replies[0]));
  });
  await ok('owner tools: .setinvite and .invitebonus are owner-gated', async () => {
    const e = mkExtra(J(A)); await cmd('setinvite').execute(sock, {}, ['coins', '900'], e);
    assert.strictEqual(e.replies[0], 'Owner only.');
    const o = mkExtra(J('15550001111')); o.isOwner = true;
    await cmd('setinvite').execute(sock, {}, ['coins', '900'], o);
    assert.strictEqual(invites.settings().coins, 900);
    const msg = { message: { extendedTextMessage: { contextInfo: { mentionedJid: [J(Bn)] } } } };
    await cmd('invitebonus').execute(sock, msg, ['@x', '1000', '2'], o);
    assert.strictEqual(invites.stats(Bn).pendingCoins >= 1000, true);
  });
  await ok('.botcontact sends a contact card, .contacts reports', async () => {
    const e = mkExtra(J(A)); const out = []; const s2 = Object.assign({}, sock, { sendMessage: async (t, c) => out.push(c) });
    await cmd('botcontact').execute(s2, {}, [], e);
    assert.ok(out[0].contacts.contacts[0].vcard.includes('15550001111'));
    const o = mkExtra(J('15550001111')); o.isOwner = true; await cmd('contacts').execute(sock, {}, [], o);
    assert.ok(/Bot number: \+15550001111/.test(o.replies[0]));
  });
  console.log('\nUnlocks');
  const U = require(B + '/utils/unlocks');
  const U1 = '263771000099';
  await ok('a brand new person has everything locked and sees progress', async () => {
    book.saveUser({ jid: J(U1), name: 'Newbie' });
    const e = mkExtra(J(U1)); await cmd('luckyspin').execute(sock, {}, [], e);
    assert.ok(/locked/.test(e.replies[0]) && /0\/1 invites/.test(e.replies[0]));
    const e2 = mkExtra(J(U1)); await cmd('unlocks').execute(sock, {}, [], e2);
    assert.ok((e2.replies[0].match(/🔒/g) || []).length === U.PERKS.length);
  });
  await ok('activity unlocks check-in; streak pays and cannot be repeated the same day', async () => {
    for (let i = 0; i < 20; i++) book.saveUser({ jid: J(U1) });
    const chat = U1 + '@s.whatsapp.net';
    const e = mkExtra(J(U1)); await cmd('checkin').execute(sock, {}, [], e);
    assert.ok(/Checked in/.test(e.replies[0]) && /Streak: \*1\*/.test(e.replies[0]), e.replies[0]);
    const e2 = mkExtra(J(U1)); await cmd('checkin').execute(sock, {}, [], e2);
    assert.ok(/already checked in/.test(e2.replies[0]));
  });
  await ok('streak continues the next day, resets after a gap, 7th day gives a bonus', () => {
    const f = JSON.parse(fs.readFileSync(path.join(dir, 'unlocks.json'), 'utf8'));
    const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
    U._reset(); const d = require('fs'); 
    const u = JSON.parse(d.readFileSync(path.join(dir, 'unlocks.json'), 'utf8')); u.users[U1].lastCheckin = day(1); u.users[U1].streak = 6;
    d.writeFileSync(path.join(dir, 'unlocks.json'), JSON.stringify(u)); U._reset();
    const r = U.checkin(J(U1)); assert.strictEqual(r.streak, 7); assert.ok(r.bonus && r.diamonds === 1);
    const u2 = JSON.parse(d.readFileSync(path.join(dir, 'unlocks.json'), 'utf8')); u2.users[U1].lastCheckin = day(3);
    d.writeFileSync(path.join(dir, 'unlocks.json'), JSON.stringify(u2)); U._reset();
    assert.strictEqual(U.checkin(J(U1)).streak, 1);
  });
  await ok('invites unlock perks, newly opened ones are announced to the inviter', async () => {
    assert.deepStrictEqual(U.newlyUnlocked({ invites: 0, msgs: 0 }, { invites: 1, msgs: 0 }).map((p) => p.id), ['spin']);
    assert.deepStrictEqual(U.newlyUnlocked({ invites: 2, msgs: 0 }, { invites: 3, msgs: 0 }).map((p) => p.id), ['daily']);
    sent.length = 0;
    invites.setSetting('dailyCap', 50);
    const code = invites.codeFor(U1, J(U1));
    book.saveUser({ jid: J('263771000100') });
    const r = invites.redeemCode('263771000100', code); assert.ok(r.ok);
    await flow.announce(sock, r, 'Friend');
    assert.ok(sent.some((m) => /Unlocked/.test(m.c.text) && /luckyspin/.test(m.c.text)));
  });
  await ok('lucky spin pays once per 24h and then shows the wait', async () => {
    const chat = 'spinchat@g.us';
    const e = mkExtra(J(U1), chat); await cmd('luckyspin').execute(sock, {}, [], e);
    assert.ok(/Lucky Spin/.test(e.replies[0]), e.replies[0]);
    assert.ok(economy.getUserData(chat, J(U1)).wallet >= 100);
    const e2 = mkExtra(J(U1), chat); await cmd('luckyspin').execute(sock, {}, [], e2);
    assert.ok(/Come back in/.test(e2.replies[0]));
  });
  await ok('high tiers stay locked until BOTH invites and messages are met', async () => {
    const e = mkExtra(J(U1)); await cmd('mysterybox').execute(sock, {}, [], e);
    assert.ok(/locked/.test(e.replies[0]) && /invites/.test(e.replies[0]) && /messages/.test(e.replies[0]));
    const e2 = mkExtra(J(U1)); await cmd('legendcrate').execute(sock, {}, [], e2);
    assert.ok(/locked/.test(e2.replies[0]));
  });
  await ok('prize tables stay inside their ranges', () => {
    for (let i = 0; i < 300; i++) {
      const sp = U.spin(); assert.ok(sp.coins >= 100 && sp.coins <= 5000);
      const m = U.mystery(); assert.ok(m.coins >= 1000 && m.coins <= 5000 && m.diamonds <= 3);
      const c = U.crate(); assert.ok(c.coins >= 20000 && c.coins <= 60000 && c.diamonds >= 10 && c.diamonds <= 25);
    }
    assert.strictEqual(U.dailyGift(0).coins, 300); assert.strictEqual(U.dailyGift(500).coins, 5300);
  });
  await ok('title is sanitised and gated; card, badges and activity messages work', async () => {
    assert.ok(!U.setTitle(J(U1), 'x').ok);
    assert.strictEqual(U.setTitle(J(U1), 'Bug  @everyone http://evil.io Boss').title, 'Bug everyone Boss');
    const e = mkExtra(J(U1)); await cmd('ladybugcard').execute(sock, {}, [], e);
    assert.ok(/Ladybug card/.test(e.replies[0]) && /Bug everyone Boss/.test(e.replies[0]));
    const e2 = mkExtra(J(U1)); await cmd('badges').execute(sock, {}, [], e2);
    assert.ok(/Newcomer/.test(e2.replies[0]));
    sent.length = 0; await flow.onActivity(sock, { sender: J('263771000555'), msgs: 20 });
    book.saveUser({ jid: J('263771000555') });
    for (let i = 0; i < 19; i++) book.saveUser({ jid: J('263771000555') });
    sent.length = 0; await flow.onActivity(sock, { sender: J('263771000555'), msgs: 20 });
    assert.ok(sent.some((m) => /checkin/.test(m.c.text)));
  });
  await ok('handler and index wire the contact book before replying', () => {
    const h = fs.readFileSync(B + '/handler.js', 'utf8');
    assert.ok(h.indexOf('contactBook.ensureSaved') > 0 && h.indexOf('contactBook.ensureSaved') < h.indexOf('pmblocker.handleDm'));
    assert.ok(fs.readFileSync(B + '/index.js', 'utf8').includes('saveSelf(sock)'));
  });
  if (!hadEcon) { try { fs.rmSync(path.dirname(ECON), { recursive: true, force: true }); } catch (_) {} }
  console.log('\n' + pass + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
