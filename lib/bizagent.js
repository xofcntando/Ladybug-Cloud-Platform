/*
 * Business AI Agent - a named assistant that answers customers on ONE bot, built from the
 * owner's own business facts.
 *
 * The idea: the owner "inserts basic things" (business name, what they sell, hours, where they
 * are, how to be reached, prices, a few FAQs) and gives the agent a name. From that moment the
 * agent is live ("auto kick"): it is switched on, the bot's auto-respond is switched on, and the
 * business brief is written into the bot settings. Nothing else to configure.
 *
 * Two answering modes, chosen per message:
 *   rules - deterministic answers straight from the facts (hours + open/closed now, prices,
 *           location, contact, what we do, greetings, thanks, goodbye, human hand-off, FAQs).
 *           This works with NO AI key at all, which is the whole point of the $7 pass.
 *   ai    - when the owner has an OpenAI-compatible key saved, open-ended questions are answered
 *           by the model, grounded in the same facts. Any provider failure falls back to rules.
 *
 * Everything is scoped to one bot: config, counters and transcript all live under
 * db.data.bizagent.agents[botId], and nothing here reads another bot's data.
 */
const db = require('./store');
const billing = require('./billing');

const DAY = 86400000;
const MAX_SERVICES = 20;
const MAX_FAQS = 20;
const MAX_TRANSCRIPT = 200;
const MAX_REPLY = 1200;
const MAX_QUESTION = 1000;

/* ------------------------------------------------------------------ storage */

function root() {
  const d = db.data;
  if (!d.bizagent || typeof d.bizagent !== 'object') d.bizagent = { agents: {} };
  if (!d.bizagent.agents || typeof d.bizagent.agents !== 'object') d.bizagent.agents = {};
  return d.bizagent;
}

/** The raw record for a bot, or null. */
function rec(botId) {
  return root().agents[String(botId || '')] || null;
}

/** Every agent a user owns (one per bot). */
function agentsOf(userId) {
  return Object.values(root().agents).filter((r) => r && r.userId === userId);
}

/* ------------------------------------------------------------------ validation */

const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
const bad = (msg, code) => Object.assign(new Error(msg), { status: code || 400 });

/**
 * "08:30" -> 510 minutes past midnight, or null.
 * Deliberately forgiving, because owners type hours loosely: "8", "8:5", "8.30", "8am", "5pm"
 * and "17:00" all work. Anything that is not a real time returns null so the caller can refuse it.
 */
function parseClock(v) {
  let s = String(v == null ? '' : v).trim().toLowerCase();
  if (!s) return null;
  let pm = false;
  let am = false;
  if (/p\.?m\.?$/.test(s)) { pm = true; s = s.replace(/p\.?m\.?$/, '').trim(); }
  else if (/a\.?m\.?$/.test(s)) { am = true; s = s.replace(/a\.?m\.?$/, '').trim(); }
  const m = /^(\d{1,2})(?:[:.](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] === undefined ? 0 : parseInt(m[2], 10);
  if (!Number.isFinite(h) || !Number.isFinite(min) || min > 59) return null;
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 23) return null;
  return h * 60 + min;
}

/** 510 -> "08:30". */
function clockText(mins) {
  const n = ((Math.round(Number(mins) || 0) % 1440) + 1440) % 1440;
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
}

/** A list of services with optional prices. Accepts objects or "Name - $5" strings. */
function cleanServices(input) {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw bad('Services must be a list.');
  const out = [];
  for (const raw of input.slice(0, MAX_SERVICES)) {
    const o = typeof raw === 'string' ? { name: raw } : raw || {};
    const name = str(o.name, 80);
    if (!name) continue;
    const price = str(o.price, 40);
    const note = str(o.note, 120);
    out.push({ name, price, note });
  }
  return out;
}

