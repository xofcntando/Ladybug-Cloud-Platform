/**
 * Menu Command — the beta text menu
 *
 * No buttons, no dropdown lists. One beautifully typeset card that renders
 * identically on every WhatsApp build, plus reply-a-number navigation.
 *
 *   .menu                 home card — every section, numbered
 *   .menu <section>       one section, every command with its description
 *   .menu all             the full index, compact
 *   .menu beta            the beta identity card
 *   .menu search <term>   find a command by name or description
 *   .menu page <n>        paged home (only when sections overflow one card)
 *
 * Navigation: reply to the menu message with a section number. In a direct
 * chat a bare number works too. Nothing is ever guessed from unrelated chat.
 */

const config = require('../../config');
const { loadCommands } = require('../../utils/commandLoader');

const BOT_VERSION = 'v2.1.0-beta';
const PER_PAGE = 12;
const STATE_TTL = 10 * 60 * 1000;

/* ------------------------------------------------------------------ design */

const RULE = '\u2500'.repeat(26);
const HEAVY = '\u2501'.repeat(26);

/** Open-ended card top. Closed rules read as boxes; open ones always align. */
const cardTop = () => `\u256d${RULE}`;
const cardFoot = () => `\u2570${RULE}`;
const blockTop = (title) => `\u250f\u2501 ${title}`;
const blockFoot = () => `\u2517${HEAVY}`;
const bar = (line = '') => (line ? `\u2503 ${line}` : '\u2503');

const brand = () => config.brand || 'Ntandomods';
const botName = () => config.botName || 'Ladybug Mini';
const prefix = () => config.prefix || '.';
const owner = () => {
  const o = config.ownerName;
  return (Array.isArray(o) ? o[0] : o) || 'Bot Owner';
};

