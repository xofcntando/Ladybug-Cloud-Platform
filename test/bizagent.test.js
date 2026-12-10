/*
 * Business AI Agent tests. Plain node, no framework: node test/bizagent.test.js
 * DATA_DIR points at a throwaway directory so the real database is never touched.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-bizagent-'));
process.env.DATA_DIR = TMP;

const db = require('../lib/store');
const billing = require('../lib/billing');
const bizagent = require('../lib/bizagent');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log('  ok  ' + label); }
  else { failed++; console.log('  FAIL ' + label); }
}
function eq(got, want, label) { ok(got === want, `${label} (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`); }
function section(name) { console.log('\n' + name); }

/* ------------------------------------------------------------------ fixtures */

function makeUser(over) {
  const u = Object.assign({
    id: 'u1', username: 'owner', isAdmin: false, coins: 0, bonusCoins: 0,
    plan: 'free', createdAt: Date.now(),
  }, over || {});
  db.data.users = db.data.users || [];
  if (!db.data.users.find((x) => x.id === u.id)) db.data.users.push(u);
  return u;
}

function makeBot(over) {
  const b = Object.assign({ id: 'bot1', userId: 'u1', name: 'Acme Support', createdAt: Date.now(), status: 'stopped' }, over || {});
  db.data.bots = db.data.bots || [];
  db.data.bots.push(b);
  return b;
}

const FACTS = {
  agentName: 'Lara',
  businessName: 'Acme Repairs',
  tagline: 'Fridges, stoves and geysers',
  whatWeDo: 'We repair household appliances across Harare, usually the same day.',
  open: '08:00',
  close: '17:00',
  days: [1, 2, 3, 4, 5],
  tzOffsetMin: 120,
  location: '12 Samora Machel Ave, Harare',
  phone: '+263 77 000 0000',
  email: 'help@acme.co.zw',
  services: [
    { name: 'Fridge repair', price: '$25' },
    { name: 'Stove repair', price: '$20' },
    { name: 'Call-out', price: '$5', note: 'waived if you go ahead' },
  ],
  faqs: [
    { q: 'Do you offer a guarantee?', a: 'Yes - every repair carries a 3-month guarantee on the work.' },
    { q: 'Can you come today?', a: 'Usually yes if you call before 2pm.' },
  ],
  escalateTo: '+263 77 111 1111',
  tone: 'friendly',
};

/* ------------------------------------------------------------------ the pass */

section('the $7 pass');
eq(billing.cfg.bizagentPriceUsd, 7, 'price is $7');
eq(billing.cfg.bizagentDays, 30, 'runs for 30 days');
ok(!!billing.FEATURES.bizagent, 'bizagent is a known feature');
eq(billing.FEATURES.bizagent.field, 'bizagentUntil', 'stored on bizagentUntil');

const user = makeUser();
const bot = makeBot();

const pass0 = bizagent.passFor(user);
eq(pass0.active, false, 'inactive before purchase');
eq(pass0.priceUsd, 7, 'passFor reports the price');
ok(/7/.test(bizagent.canStart(user)), 'canStart explains the price');
ok(/Get the pass first/.test(bizagent.canStart(user)), 'canStart tells them what to do');

// What the admin approval does.
billing.grantFeature(user, 'bizagent', 30);
ok(billing.featureActive(user, 'bizagent'), 'active after the pass is granted');
eq(bizagent.canStart(user), null, 'canStart is clear once paid');

// Admins never need the pass.
ok(billing.featureActive({ id: 'a', isAdmin: true }, 'bizagent'), 'admins always have it');

/* ------------------------------------------------------------------ validation */