function cleanFaqs(input) {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw bad('FAQs must be a list.');
  const out = [];
  for (const raw of input.slice(0, MAX_FAQS)) {
    const o = raw || {};
    const q = str(o.q, 160);
    const a = str(o.a, 600);
    if (q && a) out.push({ q, a });
  }
  return out;
}

const DEFAULT_CFG = {
  agentName: 'Assistant',
  businessName: '',
  tagline: '',
  whatWeDo: '',
  open: '08:00',
  close: '17:00',
  days: [1, 2, 3, 4, 5], // 0 = Sunday ... 6 = Saturday
  tzOffsetMin: 120, // minutes ahead of UTC (Harare = 120)
  hoursNote: '',
  location: '',
  phone: '',
  email: '',
  website: '',
  services: [],
  faqs: [],
  tone: 'friendly', // friendly | professional | brief
  escalateTo: '',
  greeting: '',
  signoff: '',
  awayMessage: '',
  maxPerHour: 120,
  cooldownSec: 0,
};

const TONES = ['friendly', 'professional', 'brief'];

/** Validate a partial config against the current one. Throws a 400 on rubbish. */
function cleanCfg(input, cur) {
  const i = input || {};
  const base = Object.assign({}, DEFAULT_CFG, cur || {});
  const out = Object.assign({}, base);

  const setStr = (key, max) => { if (i[key] !== undefined) out[key] = str(i[key], max); };
  setStr('agentName', 40);
  setStr('businessName', 80);
  setStr('tagline', 120);
  setStr('whatWeDo', 800);
  setStr('hoursNote', 200);
  setStr('location', 200);
  setStr('phone', 40);
  setStr('email', 120);
  setStr('website', 160);
  setStr('escalateTo', 40);
  setStr('greeting', 300);
  setStr('signoff', 200);
  setStr('awayMessage', 300);

  if (i.open !== undefined) {
    const m = parseClock(i.open);
    if (m === null) throw bad('Opening time must look like 08:00.');
    out.open = clockText(m);
  }
  if (i.close !== undefined) {
    const m = parseClock(i.close);
    if (m === null) throw bad('Closing time must look like 17:00.');
    out.close = clockText(m);
  }
  if (i.days !== undefined) {
    const list = Array.isArray(i.days) ? i.days : String(i.days).split(',');
    const days = [...new Set(list.map((d) => parseInt(d, 10)).filter((d) => Number.isFinite(d) && d >= 0 && d <= 6))].sort();
    if (!days.length) throw bad('Pick at least one day you are open.');
    out.days = days;
  }
  if (i.tzOffsetMin !== undefined) {
    const n = parseInt(i.tzOffsetMin, 10);
    if (!Number.isFinite(n) || n < -720 || n > 840) throw bad('Time zone offset is out of range.');
    out.tzOffsetMin = n;
  }
  if (i.tone !== undefined) out.tone = TONES.includes(String(i.tone)) ? String(i.tone) : base.tone;
  if (i.maxPerHour !== undefined) {
    const n = parseInt(i.maxPerHour, 10);
    out.maxPerHour = Number.isFinite(n) ? Math.min(300, Math.max(1, n)) : base.maxPerHour;
  }
  if (i.cooldownSec !== undefined) {
    const n = parseInt(i.cooldownSec, 10);
    out.cooldownSec = Number.isFinite(n) ? Math.min(600, Math.max(0, n)) : base.cooldownSec;
  }

  const services = cleanServices(i.services);
  if (services !== undefined) out.services = services;
  const faqs = cleanFaqs(i.faqs);
  if (faqs !== undefined) out.faqs = faqs;

  // The agent needs a name to introduce itself, and the business needs a name to be useful.
  if (!out.agentName) out.agentName = 'Assistant';
  return out;
}

/* ------------------------------------------------------------------ the pass */

function passFor(user) {
  return billing.featureSummary(user, 'bizagent');
}