/** 3h 12m / 4m 08s — short and human. */
function uptime() {
  const s = Math.floor(process.uptime());
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${s}s`;
}

/** One clean line per command description. */
function shortDesc(value, max = 62) {
  let d = String(value || '').replace(/\s+/g, ' ').trim();
  if (!d) return '';
  d = d.replace(/\s*\([^)]*\)\s*$/, '').trim(); // drop a trailing aside
  d = d.split(/\s+[\u2014\u2013]\s+|\s+-\s+/)[0].trim(); // drop the "— detail" tail
  d = d.replace(/[.;,]+$/, '');
  if (d.length > max) {
    const cut = d.slice(0, max);
    const space = cut.lastIndexOf(' ');
    d = `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}\u2026`;
  }
  return d;
}

/* -------------------------------------------------------------- categories */

// Display order is deliberate: the things a new user needs first, the
// privileged sections last.
const CATEGORY_META = {
  general: { emoji: '\ud83e\udded', title: 'General', order: 1 },
  admin: { emoji: '\ud83d\udee1\ufe0f', title: 'Group Admin', order: 2 },
  games: { emoji: '\ud83c\udfae', title: 'Games', order: 3 },
  fun: { emoji: '\ud83c\udfad', title: 'Fun', order: 4 },
  festive: { emoji: '\ud83c\udf84', title: 'Festive', order: 5 },
  prank: { emoji: '\ud83c\udccf', title: 'Prank', order: 6 },
  ladybug: { emoji: '\ud83d\udc1e', title: 'Ladybug', order: 7 },
  premium: { emoji: '\u2b50', title: 'Premium', order: 8 },
  media: { emoji: '\ud83c\udfac', title: 'Media', order: 9 },
  utility: { emoji: '\ud83d\udd27', title: 'Utility', order: 10 },
  economy: { emoji: '\ud83d\udcb0', title: 'Economy', order: 11 },
  ai: { emoji: '\ud83e\udd16', title: 'AI', order: 12 },
  info: { emoji: '\ud83d\udd0e', title: 'Info & Jobs', order: 13 },
  download: { emoji: '\u2b07\ufe0f', title: 'Downloaders', order: 14 },
  anime: { emoji: '\ud83d\udc7e', title: 'Anime', order: 15 },
  textmaker: { emoji: '\ud83d\udd8b\ufe0f', title: 'Textmaker', order: 16 },
  crush: { emoji: '\ud83d\udc98', title: 'Crush', order: 17 },
  group: { emoji: '\ud83d\udd35', title: 'Group', order: 18 },
  owner: { emoji: '\ud83d\udc51', title: 'Owner', order: 19 },
  other: { emoji: '\ud83d\udcc1', title: 'Other', order: 99 },
};

const meta = (key) => CATEGORY_META[key] || { emoji: '\ud83d\udcc1', title: key, order: 50 };

const GAME_NAMES = ['bomb', 'bet', 'horse', 'slots', 'coinflip', 'rps', 'tictactoe', 'fish', 'hunt', 'chop', 'forage', 'rpg'];
const FUN_HIDE = new Set(GAME_NAMES);

/** Group commands by category (main names only, aliases skipped) and sort. */
function collect() {
  const commands = loadCommands();
  const categories = {};

  for (const [name, cmd] of commands) {
    if (cmd.name !== name) continue;
    const category = String(cmd.category || 'other').toLowerCase();
    if (!categories[category]) categories[category] = [];
    categories[category].push(cmd);
  }

  const ordered = Object.keys(categories).sort((a, b) => {
    const ma = meta(a);
    const mb = meta(b);
    return ma.order - mb.order || ma.title.localeCompare(mb.title);
  });

  return { commands, categories, ordered };
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Games live in `fun` in the source tree; present them as their own section. */
function commandsFor(key, categories) {
  if (key === 'games') {
    const fromGames = (categories.games || []).map((c) => c.name);
    const fromFun = (categories.fun || []).map((c) => c.name).filter((n) => GAME_NAMES.includes(n));
    const names = [...new Set([...GAME_NAMES.filter((n) => fromGames.includes(n) || fromFun.includes(n)), ...fromGames])];
    const byName = new Map((categories.games || []).concat(categories.fun || []).map((c) => [c.name, c]));
    return names.map((n) => byName.get(n)).filter(Boolean);
  }
  if (key === 'fun') return (categories.fun || []).filter((c) => !FUN_HIDE.has(c.name));
  return categories[key] || [];
}

const totalCommands = (categories) => Object.values(categories).reduce((n, list) => n + list.length, 0);

/* ------------------------------------------------------------------- cards */

/** The masthead every view shares. */
function masthead() {
  return [
    cardTop(),
    `\u2502 \ud83d\udc1e *${String(botName()).toUpperCase()}*`,
    `\u2502 _beta channel \u00b7 ${BOT_VERSION}_`,
    cardFoot(),
  ].join('\n');
}

/** The stat row: prefix, command count, uptime, owner. */
function stats(total) {
  return [
    `\u26a1 *Prefix* \`${prefix()}\`   \ud83d\udce6 *Commands* \`${total}\``,
    `\u23f1\ufe0f *Uptime* \`${uptime()}\`   \ud83d\udc51 *Owner* \`${owner()}\``,
  ].join('\n');
}

const signature = () => {
  let micro = '';
  try {
    const st = require('../../utils/microstatus').status();
    micro = st.connected ? ` \u00b7 \ud83d\udfe2 Micro connected v${st.version}` : '';
  } catch (_) { /* optional */ }
  return `> \ud83d\udc1e *${botName()}* \u00b7 ${brand()}${micro}`;
};

// A short, honest "start here" row. Only commands that actually exist are
// shown, so the line never advertises something the bot cannot do.
const POPULAR = ['menu', 'ping', 'sticker', 'ai', 'play', 'song', 'daily', 'tagall', 'antilink', 'welcome', 'help'];