section('validation');
const bad = (fn, re, label) => {
  try { fn(); ok(false, label + ' (did not throw)'); }
  catch (e) { ok(re.test(e.message), `${label} (${e.message})`); }
};
bad(() => bizagent.cleanCfg({ open: 'later' }), /08:00/, 'rejects a bad opening time');
bad(() => bizagent.cleanCfg({ close: '25:00' }), /17:00/, 'rejects an impossible hour');
bad(() => bizagent.cleanCfg({ days: [] }), /at least one day/, 'needs at least one open day');
bad(() => bizagent.cleanCfg({ tzOffsetMin: 5000 }), /out of range/, 'rejects a silly time zone');
bad(() => bizagent.cleanCfg({ services: 'nope' }), /list/, 'services must be a list');
bad(() => bizagent.setup(user, bot, { settings: { businessName: '' } }), /business name/, 'setup needs a business name');

const cleaned = bizagent.cleanCfg({ open: '7:5', close: '18:00', days: ['1', 3, 9], tone: 'rude' });
eq(cleaned.open, '07:05', 'pads a short clock');
eq(cleaned.close, '18:00', 'keeps a good clock');
eq(JSON.stringify(cleaned.days), '[1,3]', 'drops out-of-range days');
eq(cleaned.tone, 'friendly', 'falls back to a known tone');
eq(bizagent.clockText(510), '08:30', 'clockText');
eq(bizagent.parseClock('08:30'), 510, 'parseClock');

/* ------------------------------------------------------------------ setup = auto kick */

section('setup and auto-kick');
const r = bizagent.setup(user, bot, { settings: FACTS });
eq(r.enabled, true, 'the agent is switched on by setup');
eq(r.cfg.agentName, 'Lara', 'the agent keeps the name the owner gave it');
eq(r.cfg.businessName, 'Acme Repairs', 'the business name is stored');
eq(bizagent.rec(bot.id).cfg.services.length, 3, 'services are stored');

const waBook = require('../lib/wa-book');
const auto = waBook.autoFor(bot.id) || {};
ok(auto.aiReply && auto.aiReply.enabled === true, 'the bot auto-respond is switched on');
eq(auto.aiReply && auto.aiReply.askWho, false, 'a shop assistant does not interrogate customers');
eq(auto.aiReply && auto.aiReply.personaName, 'Lara', 'the bot carries the agent name');
ok(/Acme Repairs/.test(auto.aiReply && auto.aiReply.instructions), 'the brief carries the business name');
ok(/Fridge repair/.test(auto.aiReply && auto.aiReply.instructions), 'the brief carries the services');

const v = bizagent.view(bot.id);
ok(v && v.cfg && v.enabled, 'view() returns the agent');
eq(v.stats.replies, 0, 'no replies yet');

/* ------------------------------------------------------------------ hours */

section('opening hours');
const mon10 = Date.UTC(2024, 0, 1, 8, 0); // Monday 10:00 in Harare (UTC+2)
const mon07 = Date.UTC(2024, 0, 1, 5, 0); // Monday 07:00 Harare
const sat10 = Date.UTC(2024, 0, 6, 8, 0); // Saturday 10:00 Harare
ok(bizagent.isOpenNow(FACTS, mon10), 'open on a Monday morning');
ok(!bizagent.isOpenNow(FACTS, mon07), 'closed before opening');
ok(!bizagent.isOpenNow(FACTS, sat10), 'closed on a Saturday');
eq(bizagent.hoursText(FACTS), 'Monday to Friday, 08:00 to 17:00', 'hours read as a sentence');
ok(/today at 08:00/.test(bizagent.nextOpenText(FACTS, mon07)), 'says when it opens today');

// Overnight hours must not be nonsense.
const night = { open: '20:00', close: '02:00', days: [5], tzOffsetMin: 120 };
ok(bizagent.isOpenNow(night, Date.UTC(2024, 0, 5, 19, 0)), 'open late on Friday (21:00 Harare)');
ok(bizagent.isOpenNow(night, Date.UTC(2024, 0, 5, 23, 30)), 'still open after midnight (01:30 Sat)');
ok(!bizagent.isOpenNow(night, Date.UTC(2024, 0, 6, 3, 0)), 'closed at 05:00');
eq(bizagent.hoursText({ open: '00:00', close: '00:00', days: [0, 1, 2, 3, 4, 5, 6] }), 'every day, all day', '24/7 reads properly');

