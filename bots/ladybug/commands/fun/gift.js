/**
 * Gift commands — send coins, items and greeting cards to other members.
 *
 *   {p}gift @user <amount>     send coins        (1k / 1.5m / 2b / all supported)
 *   {p}gift @user <item>       send a shop item from your inventory
 *   {p}gifts                   gift catalogue (coins + items)
 *   {p}giftcard @user <text>   greeting card image, drawn by the Ladybug API
 *   {p}giftbox                 gifts you sent / received in this chat
 *
 * Coins move through utils/economy.transfer() so balances stay consistent with
 * .balance, .daily, .bet and the rest of the economy. Items move between the
 * two users' `inventory` maps. Every transfer is written to database/gifts.json
 * so .giftbox can show a history.
 *
 * Made under Ntandomods.
 */

const fs = require('fs');
const path = require('path');
const config = require('../../config');
const economy = require('../../utils/economy');
const nameCache = require('../../utils/nameCache');

const { SHOP, transfer, getUserData, updateUser, fmtCoins } = economy;

const DATA_DIR = process.env.BOT_DATA_DIR || path.join(__dirname, '..', '..', 'database');
const LEDGER_PATH = path.join(DATA_DIR, 'gifts.json');

const LB_BASE = String(process.env.LB_API_URL || config.lbApiUrl || 'https://lbapi.ntando.bbroot.com').replace(/\/$/, '');
const LB_KEY = String(
  process.env.LB_API_KEY ||
    config.lbApiKey ||
    'tJyeFheOnSRzZUx7+8qr2T7S4l6x4l/e91MDv43wCY8='
).trim();

const MAX_GIFT = 1000000000000; // 1 trillion, same ceiling as the bomb table
const MIN_GIFT = 1;
const LEDGER_LIMIT = 40; // entries kept per chat

/* ------------------------------------------------------------------ */
/* tiny helpers                                                        */
/* ------------------------------------------------------------------ */

function px() {
  return config.prefix;
}

/** Context info of whatever message shape the user sent. */
function ctxOf(msg) {
  const m = msg?.message || {};
  return (
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.stickerMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    m.audioMessage?.contextInfo ||
    {}
  );
}

/** JID of the person being gifted: mention first, then reply target. */
function targetOf(msg) {
  const ctx = ctxOf(msg);
  const mentioned = ctx.mentionedJid || [];
  if (mentioned.length) return mentioned[0];
  if (ctx.participant) return ctx.participant;
  return '';
}

function numOf(jid) {
  return String(jid || '').split('@')[0].split(':')[0];
}

/**
 * Drop the "@2557..." tokens WhatsApp puts in the body for every mention.
 * Only tokens that actually belong to a mentioned JID are removed, so a bare
 * number like "12000" (a real amount) is never mistaken for a mention.
 */
function stripMentions(args, msg) {
  const mentioned = new Set((ctxOf(msg).mentionedJid || []).map(numOf).filter(Boolean));
  return (args || []).filter((arg) => {
    const token = String(arg);
    if (!token.startsWith('@')) return true;
    return !mentioned.has(numOf(token.slice(1)));
  });
}

/** Friendly name for a JID: cached name → group pushName → phone number. */
function displayName(jid, extra) {
  const cached = nameCache.lookupName(jid);
  if (cached) return cached;
  const participants = extra?.groupMetadata?.participants || [];
  const found = participants.find((p) => p.id === jid || numOf(p.id) === numOf(jid));
  const pname = found?.name || found?.notify || found?.verifiedName;
  if (pname) return pname;
  return `+${numOf(jid)}`;
}

/**
 * Parse "500", "1,200", "1k", "2.5k", "3m", "1b", "all".
 * Returns a positive integer or 0 when it is not a number at all.
 */
function parseAmount(raw, wallet) {
  const s = String(raw || '').trim().toLowerCase().replace(/,/g, '');
  if (!s) return 0;
  if (s === 'all' || s === 'max') return Math.max(0, Math.floor(Number(wallet) || 0));

  const m = s.match(/^(\d+(?:\.\d+)?)\s*(k|m|b|t)?$/);
  if (!m) return 0;
  const mult = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2]] || 1;
  const value = Math.floor(parseFloat(m[1]) * mult);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Find a shop item by id or loose name match. */
function findItem(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  return (
    SHOP.find((item) => item.id === q) ||
    SHOP.find((item) => item.name.toLowerCase().replace(/[^a-z]/g, '').includes(q.replace(/[^a-z]/g, ''))) ||
    null
  );
}