/** Why this user cannot switch an agent on right now, or null if they can. */
function canStart(user) {
  if (!billing.featureActive(user, 'bizagent')) {
    return `The Business AI Agent is $${billing.cfg.bizagentPriceUsd} per ${billing.cfg.bizagentDays} days. `
      + 'Get the pass first, then fill in your business details and the agent starts answering on its own.';
  }
  return null;
}

/* ------------------------------------------------------------------ lifecycle */

/** The business brief the bot's own auto-respond carries (kept in sync on every save). */
function brief(cfg) {
  const c = cfg || DEFAULT_CFG;
  const lines = [];
  if (c.businessName) lines.push(`Business: ${c.businessName}${c.tagline ? ' - ' + c.tagline : ''}`);
  if (c.whatWeDo) lines.push(`What we do: ${c.whatWeDo}`);
  lines.push(`Opening hours: ${hoursText(c)}`);
  if (c.hoursNote) lines.push(`Hours note: ${c.hoursNote}`);
  if (c.location) lines.push(`Where we are: ${c.location}`);
  if (c.phone) lines.push(`Phone: ${c.phone}`);
  if (c.email) lines.push(`Email: ${c.email}`);
  if (c.website) lines.push(`Website: ${c.website}`);
  if (c.services && c.services.length) {
    lines.push('Services and prices: ' + c.services.map((s) => s.name + (s.price ? ` (${s.price})` : '') + (s.note ? ` - ${s.note}` : '')).join('; '));
  }
  if (c.faqs && c.faqs.length) {
    lines.push('Answers you already know: ' + c.faqs.map((f) => `Q: ${f.q} A: ${f.a}`).join(' | '));
  }
  if (c.escalateTo) lines.push(`Hand over to a person on ${c.escalateTo} when you cannot help.`);
  lines.push(`Your name is ${c.agentName}. Tone: ${c.tone}. Never invent a price, an hour or a promise that is not written above.`);
  return lines.join('\n').slice(0, 1500);
}

/**
 * Create or update the agent for a bot and switch it on ("auto kick").
 * The caller (app.js) has already checked the pass and that the user owns the bot.
 */
function setup(user, bot, body) {
  const b = body || {};
  const now = Date.now();
  const existing = rec(bot.id);
  const cfg = cleanCfg(b.settings || b, existing ? existing.cfg : null);
  if (!cfg.businessName) throw bad('Enter your business name so the agent knows who it works for.');

  const r = existing || {
    botId: bot.id,
    userId: user.id,
    createdAt: now,
    stats: { replies: 0, handoffs: 0, byDay: {}, lastAt: null, hits: [] },
    transcript: [],
  };
  r.userId = user.id;
  r.cfg = cfg;
  r.enabled = true;
  r.updatedAt = now;
  r.activatedAt = r.activatedAt || now;
  if (!r.stats) r.stats = { replies: 0, handoffs: 0, byDay: {}, lastAt: null, hits: [] };
  root().agents[bot.id] = r;

  // Auto-kick: the bot's own auto-respond is switched on with the business brief, so the very
  // next customer message reaches this agent. askWho is off - a shop assistant does not
  // interrogate customers about their age.
  try {
    const waBook = require('./wa-book');
    waBook.setAuto(bot.id, {
      aiReply: {
        enabled: true,
        persona: 'professional',
        personaName: cfg.agentName,
        askWho: false,
        voiceReply: 'off',
        instructions: brief(cfg),
      },
    });
  } catch (e) { /* the agent still answers through the host path if the bot settings cannot be written */ }

  db.save();
  return r;
}

/** Change the settings of an existing agent. */
function update(botId, patch) {
  const r = rec(botId);
  if (!r) throw bad('That bot has no Business AI Agent yet. Set one up first.', 404);
  r.cfg = cleanCfg(patch, r.cfg);
  r.updatedAt = Date.now();
  // Keep the bot's brief in step with the facts.
  try {
    const waBook = require('./wa-book');
    const cur = waBook.autoFor(botId) || {};
    if (cur.aiReply) waBook.setAuto(botId, { aiReply: Object.assign({}, cur.aiReply, { personaName: r.cfg.agentName, instructions: brief(r.cfg) }) });
  } catch (e) { /* best effort */ }
  db.save();
  return r;
}