function popularLine(commands) {
  const picked = [];
  for (const name of POPULAR) {
    if (commands.has(name) && picked.length < 4) picked.push(`${prefix()}${name}`);
  }
  if (picked.length < 2) return '';
  return `\u2726 *Start here*  ${picked.map((p) => `\`${p}\``).join('  ')}`;
}

/** Home card — every section, numbered, on one page when it fits. */
function homeText(commands, categories, ordered, page = 0) {
  const pages = chunk(ordered, PER_PAGE);
  const safePage = Math.max(0, Math.min(page, pages.length - 1));
  const keys = pages[safePage] || [];
  const total = totalCommands(categories);

  const lines = [masthead(), '', stats(total), ''];

  lines.push(blockTop('\u2756 *SECTIONS*'));
  lines.push(bar());
  keys.forEach((key, i) => {
    const m = meta(key);
    const count = commandsFor(key, categories).length;
    const num = String(safePage * PER_PAGE + i + 1).padStart(2, '0');
    lines.push(bar(`*${num}*  ${m.emoji}  ${m.title}  \u00b7 ${count}`));
  });
  if (safePage + 1 < pages.length) {
    lines.push(bar(`*${String(keys.length + 1).padStart(2, '0')}*  \u27a1\ufe0f  More sections`));
  }
  lines.push(blockFoot());
  lines.push('');

  const start = popularLine(commands);
  if (start) {
    lines.push(start);
    lines.push('');
  }

  lines.push(`\ud83d\udca1 _Reply to this message with a number_`);
  lines.push(`_or type_ \`${prefix()}menu <section>\``);
  lines.push('');
  lines.push(`\`${prefix()}menu all\` \u00b7 \`${prefix()}menu beta\` \u00b7 \`${prefix()}menu search <term>\``);
  lines.push('');
  lines.push(signature());

  return lines.join('\n');
}

/** One section, every command, description on the same line. */
function categoryText(key, categories) {  const list = commandsFor(key, categories);
  const m = meta(key);

  const lines = [
    cardTop(),
    `\u2502 ${m.emoji} *${String(m.title).toUpperCase()}*`,
    `\u2502 _${list.length} command${list.length === 1 ? '' : 's'} \u00b7 prefix \`${prefix()}\`_`,
    cardFoot(),
    '',
    blockTop('\u2756 *COMMANDS*'),
    bar(),
  ];

  for (const c of list) {
    const d = shortDesc(c.description || c.desc);
    lines.push(bar(`\u26a1 *${prefix()}${c.name}*${d ? `\n\u2503    _${d}_` : ''}`));
  }

  lines.push(blockFoot());
  lines.push('');
  lines.push(`\ud83d\udca1 \`${prefix()}menu\` \u2014 all sections   \u00b7   \`${prefix()}menu all\` \u2014 full index`);
  lines.push(signature());

  return lines.join('\n');
}

/** The full index: every section, every command name, no descriptions. */
function fullText(categories, ordered, total) {
  const lines = [masthead(), '', stats(total), ''];

  for (const key of ordered) {
    const list = commandsFor(key, categories);
    if (!list.length) continue;
    const m = meta(key);
    lines.push(blockTop(`${m.emoji} *${String(m.title).toUpperCase()}* \u00b7 ${list.length}`));
    lines.push(bar(list.map((c) => `${prefix()}${c.name}`).join('  ')));
    lines.push(blockFoot());
    lines.push('');
  }

  lines.push(`\ud83d\udca1 \`${prefix()}menu <section>\` for descriptions`);
  lines.push(signature());

  return lines.join('\n');
}

/** Search by command name, alias or description. */
function searchText(term, commands) {
  const q = String(term || '').toLowerCase().trim();
  const hits = [];
  const seen = new Set();

  for (const [name, cmd] of commands) {
    if (seen.has(cmd)) continue;
    const hay = [name, cmd.name, ...(cmd.aliases || []), cmd.description || cmd.desc || '']
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!hay.includes(q)) continue;
    seen.add(cmd);
    hits.push(cmd);
  }

  hits.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const lines = [
    cardTop(),
    `\u2502 \ud83d\udd0e *SEARCH*`,
    `\u2502 _\u201c${term}\u201d \u00b7 ${hits.length} match${hits.length === 1 ? '' : 'es'}_`,
    cardFoot(),
    '',
  ];

  if (!hits.length) {
    lines.push(`No command matches *${term}*.`);
    lines.push('');
    lines.push(`Try \`${prefix()}menu\` to browse the sections.`);
    lines.push('');
    lines.push(signature());
    return lines.join('\n');
  }

  lines.push(blockTop('\u2756 *RESULTS*'));
  lines.push(bar());
  for (const c of hits.slice(0, 40)) {
    const d = shortDesc(c.description || c.desc);
    lines.push(bar(`\u26a1 *${prefix()}${c.name}*${d ? ` \u2014 ${d}` : ''}`));
  }
  if (hits.length > 40) lines.push(bar(`_+${hits.length - 40} more\u2026 narrow your search_`));
  lines.push(blockFoot());
  lines.push('');
  lines.push(signature());

  return lines.join('\n');
}