/* ------------------------------------------------------------------ */
/* gift ledger                                                         */
/* ------------------------------------------------------------------ */

function loadLedger() {
  try {
    if (!fs.existsSync(LEDGER_PATH)) return {};
    const raw = JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf-8') || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function saveLedger(db) {
  try {
    fs.mkdirSync(path.dirname(LEDGER_PATH), { recursive: true });
    fs.writeFileSync(LEDGER_PATH, JSON.stringify(db, null, 2));
  } catch (e) {
    console.log('[gift] ledger save failed:', e.message);
  }
}

function recordGift(chatId, from, to, kind, label, amount) {
  const db = loadLedger();
  if (!db[chatId] || !Array.isArray(db[chatId])) db[chatId] = [];
  db[chatId].push({ from, to, kind, label, amount, at: Date.now() });
  if (db[chatId].length > LEDGER_LIMIT) db[chatId] = db[chatId].slice(-LEDGER_LIMIT);
  saveLedger(db);
}

function giftStats(chatId, jid) {
  const list = loadLedger()[chatId] || [];
  const sent = list.filter((g) => g.from === jid);
  const received = list.filter((g) => g.to === jid);
  return {
    sent,
    received,
    sentCoins: sent.filter((g) => g.kind === 'coins').reduce((s, g) => s + (g.amount || 0), 0),
    receivedCoins: received.filter((g) => g.kind === 'coins').reduce((s, g) => s + (g.amount || 0), 0),
  };
}

/* ------------------------------------------------------------------ */
/* gift card image (Ladybug API /v1/cards/quote)                       */
/* ------------------------------------------------------------------ */

async function fetchGiftCard(text, author, picUrl) {
  if (!LB_KEY) return null;
  const url = new URL(`${LB_BASE}/v1/cards/quote`);
  url.searchParams.set('text', String(text).slice(0, 400));
  url.searchParams.set('author', String(author).slice(0, 60));
  url.searchParams.set('theme', 'dark');
  if (picUrl) url.searchParams.set('pic', picUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(url, {
      headers: { 'X-API-Key': LB_KEY, Accept: 'image/png' },
      signal: controller.signal,
    });
    if (!res.ok) {
      console.log('[gift] card api HTTP', res.status);
      return null;
    }
    const type = String(res.headers.get('content-type') || '');
    if (!type.includes('image')) {
      console.log('[gift] card api returned', type || 'unknown type');
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 1024 ? buf : null;
  } catch (e) {
    console.log('[gift] card api failed:', e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* shared text                                                         */
/* ------------------------------------------------------------------ */

function catalogText() {
  const p = px();
  const items = SHOP.map((item) => `  ${item.emoji} ${item.name.replace(/^\S+\s/, '')} — ${fmtCoins(item.price)} coins`).join('\n');
  return (
    `🎁 *LADYBUG GIFT CATALOGUE*\n\n` +
    `*Coins* — straight from your wallet to theirs:\n` +
    `  ${p}gift @user 500\n` +
    `  ${p}gift @user 2.5k\n` +
    `  ${p}gift @user all\n\n` +
    `*Items* — anything you already own:\n` +
    `  ${p}gift @user pizza\n\n` +
    `*Shop items you can buy and gift:*\n${items}\n\n` +
    `*Greeting card* — a picture, not just text:\n` +
    `  ${p}giftcard @user Happy birthday!\n\n` +
    `*History* — what you have sent and received:\n` +
    `  ${p}giftbox\n\n` +
    `Tip: reply to someone's message with ${p}gift 500 and it goes to them.`
  );
}

function usageText() {
  const p = px();
  return (
    `🎁 *How to gift*\n\n` +
    `• ${p}gift @user <amount> — send coins\n` +
    `• ${p}gift @user <item> — send an item you own\n` +
    `• ${p}gifts — see everything you can send\n` +
    `• ${p}giftcard @user <message> — send a greeting card\n` +
    `• ${p}giftbox — your gift history\n\n` +
    `You can also reply to a message instead of mentioning.`
  );
}

/* ------------------------------------------------------------------ */
/* commands                                                            */
/* ------------------------------------------------------------------ */

const gift = {
  name: 'gift',
  aliases: ['sendgift', 'give', 'giftcoins'],
  category: 'fun',
  description: 'Send coins or items to another member',
  get usage() {
    const p = px();
    return `${p}gift @user <amount|item> | ${p}gift @user 2.5k | ${p}gift @user all`;
  },

  async execute(sock, msg, args, extra) {
    const p = px();
    const chatId = extra.from;
    const sender = extra.sender;

    const target = targetOf(msg);
    if (!target) {
      return extra.reply(usageText());
    }
    if (numOf(target) === numOf(sender)) {
      return extra.reply(`🙃 You cannot gift yourself. Pick someone else — ${p}gift @user 500`);
    }

    const payload = stripMentions(args, msg).join(' ').trim();
    if (!payload) {
      return extra.reply(`🎁 What are you sending?\n\n${p}gift @user 500\n${p}gift @user pizza\n\nSee ${p}gifts for the full list.`);
    }

    const senderData = getUserData(chatId, sender);
    const targetName = displayName(target, extra);
    const senderName = displayName(sender, extra);

    /* ---------- coins ---------- */
    const amount = parseAmount(payload, senderData.wallet);
    if (amount > 0) {
      if (amount < MIN_GIFT) {
        return extra.reply(`❌ The smallest gift is ${MIN_GIFT} coin.`);
      }
      if (amount > MAX_GIFT) {
        return extra.reply(`❌ That is above the ${fmtCoins(MAX_GIFT)} coin limit.`);
      }

      const result = transfer(chatId, sender, target, amount);
      if (!result.ok) {
        if (result.error === 'funds') {
          return extra.reply(
            `💸 You only have *${fmtCoins(senderData.wallet)} coins* in your wallet.\n` +
              `You tried to send ${fmtCoins(amount)}.`
          );
        }
        if (result.error === 'self') {
          return extra.reply('🙃 You cannot gift yourself.');
        }
        return extra.reply('❌ That gift could not be completed. Try again.');
      }

      recordGift(chatId, sender, target, 'coins', `${fmtCoins(amount)} coins`, amount);

      const left = Number(result.user?.wallet) || 0;
      return sock.sendMessage(
        chatId,
        {
          text:
            `🎁 *GIFT SENT*\n\n` +
            `*${senderName}* gifted *${fmtCoins(amount)} coins* to *${targetName}* 💰\n\n` +
            `Your wallet: *${fmtCoins(left)} coins*\n` +
            `Generous. 🫶`,
          mentions: [target],
        },
        { quoted: msg }
      );
    }

    /* ---------- items ---------- */
    const item = findItem(payload);
    if (item) {
      const owned = Number(senderData.inventory?.[item.id] || 0);
      if (owned < 1) {
        return extra.reply(
          `❌ You do not own ${item.name}.\n\n` +
            `Buy it first with ${p}buy ${item.id} (${fmtCoins(item.price)} coins), then gift it.`
        );
      }

      // take one from the sender
      const taken = updateUser(chatId, sender, (user) => {
        user.inventory = user.inventory || {};
        const have = Number(user.inventory[item.id] || 0);
        if (have < 1) return { ok: false };
        user.inventory[item.id] = have - 1;
        if (user.inventory[item.id] <= 0) delete user.inventory[item.id];
        return { ok: true };
      });
      if (!taken.ok) {
        return extra.reply(`❌ You no longer own ${item.name}.`);
      }

      // give it to the receiver
      updateUser(chatId, target, (user) => {
        user.inventory = user.inventory || {};
        user.inventory[item.id] = Number(user.inventory[item.id] || 0) + 1;
      });

      recordGift(chatId, sender, target, 'item', item.name, 1);

      return sock.sendMessage(
        chatId,
        {
          text:
            `🎁 *GIFT SENT*\n\n` +
            `*${senderName}* gifted ${item.name} to *${targetName}* ${item.emoji}\n\n` +
            `You have ${owned - 1} left.`,
          mentions: [target],
        },
        { quoted: msg }
      );
    }

    /* ---------- nothing matched ---------- */
    return extra.reply(
      `❓ I could not read *${payload}* as an amount or an item.\n\n` +
        `Try ${p}gift @user 500 or ${p}gift @user pizza.\n` +
        `See ${p}gifts for the full catalogue.`
    );
  },
};

const gifts = {
  name: 'gifts',
  aliases: ['giftshop', 'giftlist', 'giftcatalog'],
  category: 'fun',
  description: 'Everything you can gift — coins, items and cards',
  get usage() {
    return `${px()}gifts`;
  },

  async execute(sock, msg, args, extra) {
    return extra.reply(catalogText());
  },
};

const giftcard = {
  name: 'giftcard',
  aliases: ['giftmsg', 'greetcard', 'giftnote'],
  category: 'fun',
  description: 'Send a greeting card image to a member',
  get usage() {
    return `${px()}giftcard @user <message>`;
  },

  async execute(sock, msg, args, extra) {
    const p = px();
    const chatId = extra.from;
    const sender = extra.sender;
    const target = targetOf(msg);

    if (!target) {
      return extra.reply(`🎴 Who is the card for?\n\nUse: ${p}giftcard @user Happy birthday!`);
    }

    // Drop the "@62812..." mention token, keep the actual message
    const text = stripMentions(args, msg).join(' ').trim();

    if (!text) {
      return extra.reply(`🎴 What should the card say?\n\nUse: ${p}giftcard @user Happy birthday!`);
    }

    const targetName = displayName(target, extra);
    const senderName = displayName(sender, extra);

    await extra.react('🎴');

    // try to use the recipient's profile picture as the card art
    let picUrl = '';
    try {
      picUrl = await sock.profilePictureUrl(target, 'image');
    } catch {
      picUrl = '';
    }

    const card = await fetchGiftCard(text, `From ${senderName}`, picUrl);

    if (!card) {
      // graceful fallback — never leave the user with silence
      recordGift(chatId, sender, target, 'card', text.slice(0, 60), 0);
      return sock.sendMessage(
        chatId,
        {
          text:
            `🎴 *CARD FOR ${targetName.toUpperCase()}*\n\n` +
            `"${text}"\n\n` +
            `— ${senderName} 💌\n\n` +
            `_(the card image service is offline right now, so here it is as text)_`,
          mentions: [target],
        },
        { quoted: msg }
      );
    }

    recordGift(chatId, sender, target, 'card', text.slice(0, 60), 0);

    try {
      return await sock.sendMessage(
        chatId,
        {
          image: card,
          caption: `🎴 *${senderName}* sent *${targetName}* a card 💌\n\n"${text}"`,
          mentions: [target],
        },
        { quoted: msg }
      );
    } catch (e) {
      console.log('[giftcard] image send failed, sending text:', e.message);
      return sock.sendMessage(
        chatId,
        {
          text: `🎴 *${senderName}* → *${targetName}*\n\n"${text}"\n\n— ${senderName} 💌`,
          mentions: [target],
        },
        { quoted: msg }
      );
    }
  },
};

const giftbox = {
  name: 'giftbox',
  aliases: ['mygifts', 'giftlog', 'gifthistory'],
  category: 'fun',
  description: 'Gifts you have sent and received in this chat',
  get usage() {
    return `${px()}giftbox`;
  },

  async execute(sock, msg, args, extra) {
    const p = px();
    const chatId = extra.from;
    const sender = extra.sender;
    const stats = giftStats(chatId, sender);

    if (!stats.sent.length && !stats.received.length) {
      return extra.reply(
        `📦 *GIFT BOX*\n\nNothing here yet.\n\n` +
          `Send your first gift with ${p}gift @user 500, or see what is available with ${p}gifts.`
      );
    }

    const fmt = (g, who) => {
      const name = displayName(who, extra);
      const when = new Date(g.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      const label = g.kind === 'coins' ? `${fmtCoins(g.amount)} coins` : g.label;
      return `  • ${when} — ${label} ${g.kind === 'coins' ? '💰' : g.kind === 'card' ? '🎴' : '📦'} → ${name}`;
    };

    const sentLines = stats.sent.slice(-6).reverse().map((g) => fmt(g, g.to));
    const recvLines = stats.received.slice(-6).reverse().map((g) => fmt(g, g.from));

    let out = `📦 *GIFT BOX* — ${displayName(sender, extra)}\n\n`;
    out += `*Sent* — ${stats.sent.length} gift(s), ${fmtCoins(stats.sentCoins)} coins\n`;
    out += sentLines.length ? sentLines.join('\n') : '  _none yet_';
    out += `\n\n*Received* — ${stats.received.length} gift(s), ${fmtCoins(stats.receivedCoins)} coins\n`;
    out += recvLines.length ? recvLines.join('\n') : '  _none yet_';
    out += `\n\nKeep the giving going: ${p}gift @user 500`;

    return extra.reply(out);
  },
};

module.exports = [gift, gifts, giftcard, giftbox];