/* ------------------------------------------------------------------ the rules engine */

section('rules answers (no AI key needed)');
const ask = (q, at) => bizagent.ruleAnswer(FACTS, q, at || mon10);

const price = ask('how much is a fridge repair');
eq(price.intent, 'price', 'price question is recognised');
ok(/\$25/.test(price.text), 'the answer carries the real price');

const hours = ask('what time do you open');
eq(hours.intent, 'hours', 'hours question is recognised');
ok(/Monday to Friday/.test(hours.text), 'hours answer carries the real hours');
ok(/open right now/.test(hours.text), 'hours answer knows it is open now');
ok(/closed at the moment/.test(ask('what time do you open', sat10).text), 'hours answer knows it is closed');

const loc = ask('where are you located');
eq(loc.intent, 'location', 'location question is recognised');
ok(/Samora Machel/.test(loc.text), 'location answer carries the address');

const contact = ask('what is your phone number');
eq(contact.intent, 'contact', 'contact question is recognised');
ok(/77 000 0000/.test(contact.text), 'contact answer carries the number');

const svc = ask('what services do you offer');
eq(svc.intent, 'services', 'services question is recognised');
ok(/Fridge repair/.test(svc.text), 'services answer lists them');

const who = ask('who are you');
eq(who.intent, 'identity', 'identity question is recognised');
ok(/Lara/.test(who.text) && /Acme Repairs/.test(who.text), 'the agent introduces itself by name');

const hi = ask('hi');
eq(hi.intent, 'greeting', 'a greeting is answered');
ok(/Lara/.test(hi.text), 'the greeting says the agent name');

const handoff = ask('can I speak to a real person');
eq(handoff.intent, 'handoff', 'asking for a human is recognised');
eq(handoff.escalate, true, 'and it escalates');
ok(/111 1111/.test(handoff.text), 'the hand-off gives the escalation number');

const faq = ask('do you offer a guarantee');
eq(faq.intent, 'faq', 'an FAQ is matched');
ok(/3-month/.test(faq.text), 'the FAQ answer is the owner\'s own words');

const faq2 = ask('can you come today');
eq(faq2.intent, 'faq', 'a second FAQ is matched');

eq(ask('what is the capital of France'), null, 'an unrelated question does not match a rule');
eq(bizagent.faqMatch(FACTS, 'is there a warranty'), null, 'a weak FAQ overlap is rejected');

// Word-boundary safety: "this" must not read as "hi".
eq(ask('this is broken'), null, '"this" is not a greeting');

/* ------------------------------------------------------------------ answering + counters */