/** The beta identity card. */
function betaText(total) {
  const lines = [
    cardTop(),
    `\u2502 \ud83d\udc1e *LADYBUG MINI*`,
    `\u2502 _${BOT_VERSION} \u00b7 beta channel_`,
    cardFoot(),
    '',
    `\u26a1 *Prefix* \`${prefix()}\`   \ud83d\udce6 *Commands* \`${total}\``,
    `\ud83e\udde9 *Build* \`beta\`   \ud83c\udfa8 *Theme* \`amber \u00b7 violet\``,
    '',
    blockTop('\u2756 *WHAT BETA MEANS*'),
    bar(),
    bar('Everything is live. Some things'),
    bar('may still change under you.'),
    bar(''),
    bar('\ud83e\udde0  AI \u2014 ask, imagine, gpt'),
    bar('\ud83c\udfb5  Music \u2014 play, song, lyrics'),
    bar('\ud83d\udce5  Downloads \u2014 yt, tiktok, ig'),
    bar('\ud83d\udcd6  Bible \u2014 verse, daily, search'),
    bar('\ud83d\udcb0  Economy \u2014 daily, work, gift'),
    bar('\ud83c\udfae  Games \u2014 bomb, slots, hunt'),
    bar('\ud83d\udee1\ufe0f  Group \u2014 antilink, welcome'),
    bar('\ud83d\udc1e  AutoBio \u2014 rotating about line'),
    blockFoot(),
    '',
    `\ud83d\udca1 \`${prefix()}menu\` \u2014 back to sections`,
    signature(),
  ];

  return lines.join('\n');
}

/* --------------------------------------------------------------- delivery */

function localMenuImage() {
  try {
    const fs = require('fs');
    const path = require('path');
    const f = path.join(__dirname, '../../utils/bot_image.jpg');
    return fs.existsSync(f) ? fs.readFileSync(f) : null;
  } catch (e) {
    return null;
  }
}

function localBetaLogo() {
  try {
    const fs = require('fs');
    const path = require('path');
    const f = path.join(__dirname, '../../assets/ladybug-beta-logo.png');
    return fs.existsSync(f) ? fs.readFileSync(f) : null;
  } catch (e) {
    return null;
  }
}

/* -------------------------------------------------------------- buttons */

/**
 * The card's real buttons.
 *
 * These are not decoration: WhatsApp sends the id back when someone presses
 * one, and handler.js routes that id straight into this command. If the
 * installed Baileys build cannot carry buttons, or gifted-btns is missing, we
 * quietly fall back to the plain card so the menu can never break.
 */
const HOME_BUTTONS = [
  { id: 'menu_all', text: '\u{1F4DA} All commands' },
  { id: 'menu_search', text: '\u{1F50D} Search' },
  { id: 'menu_beta', text: '\u{1F380} Beta' },
  { id: 'menu_ping', text: '\u26A1 Ping' },
];

const SECTION_BUTTONS = [
  { id: 'menu_home', text: '\u{1F3E0} Home' },
  { id: 'menu_all', text: '\u{1F4DA} All commands' },
  { id: 'menu_search', text: '\u{1F50D} Search' },
];

function quickReplies(list) {
  return list.map((b) => ({
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({ display_text: b.text, id: b.id }),
  }));
}

/**
 * Try to send `text` with pressable buttons. Resolves the sent message, or
 * null when buttons are not available so the caller can send a plain card.
 */