/** Switch the agent on or off without losing the setup. */
function setEnabled(botId, on) {
  const r = rec(botId);
  if (!r) throw bad('That bot has no Business AI Agent yet. Set one up first.', 404);
  r.enabled = !!on;
  r.updatedAt = Date.now();
  try {
    const waBook = require('./wa-book');
    const cur = waBook.autoFor(botId) || {};
    if (cur.aiReply) waBook.setAuto(botId, { aiReply: Object.assign({}, cur.aiReply, { enabled: !!on }) });
  } catch (e) { /* best effort */ }
  db.save();
  return r;
}

function remove(botId) {
  const r = root();
  const had = !!r.agents[botId];
  delete r.agents[botId];
  if (had) db.save();
  return had;
}

/* ------------------------------------------------------------------ hours */

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The owner's local clock at `now`, as { day, minutes }. */
function localClock(cfg, now) {
  const shifted = new Date((Number(now) || Date.now()) + (Number(cfg.tzOffsetMin) || 0) * 60000);
  return { day: shifted.getUTCDay(), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

/** Is the business open right now? Handles hours that run past midnight. */
function isOpenNow(cfg, now = Date.now()) {
  const c = Object.assign({}, DEFAULT_CFG, cfg || {});
  const { day, minutes } = localClock(c, now);
  const open = parseClock(c.open);
  const close = parseClock(c.close);
  if (open === null || close === null) return false;
  const days = Array.isArray(c.days) && c.days.length ? c.days : DEFAULT_CFG.days;
  if (open === close) return days.includes(day); // 24 hours on the chosen days
  if (open < close) return days.includes(day) && minutes >= open && minutes < close;
  // Past midnight: open late on a chosen day, or still open in the small hours of the next one.
  if (days.includes(day) && minutes >= open) return true;
  const prev = (day + 6) % 7;
  return days.includes(prev) && minutes < close;
}

/** "Monday to Friday, 08:00-17:00" - a human sentence for the hours. */
function hoursText(cfg) {
  const c = Object.assign({}, DEFAULT_CFG, cfg || {});
  const days = Array.isArray(c.days) && c.days.length ? c.days.slice().sort() : DEFAULT_CFG.days;
  const span = days.length === 7 ? 'every day'
    : days.length === 5 && days.join() === '1,2,3,4,5' ? 'Monday to Friday'
      : days.length === 6 && days.join() === '1,2,3,4,5,6' ? 'Monday to Saturday'
        : days.map((d) => DAY_NAMES[d]).join(', ');
  if (c.open === c.close) return `${span}, all day`;
  return `${span}, ${c.open} to ${c.close}`;
}

/** When do we next open? "today at 08:00" / "Monday at 08:00". */
function nextOpenText(cfg, now = Date.now()) {
  const c = Object.assign({}, DEFAULT_CFG, cfg || {});
  const open = parseClock(c.open);
  const days = Array.isArray(c.days) && c.days.length ? c.days : DEFAULT_CFG.days;
  if (open === null) return '';
  const { day, minutes } = localClock(c, now);
  if (days.includes(day) && minutes < open) return `today at ${c.open}`;
  for (let i = 1; i <= 7; i++) {
    const d = (day + i) % 7;
    if (days.includes(d)) return `${i === 1 ? 'tomorrow' : DAY_NAMES[d]} at ${c.open}`;
  }
  return '';
}

/* ------------------------------------------------------------------ text helpers */

const STOP = new Set(('a an the is are was were be been being do does did doing have has had having i you he she it we they me my your his her its our their this that these those of in on at to for with from by as and or but if then than so such not no yes can could would should will shall may might must about into over under again very just also there here what which who whom whose when where why how all any both each few more most other some only own same too s t don now').split(' '));

function normalise(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9'$@.:\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_QUESTION);
}

function tokens(text) {
  return normalise(text).split(' ').filter((w) => w.length > 1 && !STOP.has(w));
}

/** Does the text contain any of these words/phrases? */
function has(text, list) {
  return list.some((w) => (w.includes(' ') ? text.includes(w) : new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(text)));
}

/* ------------------------------------------------------------------ the rules engine */

const INTENTS = {
  handoff: ['human', 'real person', 'a person', 'someone else', 'operator', 'manager', 'supervisor', 'speak to', 'talk to', 'call me', 'phone me', 'complaint', 'complain', 'refund', 'angry', 'manager'],
  greeting: ['hi', 'hie', 'hello', 'hey', 'howzit', 'good morning', 'good afternoon', 'good evening', 'mhoro', 'salut', 'hola', 'yo'],
  thanks: ['thank', 'thanks', 'thx', 'appreciate', 'ndatenda', 'merci', 'tanks'],
  bye: ['bye', 'goodbye', 'good bye', 'see you', 'later', 'cheers', 'chisarai', 'ciao'],
  hours: ['hours', 'open', 'opening', 'close', 'closing', 'closed', 'what time', 'when are you', 'operating', 'business hours', 'available', 'open today'],
  price: ['price', 'prices', 'cost', 'costs', 'how much', 'charge', 'fee', 'fees', 'rate', 'rates', 'quote', 'pay', 'payment'],
  services: ['services', 'service', 'products', 'product', 'sell', 'menu', 'catalogue', 'catalog', 'what do you do', 'what can you do', 'do you have', 'stock'],
  location: ['where', 'location', 'address', 'directions', 'find you', 'shop', 'office', 'branch', 'map', 'located'],
  contact: ['contact', 'phone', 'number', 'email', 'whatsapp', 'call you', 'reach you', 'get in touch'],
  identity: ['who are you', 'your name', 'what is your name', 'who am i talking to', 'are you a bot', 'are you human', 'are you real', 'robot'],
};

/** Pick the best FAQ for a question, or null. Needs a real overlap, not one lucky word. */
function faqMatch(cfg, text) {
  const faqs = (cfg && cfg.faqs) || [];
  if (!faqs.length) return null;
  const words = tokens(text);
  if (!words.length) return null;
  let best = null;
  let bestScore = 0;
  for (const f of faqs) {
    const qw = tokens(f.q);
    if (!qw.length) continue;
    let score = 0;
    for (const w of qw) {
      if (words.includes(w)) score += w.length >= 6 ? 2 : 1;
      else if (w.length >= 5 && words.some((x) => x.startsWith(w.slice(0, 5)))) score += 1;
    }
    const ratio = score / qw.length;
    if (ratio >= 0.6 && score >= 2 && score > bestScore) { best = f; bestScore = score; }
  }
  return best;
}

function money(cfg) {
  return (cfg.services || []).filter((s) => s.price);
}

/** A deterministic answer from the owner's facts, or null when nothing matches. */
function ruleAnswer(cfg, text, now = Date.now()) {
  const c = Object.assign({}, DEFAULT_CFG, cfg || {});
  const t = normalise(text);
  if (!t) return null;
  const open = isOpenNow(c, now);
  const when = nextOpenText(c, now);

  // A person is wanted: stop trying to be clever.
  if (has(t, INTENTS.handoff)) {
    const who = c.escalateTo ? ` I'm passing this to a person now - you can also reach them on ${c.escalateTo}.` : ' I\'m passing this to the team now.';
    return { intent: 'handoff', escalate: true, text: `Of course - let me get a person to help you.${who}` };
  }

  if (has(t, INTENTS.identity)) {
    return { intent: 'identity', text: `I'm ${c.agentName}, the assistant for ${c.businessName || 'this business'}. I can help with ${c.services && c.services.length ? 'our services, prices, ' : ''}hours and how to reach us - or put you through to a person.` };
  }

  if (has(t, INTENTS.hours)) {
    let out = `We're open ${hoursText(c)}.`;
    if (c.hoursNote) out += ` ${c.hoursNote}`;
    out += open ? ' We\'re open right now.' : (when ? ` We're closed at the moment - we open again ${when}.` : ' We\'re closed at the moment.');
    return { intent: 'hours', text: out };
  }

  if (has(t, INTENTS.price)) {
    const priced = money(c);
    if (priced.length) {
      return { intent: 'price', text: 'Here\'s what we charge: ' + priced.map((s) => `${s.name} - ${s.price}`).join('; ') + '.' + (c.services.length > priced.length ? ' Ask me about anything else you saw and I\'ll get you a price.' : '') };
    }
    if (c.services && c.services.length) {
      return { intent: 'price', text: `We offer ${c.services.map((s) => s.name).join(', ')}. Prices depend on what you need - tell me which one and I'll get you an exact figure.` };
    }
    return { intent: 'price', text: `I don't have a price list from ${c.businessName || 'the team'} yet. Tell me what you're after and I'll get someone to quote you.` };
  }

  if (has(t, INTENTS.services)) {
    if (c.services && c.services.length) {
      return { intent: 'services', text: 'We can help with: ' + c.services.map((s) => s.name + (s.price ? ` (${s.price})` : '')).join(', ') + '.' };
    }
    if (c.whatWeDo) return { intent: 'services', text: c.whatWeDo };
    return null;
  }

  if (has(t, INTENTS.location)) {
    if (c.location) return { intent: 'location', text: `You'll find us at ${c.location}.` };
    return null;
  }

  if (has(t, INTENTS.contact)) {
    const bits = [];
    if (c.phone) bits.push(`phone ${c.phone}`);
    if (c.email) bits.push(`email ${c.email}`);
    if (c.website) bits.push(c.website);
    if (bits.length) return { intent: 'contact', text: `You can reach us on ${bits.join(', ')}.` };
    return null;
  }

  const faq = faqMatch(c, t);
  if (faq) return { intent: 'faq', text: faq.a };

  if (has(t, INTENTS.thanks)) {
    return { intent: 'thanks', text: c.signoff || 'You\'re very welcome! Anything else I can help with?' };
  }

  if (has(t, INTENTS.bye)) {
    return { intent: 'bye', text: c.signoff || `Thanks for messaging ${c.businessName || 'us'} - talk soon!` };
  }

  if (has(t, INTENTS.greeting) && t.split(' ').length <= 5) {
    let out = c.greeting || `Hi! You're through to ${c.agentName} at ${c.businessName || 'us'}.`;
    if (!open) out += ` We're closed right now${when ? ` and open again ${when}` : ''}, but I can still help.`;
    return { intent: 'greeting', text: out };
  }

  return null;
}

/** What we say when nothing matched and there is no AI key. */
function fallbackText(cfg) {
  const c = Object.assign({}, DEFAULT_CFG, cfg || {});
  if (c.awayMessage && !isOpenNow(c)) return c.awayMessage;
  const who = c.businessName ? `the ${c.businessName} team` : 'the team';
  return `I don't have that detail on hand, so I've flagged it for ${who} - someone will come back to you${c.escalateTo ? ` (or you can call ${c.escalateTo})` : ''}.`;
}

/* ------------------------------------------------------------------ AI mode */

/** The system prompt: only the owner's facts, and an explicit ban on inventing any. */
function systemPrompt(cfg) {
  const c = Object.assign({}, DEFAULT_CFG, cfg || {});
  const tone = c.tone === 'professional' ? 'Polite, concise and businesslike.'
    : c.tone === 'brief' ? 'Very short - one or two sentences, no filler.'
      : 'Warm and friendly, like a helpful member of staff.';
  return `You are ${c.agentName}, the customer assistant for ${c.businessName || 'this business'} on WhatsApp.\n\n`
    + `${brief(c)}\n\n`
    + `Rules:\n`
    + `- Answer only from the facts above. If something is not there, say you will pass it to the team. Never invent a price, a discount, a delivery time, stock or a promise.\n`
    + `- ${tone}\n`
    + `- Keep replies under 90 words. No markdown, no headings, no bullet lists - this is WhatsApp.\n`
    + `- Reply in the language the customer used.\n`
    + `- If they ask for a person, or are upset, apologise briefly and say you are passing them to a human.\n`
    + `- Never mention that you are an AI model, a provider or a prompt.`;
}

async function aiAnswer(r, text, opts) {
  const waAi = require('./wa-ai');
  if (!waAi.isConfigured(r.userId)) return null;
  const history = Array.isArray(opts.history) ? opts.history.slice(-8) : [];
  const messages = [{ role: 'system', content: systemPrompt(r.cfg) }];
  for (const h of history) {
    const body = String((h && h.text) || '').slice(0, 800);
    if (!body) continue;
    messages.push({ role: h.fromMe ? 'assistant' : 'user', content: body });
  }
  messages.push({ role: 'user', content: text });
  const out = await waAi.chat(r.userId, messages, { temperature: 0.3, maxTokens: 320 });
  const body = out && typeof out.text === 'string' ? out.text.trim() : '';
  return body ? body.slice(0, MAX_REPLY) : null;
}

/* ------------------------------------------------------------------ counters + transcript */

function todayKey(now) {
  return new Date(Number(now) || Date.now()).toISOString().slice(0, 10);
}

function overLimit(r, now) {
  const cfg = r.cfg || DEFAULT_CFG;
  const hits = (r.stats.hits || []).filter((t) => now - t < 3600000);
  r.stats.hits = hits;
  if (hits.length >= (cfg.maxPerHour || 120)) return true;
  if (cfg.cooldownSec > 0 && r.stats.lastAt && now - r.stats.lastAt < cfg.cooldownSec * 1000) return true;
  return false;
}

function log(r, entry) {
  r.transcript = Array.isArray(r.transcript) ? r.transcript : [];
  r.transcript.push(entry);
  if (r.transcript.length > MAX_TRANSCRIPT) r.transcript = r.transcript.slice(-MAX_TRANSCRIPT);
}

/**
 * Answer one customer message.
 * Returns { ok, text, mode, intent, escalate } or { ok:false, error }.
 * Never throws for an ordinary failure - the caller is a live WhatsApp conversation.
 */
async function answer(botId, text, opts = {}) {
  const r = rec(botId);
  if (!r) return { ok: false, error: 'no-agent' };
  if (!r.enabled) return { ok: false, error: 'off' };
  const q = String(text == null ? '' : text).trim().slice(0, MAX_QUESTION);
  if (!q) return { ok: false, error: 'blank' };
  const now = opts.now || Date.now();
  if (overLimit(r, now)) return { ok: false, error: 'limit' };

  const rule = ruleAnswer(r.cfg, q, now);
  let out = null;

  // Structured facts are answered by the rules: exact, instant, and free.
  if (rule) out = { text: rule.text, mode: 'rules', intent: rule.intent, escalate: !!rule.escalate };

  // Everything else goes to the model when there is one.
  if (!out && opts.useAi !== false) {
    try {
      const t = await aiAnswer(r, q, opts);
      if (t) out = { text: t, mode: 'ai', intent: 'ai', escalate: false };
    } catch (e) { out = null; } // provider down: the honest fallback below is better than an error
  }

  if (!out) out = { text: fallbackText(r.cfg), mode: 'rules', intent: 'fallback', escalate: !!r.cfg.escalateTo };

  // Bookkeeping.
  r.stats.replies = (r.stats.replies || 0) + 1;
  r.stats.lastAt = now;
  const day = todayKey(now);
  r.stats.byDay = r.stats.byDay || {};
  r.stats.byDay[day] = (r.stats.byDay[day] || 0) + 1;
  if (out.escalate) r.stats.handoffs = (r.stats.handoffs || 0) + 1;
  r.stats.hits = (r.stats.hits || []).concat(now).slice(-400);
  log(r, { at: now, q: q.slice(0, 400), a: out.text.slice(0, 600), mode: out.mode, intent: out.intent, escalate: !!out.escalate });
  db.save();

  return { ok: true, text: out.text, mode: out.mode, intent: out.intent, escalate: !!out.escalate };
}

/* ------------------------------------------------------------------ views */

/**
 * Try a question without touching the counters or the transcript - the "test it" box in the
 * console. Same answering order as a real message, so what the owner sees is what customers get.
 */
async function preview(botId, text, opts = {}) {
  const r = rec(botId);
  if (!r) return { ok: false, error: 'no-agent' };
  const q = String(text == null ? '' : text).trim().slice(0, MAX_QUESTION);
  if (!q) return { ok: false, error: 'blank' };
  const now = opts.now || Date.now();
  const rule = ruleAnswer(r.cfg, q, now);
  if (rule) return { ok: true, text: rule.text, mode: 'rules', intent: rule.intent, escalate: !!rule.escalate };
  if (opts.useAi !== false) {
    try {
      const t = await aiAnswer(r, q, opts);
      if (t) return { ok: true, text: t, mode: 'ai', intent: 'ai', escalate: false };
    } catch (e) { /* fall through to the honest answer */ }
  }
  return { ok: true, text: fallbackText(r.cfg), mode: 'rules', intent: 'fallback', escalate: !!r.cfg.escalateTo };
}


function transcript(botId, { limit = 50 } = {}) {
  const r = rec(botId);
  if (!r) return [];
  const n = Math.min(MAX_TRANSCRIPT, Math.max(1, parseInt(limit, 10) || 50));
  return (r.transcript || []).slice(-n).reverse();
}

function clearTranscript(botId) {
  const r = rec(botId);
  if (!r) return false;
  r.transcript = [];
  db.save();
  return true;
}

function stats(botId) {
  const r = rec(botId);
  if (!r) return null;
  const s = r.stats || {};
  const byDay = s.byDay || {};
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const key = todayKey(Date.now() - i * DAY);
    last7.push({ day: key, count: byDay[key] || 0 });
  }
  return { replies: s.replies || 0, handoffs: s.handoffs || 0, lastAt: s.lastAt || null, today: byDay[todayKey(Date.now())] || 0, last7 };
}

/** The whole picture for the console: settings, live state, counters. */
function view(botId) {
  const r = rec(botId);
  if (!r) return null;
  return {
    botId: r.botId,
    enabled: !!r.enabled,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt || null,
    cfg: r.cfg,
    open: isOpenNow(r.cfg),
    hoursText: hoursText(r.cfg),
    nextOpen: nextOpenNow(r.cfg),
    stats: stats(botId),
  };
}

function nextOpenNow(cfg) {
  return isOpenNow(cfg) ? '' : nextOpenText(cfg);
}

/** A short "is it live" answer for the bot list. */
function statusOf(botId) {
  const r = rec(botId);
  if (!r) return null;
  return { enabled: !!r.enabled, agentName: r.cfg.agentName, open: isOpenNow(r.cfg), replies: (r.stats && r.stats.replies) || 0 };
}

module.exports = {
  MAX_SERVICES, MAX_FAQS, MAX_TRANSCRIPT, MAX_QUESTION, DEFAULT_CFG, TONES, DAY_NAMES,
  rec, agentsOf, passFor, canStart, setup, update, setEnabled, remove,
  view, statusOf, stats, transcript, clearTranscript,
  answer, ruleAnswer, faqMatch, isOpenNow, hoursText, nextOpenText, brief, systemPrompt,
  fallbackText, cleanCfg, parseClock, clockText, normalise, tokens, preview,
};