section('answer() and counters');
(async () => {
  const a1 = await bizagent.answer(bot.id, 'how much is a stove repair', { useAi: false });
  ok(a1.ok, 'answer succeeds');
  eq(a1.mode, 'rules', 'answered from the rules');
  ok(/\$20/.test(a1.text), 'the right price came back');

  const a2 = await bizagent.answer(bot.id, 'do you fix microwaves?', { useAi: false });
  ok(a2.ok, 'an unknown question still gets a reply');
  eq(a2.intent, 'fallback', 'it falls back honestly');
  ok(/flagged it for/.test(a2.text), 'the fallback says it will pass the message on');

  const st = bizagent.stats(bot.id);
  eq(st.replies, 2, 'two replies counted');
  eq(st.today, 2, 'today counted');
  eq(st.last7.length, 7, 'seven-day series');

  const tr = bizagent.transcript(bot.id);
  eq(tr.length, 2, 'both exchanges are in the transcript');
  ok(tr[0].q.indexOf('microwaves') >= 0, 'newest first');

  // Off switch stops everything.
  bizagent.setEnabled(bot.id, false);
  const off = await bizagent.answer(bot.id, 'hello', { useAi: false });
  eq(off.ok, false, 'a paused agent does not answer');
  eq(off.error, 'off', 'and says why');
  bizagent.setEnabled(bot.id, true);

  // Blank and unknown-bot guards.
  eq((await bizagent.answer(bot.id, '   ', { useAi: false })).error, 'blank', 'blank is refused');
  eq((await bizagent.answer('nope', 'hi', { useAi: false })).error, 'no-agent', 'unknown bot is refused');

  // Hourly cap.
  bizagent.update(bot.id, { maxPerHour: 2 });
  bizagent.clearTranscript(bot.id);
  const rec = bizagent.rec(bot.id);
  rec.stats.hits = [];
  await bizagent.answer(bot.id, 'hi', { useAi: false });
  await bizagent.answer(bot.id, 'hi', { useAi: false });
  const capped = await bizagent.answer(bot.id, 'hi', { useAi: false });
  eq(capped.error, 'limit', 'the hourly cap holds');
  bizagent.update(bot.id, { maxPerHour: 120 });

  /* ---------------------------------------------------------------- preview */

  section('preview (the test box)');
  const before = bizagent.stats(bot.id).replies;
  const p = await bizagent.preview(bot.id, 'where are you?', { useAi: false, now: mon10 });
  ok(p.ok, 'preview answers');
  ok(/Samora Machel/.test(p.text), 'preview gives the real answer');
  eq(bizagent.stats(bot.id).replies, before, 'preview does not touch the counters');

  /* ---------------------------------------------------------------- updates */

  section('editing later');
  bizagent.update(bot.id, { services: [{ name: 'Microwave repair', price: '$15' }] });
  const after = await bizagent.preview(bot.id, 'how much for a microwave', { useAi: false, now: mon10 });
  ok(/\$15/.test(after.text), 'an edited service is used straight away');
  ok(/Microwave repair/.test(after.text), 'and named correctly');

  const auto2 = waBook.autoFor(bot.id) || {};
  ok(/Microwave repair/.test(auto2.aiReply.instructions), 'the bot brief follows the edit');

  /* ---------------------------------------------------------------- brief + prompt */

  section('the brief and the AI prompt');
  const brief = bizagent.brief(FACTS);
  ok(/Acme Repairs/.test(brief), 'brief names the business');
  ok(/Monday to Friday/.test(brief), 'brief carries the hours');
  ok(/Never invent a price/.test(brief), 'brief forbids invention');
  ok(brief.length <= 1500, 'brief fits the 1500-char bot field');

  const sys = bizagent.systemPrompt(FACTS);
  ok(/Lara/.test(sys), 'prompt names the agent');
  ok(/Never invent/.test(sys), 'prompt forbids invention');
  ok(/WhatsApp/.test(sys), 'prompt knows the channel');
  ok(/under 90 words/.test(sys), 'prompt caps length');

  /* ---------------------------------------------------------------- scoping */

  section('one agent per bot');
  const bot2 = makeBot({ id: 'bot2', name: 'Second' });
  eq(bizagent.rec(bot2.id), null, 'a second bot has no agent');
  bizagent.setup(user, bot2, { settings: Object.assign({}, FACTS, { agentName: 'Sam', businessName: 'Other Co' }) });
  eq(bizagent.rec(bot2.id).cfg.agentName, 'Sam', 'the second bot has its own agent');
  eq(bizagent.rec(bot.id).cfg.agentName, 'Lara', 'the first agent is untouched');
  eq(bizagent.agentsOf(user.id).length, 2, 'both belong to the user');

  ok(bizagent.remove(bot2.id), 'remove works');
  eq(bizagent.rec(bot2.id), null, 'the agent is gone');

  /* ---------------------------------------------------------------- done */

  console.log(`\n${passed} passed, ${failed} failed`);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* temp dir */ }
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('\nUNEXPECTED ERROR:', e);
  process.exit(1);
});