async function sendWithButtons(sock, jid, msg, text, list, image) {
  return null; // buttons disabled: menus are always plain text
  /* eslint-disable no-unreachable */
  let mod;
  try {
    mod = require('gifted-btns');
  } catch (_) {
    return null;
  }
  const send = typeof mod.sendButtons === 'function'
    ? mod.sendButtons
    : (typeof mod.default === 'function' ? mod.default : null);
  if (!send) return null;

  const base = {
    text,
    footer: 'Ladybug \u00b7 beta',
    buttons: quickReplies(list),
    headerType: 1,
  };

  // Some builds want an image header, some choke on it. Try both.
  const variants = image ? [{ ...base, image }, base] : [base];
  for (const payload of variants) {
    try {
      // A button message that never gets a key was not delivered: fall back to the plain card.
      const sent = await Promise.race([
        Promise.resolve(send(sock, jid, payload, { quoted: msg })),
        new Promise((_, reject) => setTimeout(() => reject(new Error('button send timed out')), 8000)),
      ]);
      if (sent && sent.key && sent.key.id) return sent;
      if (sent && !sent.key) console.error('[menu] button send returned no key, falling back to plain card');
    } catch (e) {
      console.error('[menu] button send failed, retrying plain:', e.message);
    }
  }
  return null;
}

/**
 * Send one card. Uses the banner image as the caption carrier when the card
 * fits a caption; otherwise sends the banner alone and the card as text, so a
 * long section is never silently truncated by WhatsApp.
 */
async function sendCard(sock, msg, extra, text, { image } = {}) {
  const pic = image === undefined ? localMenuImage() : image;
  const CAPTION_LIMIT = 950;

  if (pic && text.length <= CAPTION_LIMIT) {
    try {
      const sent = await sock.sendMessage(extra.from, { image: pic, caption: text }, { quoted: msg });
      return sent;
    } catch (e) {
      console.error('[menu] image caption failed, sending text:', e.message);
    }
  } else if (pic) {
    try {
      await sock.sendMessage(extra.from, { image: pic }, { quoted: msg });
    } catch (e) {
      console.error('[menu] banner failed:', e.message);
    }
  }

  return sock.sendMessage(extra.from, { text }, { quoted: msg });
}

/* ------------------------------------------------------------ navigation */

// chatId -> { mode, ordered, page, key, msgId, at }
const menuState = new Map();

function remember(chatId, state) {
  menuState.set(String(chatId), { ...state, at: Date.now() });
  // keep the map from growing without bound in long-lived processes
  if (menuState.size > 500) {
    const cutoff = Date.now() - STATE_TTL;
    for (const [k, v] of menuState) if (v.at < cutoff) menuState.delete(k);
  }
}

/** Was this message a reply to the card we sent? */
function isReplyToCard(content, msgId) {
  if (!msgId) return false;
  const ctx = content?.extendedTextMessage?.contextInfo
    || content?.imageMessage?.contextInfo
    || content?.videoMessage?.contextInfo
    || content?.documentMessage?.contextInfo
    || content?.conversation?.contextInfo;
  const stanza = ctx?.stanzaId || ctx?.quotedMessage?.key?.id;
  return String(stanza || '') === String(msgId);
}

async function sendHome(sock, msg, extra, commands, categories, ordered, page = 0) {
  const pages = chunk(ordered, PER_PAGE);
  const safePage = Math.max(0, Math.min(page, pages.length - 1));
  const text = homeText(commands, categories, ordered, safePage);

  // Plain text card only: no buttons, so every WhatsApp client shows the menu.
  const sent = await sendCard(sock, msg, extra, text);
  const msgId = sent?.key?.id || msg?.key?.id || null;

  remember(extra.from, { mode: 'home', ordered, page: safePage, msgId });
  return sent;
}

async function sendCategory(sock, msg, extra, key, categories, ordered) {
  const text = categoryText(key, categories);
  // Plain text card only: no buttons.
  const sent = await sendCard(sock, msg, extra, text);
  const msgId = sent?.key?.id || msg?.key?.id || null;

  remember(extra.from, { mode: 'category', key, ordered, page: 0, msgId });
  return sent;
}

/**
 * Reply-with-a-number navigation.
 * Returns true when the message was consumed as a menu selection.
 */
async function handleMenuNumber(sock, msg, text, extra) {
  const chatId = String(extra.from || msg.key?.remoteJid || '');
  const st = menuState.get(chatId);
  if (!st) return false;

  if (Date.now() - st.at > STATE_TTL) {
    menuState.delete(chatId);
    return false;
  }

  const raw = String(text || '').trim();
  if (!/^\d{1,2}$/.test(raw)) return false;

  // In a group only an actual reply to the card counts, so a stray "2" in
  // conversation is never mistaken for a menu choice.
  const isGroup = String(extra.from || '').endsWith('@g.us');
  if (isGroup && !isReplyToCard(extra.content, st.msgId)) return false;

  const n = parseInt(raw, 10);
  const { commands, categories, ordered } = collect();

  // From inside a section, 0 goes home.
  if (st.mode === 'category') {
    if (n === 0) {
      menuState.delete(chatId);
      await sendHome(sock, msg, extra, commands, categories, ordered, 0);
      return true;
    }
    return false;
  }

  const pages = chunk(st.ordered || ordered, PER_PAGE);
  const pageKeys = pages[st.page || 0] || [];
  const moreIndex = pageKeys.length + 1;

  if (n >= 1 && n <= pageKeys.length) {
    menuState.delete(chatId);
    await sendCategory(sock, msg, extra, pageKeys[n - 1], categories, ordered);
    return true;
  }

  if (n === moreIndex && (st.page || 0) + 1 < pages.length) {
    await sendHome(sock, msg, extra, commands, categories, ordered, (st.page || 0) + 1);
    return true;
  }

  return false;
}

/* --------------------------------------------------------------- command */

module.exports = {
  name: 'menu',
  aliases: ['help', 'commands'],
  category: 'general',
  description: 'Browse every command \u2014 sections, search, full index',
  usage: '.menu [section|all|beta|search <term>]',

  handleMenuNumber,

  async execute(sock, msg, args, extra) {
    try {
      const { commands, categories, ordered: allOrdered } = collect();
      const total = totalCommands(categories);
      const sub = String(args[0] || '').toLowerCase().trim();

      // Owner-only sections are not advertised to everyone.
      const ordered = extra.isOwner ? allOrdered : allOrdered.filter((k) => k !== 'owner');

      // .menu page 2 — paged home
      if (sub === 'page') {
        const page = parseInt(args[1], 10) || 0;
        return await sendHome(sock, msg, extra, commands, categories, ordered, page);
      }

      // .menu / .menu home
      if (!sub || sub === 'home' || sub === 'menu') {
        return await sendHome(sock, msg, extra, commands, categories, ordered, 0);
      }

      // .menu all
      if (sub === 'all' || sub === 'full' || sub === 'list') {
        return await sendCard(sock, msg, extra, fullText(categories, ordered, total));
      }

      // .menu beta
      if (sub === 'beta' || sub === 'logo' || sub === 'about') {
        return await sendCard(sock, msg, extra, betaText(total), { image: localBetaLogo() });
      }

      // .menu search <term>
      if (sub === 'search' || sub === 'find') {
        const term = args.slice(1).join(' ').trim();
        if (!term) {
          return await extra.reply(`\ud83d\udd0e Give me something to look for \u2014 \`${prefix()}menu search sticker\``);
        }
        return await sendCard(sock, msg, extra, searchText(term, commands));
      }

      // .menu <section>
      if (sub === 'owner' && !extra.isOwner) {
        return await extra.reply('\ud83d\udd12 That section is for the bot owner only.');
      }
      if (categories[sub] || sub === 'games') {
        return await sendCategory(sock, msg, extra, sub, categories, ordered);
      }

      return await extra.reply(
        `\u274c Unknown section: *${sub}*\n\nTry \`${prefix()}menu\` to see every section.`
      );
    } catch (error) {
      await extra.reply(`\u274c Error: ${error.message}`);
    }
  },
};
