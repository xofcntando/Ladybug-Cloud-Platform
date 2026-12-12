/**
 * Ladybug festive pack - commands (copied to commands/festive/festive.js by the platform).
 * Christmas / New Year fun for groups: countdowns, nice list, greetings, wish lists, Secret Santa,
 * advent calendar, jokes and gift ideas. Made under Ntandomods.
 */
const config = require('../../config');
const F = require('../../utils/festive');

const P = () => config.prefix || '.';
const num = (jid) => String(jid || '').split('@')[0].split(':')[0];
const mentionedOf = (msg) => {
  const m = msg.message || {};
  const ctx = (m.extendedTextMessage && m.extendedTextMessage.contextInfo) || (m.imageMessage && m.imageMessage.contextInfo) || (m.videoMessage && m.videoMessage.contextInfo) || {};
  return ctx.mentionedJid || [];
};
const nameFrom = (args) => args.join(' ').replace(/@\d+/g, '').trim();
const send = (sock, msg, text, mentions) => sock.sendMessage(msg.key.remoteJid, { text, mentions: mentions || [] }, { quoted: msg });

const WISHES = [
  'May your Christmas sparkle with moments of love, laughter and peace.',
  'Wishing you a season full of warm hugs, good food and zero stress.',
  'May every light on your tree remind you how bright your year can be.',
  'Merry Christmas! May your bot stay online and your group chats stay merry.',
  'Sending you snow-flurries of joy and a sleigh full of blessings.',
  'May the new year bring you everything Santa could not fit in his sleigh.',
];
const JOKES = [
  'What do you call Santa when he stops moving? Santa Pause.',
  'Why did the snowman call his dog Frost? Because Frost bites!',
  'What does Santa do when he gets stuck in the chimney? He Santa-cizes.',
  'Why is Santa so good at karate? He has a black belt in present-fu... and a very black belt around his waist.',
  'What do you get if you cross a snowman with a vampire? Frostbite.',
  'Why was the elf late to work? He got stuck in the snow-drift of emails.',
  'What is a ladybug\'s favourite Christmas carol? Jingle Bugs.',
  'Why do Christmas trees love chatting? They are always full of good branches.',
];
const QUOTES = [
  '"Christmas is not a time nor a season, but a state of mind." - Calvin Coolidge',
  '"The best way to spread Christmas cheer is singing loud for all to hear." - Buddy the Elf',
  '"One of the most glorious messes in the world is the mess created in the living room on Christmas Day." - Andy Rooney',
  '"Christmas waves a magic wand over this world, and behold, everything is softer and more beautiful." - Norman Vincent Peale',
  '"Blessed is the season which engages the whole world in a conspiracy of love." - Hamilton Wright Mabie',
];
const ADVENT = [
  'Send a kind message to someone you have not spoken to in a while.', 'Drink a hot chocolate and share a photo.', 'Tidy one corner of your home and donate what you do not need.',
  'Call a family member just to say hi.', 'Learn one Christmas carol line and send it as a voice note.', 'Write 3 things you are grateful for this year.',
  'Compliment 3 people today.', 'Bake or buy something sweet and share it.', 'Declutter your phone: delete 20 old photos.', 'Wrap a gift for someone who is not expecting it.',
  'Watch a Christmas movie tonight.', 'Send a holiday card or a long voicenote to a friend.', 'Cook a family recipe.', 'Pay for someone\'s coffee or airtime.',
  'Take a walk and look at the lights.', 'Write a note for your future self for next Christmas.', 'Make a playlist of festive songs and share it in the group.',
  'Forgive someone, even if only in your heart.', 'Help a neighbour with something.', 'Plan your 2027 goals in 5 lines.', 'Share your favourite childhood Christmas memory.',
  'Decorate something, anything.', 'Pack or wrap the last gifts.', 'Christmas Eve: put your phone down for one hour and be with people.',
];
const GIFTS = {
  low: ['A handwritten card and a small box of sweets', 'Scented candle', 'Phone airtime or data bundle', 'A mug with a personal photo', 'Homemade cookies jar'],
  mid: ['Bluetooth earphones', 'A power bank', 'Perfume or aftershave set', 'A nice wallet or handbag', 'Cozy blanket and hot chocolate hamper'],
  high: ['Smartwatch', 'Quality sneakers or a jacket', 'Tablet or e-reader', 'A weekend getaway voucher', 'Home appliance (air fryer, blender)'],
};

const cmds = [];

cmds.push({
  name: 'christmas', aliases: ['xmas', 'xmascountdown'], category: 'festive', description: 'Days left until Christmas', usage: '.christmas',
  async execute(sock, msg, args, extra) {
    if (F.isToday(11, 25)) return extra.reply('🎄🎁 *MERRY CHRISTMAS!* 🎁🎄\n\nToday is the day! Wishing you and your family love, joy and peace. 🎅\n\n> 🐞 Ladybug Mini festive pack');
    const c = F.until(F.nextDate(11, 25));
    const bar = Math.max(0, Math.min(10, Math.round(((25 - Math.min(25, c.days)) / 25) * 10)));
    extra.reply(`🎄 *CHRISTMAS COUNTDOWN* 🎄\n\n🎅 *${c.days}* days, *${c.hours}* hours, *${c.minutes}* minutes to go!\n${'🟩'.repeat(bar)}${'⬜'.repeat(10 - bar)}\n\n${F.pick(WISHES)}\n\n> Try ${P()}advent  ${P()}santa  ${P()}secretsanta  ${P()}xmasjoke`);
  },
});

cmds.push({
  name: 'newyear', aliases: ['ny', 'newyearcountdown'], category: 'festive', description: 'Countdown to the New Year', usage: '.newyear',
  async execute(sock, msg, args, extra) {
    if (F.isToday(0, 1)) return extra.reply('🎆🥂 *HAPPY NEW YEAR!* 🥂🎆\n\nMay this year be your best one yet!');
    const t = F.nextDate(0, 1); const c = F.until(t);
    extra.reply(`🎆 *NEW YEAR COUNTDOWN* 🎆\n\n⏳ *${c.days}* days, *${c.hours}* hours, *${c.minutes}* minutes until ${new Date(t).getUTCFullYear()}!\n\n🥂 Start writing your resolutions: ${P()}wishlist add <goal>`);
  },
});

cmds.push({
  name: 'santa', aliases: ['nicelist', 'naughtyornice', 'naughty'], category: 'festive', description: 'Is someone on the nice list or the naughty list?', usage: '.santa @user',
  async execute(sock, msg, args, extra) {
    const m = mentionedOf(msg)[0];
    const who = m || extra.sender;
    const label = m ? '@' + num(m) : '@' + num(extra.sender);
    const score = F.hash(num(who) + new Date().getUTCFullYear()) % 101;
    const verdict = score >= 70 ? '😇 *NICE LIST* - Santa is proud!' : score >= 40 ? '😏 *Borderline* - a few cookies for Santa could help' : '😈 *NAUGHTY LIST* - coal incoming!';
    await send(sock, msg, `🎅 *SANTA'S LIST* 🎅\n\n${label}\n🎁 Niceness: *${score}%*\n${verdict}\n\n(This is the official list, it does not lie.)`, [who]);
  },
});

cmds.push({
  name: 'xmasgreet', aliases: ['merrychristmas', 'xmaswish', 'greet'], category: 'festive', description: 'Send a festive greeting card to someone', usage: '.xmasgreet @user',
  async execute(sock, msg, args, extra) {
    const ms = mentionedOf(msg);
    const to = ms.length ? ms.map((j) => '@' + num(j)).join(' ') : (nameFrom(args) || 'everyone');
    await send(sock, msg, `╭───「 🎄 *MERRY CHRISTMAS* 🎄 」───╮\n\n🎅 Dear ${to},\n\n${F.pick(WISHES)}\n\n🎁 With love from *${extra.pushName || 'a friend'}*\n╰──────────────────╯\n> 🐞 ${config.botName || 'Ladybug Mini'}`, ms);
  },
});

cmds.push({ name: 'xmasjoke', aliases: ['xjoke', 'santajoke'], category: 'festive', description: 'A festive joke', usage: '.xmasjoke',
  async execute(s, m, a, extra) { extra.reply(`🎅😂 *Festive joke*\n\n${F.pick(JOKES)}`); } });

cmds.push({ name: 'xmasquote', aliases: ['carol', 'festivequote'], category: 'festive', description: 'A festive quote', usage: '.xmasquote',
  async execute(s, m, a, extra) { extra.reply(`🎄✨ ${F.pick(QUOTES)}`); } });

cmds.push({
  name: 'giftidea', aliases: ['gift', 'gifts'], category: 'festive', description: 'Gift ideas by budget (low, mid, high)', usage: '.giftidea low|mid|high',
  async execute(sock, msg, args, extra) {
    const k = String(args[0] || '').toLowerCase();
    const tier = ['low', 'mid', 'high'].includes(k) ? k : null;
    if (!tier) return extra.reply(`🎁 *Gift ideas*\nUse: ${P()}giftidea low | mid | high\n\nRandom idea: ${F.pick([].concat(GIFTS.low, GIFTS.mid, GIFTS.high))}`);
    extra.reply(`🎁 *Gift ideas (${tier} budget)*\n\n${GIFTS[tier].map((g) => '• ' + g).join('\n')}`);
  },
});

cmds.push({
  name: 'advent', aliases: ['adventcalendar'], category: 'festive', description: 'Today\'s advent calendar surprise (1-24 Dec)', usage: '.advent',
  async execute(sock, msg, args, extra) {
    const d = new Date();
    if (d.getUTCMonth() !== 11) return extra.reply(`🕯️ The advent calendar opens on 1 December. ${F.until(F.nextDate(11, 1)).days} days to go!`);
    const day = Math.min(24, d.getUTCDate());
    extra.reply(`🕯️ *ADVENT CALENDAR - Day ${day}/24*\n\n🎁 ${ADVENT[day - 1]}\n\n${'🟥🟩'.repeat(Math.ceil(day / 2)).slice(0, day * 2)}`);
  },
});

cmds.push({
  name: 'wishlist', aliases: ['wish', 'mywishlist'], category: 'festive', description: 'Your personal Christmas wish list', usage: '.wishlist add <item> | list [@user] | remove <n> | clear',
  async execute(sock, msg, args, extra) {
    const st = F.load();
    const sub = String(args[0] || 'list').toLowerCase();
    const mine = num(extra.sender);
    if (sub === 'add') {
      const item = args.slice(1).join(' ').trim().slice(0, 120);
      if (!item) return extra.reply(`Use: ${P()}wishlist add <item>`);
      const l = (st.wishlists[mine] = st.wishlists[mine] || []);
      if (l.length >= 20) return extra.reply('Your list is full (20 items). Remove one first.');
      l.push(item); F.save();
      return extra.reply(`🎁 Added to your wish list (#${l.length}): ${item}`);
    }
    if (sub === 'remove' || sub === 'rm') {
      const l = st.wishlists[mine] || []; const i = parseInt(args[1], 10) - 1;
      if (!(i >= 0 && i < l.length)) return extra.reply(`Use: ${P()}wishlist remove <number>`);
      const [gone] = l.splice(i, 1); F.save();
      return extra.reply(`🗑️ Removed: ${gone}`);
    }
    if (sub === 'clear') { st.wishlists[mine] = []; F.save(); return extra.reply('🧹 Wish list cleared.'); }
    const target = mentionedOf(msg)[0];
    const id = target ? num(target) : mine;
    const l = st.wishlists[id] || [];
    if (!l.length) return extra.reply(id === mine ? `Your wish list is empty. Add with ${P()}wishlist add <item>` : 'That person has no wish list yet.');
    await send(sock, msg, `🎁 *Wish list of @${id}*\n\n${l.map((x, i) => `${i + 1}. ${x}`).join('\n')}`, [id + '@s.whatsapp.net']);
  },
});

/* ---- Secret Santa (groups). State per group, saved to disk. ---- */
function derange(ids) {
  for (let tries = 0; tries < 200; tries++) {
    const t = ids.slice();
    for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; }
    if (t.every((x, i) => x !== ids[i])) return t;
  }
  return ids.slice(1).concat(ids[0]); // rotation is always a valid derangement
}

cmds.push({
  name: 'secretsanta', aliases: ['ss', 'santadraw'], category: 'festive', description: 'Secret Santa for your group: join, list, draw (admin), reset (admin)', usage: '.secretsanta join|leave|list|draw|reset',
  async execute(sock, msg, args, extra) {
    if (!extra.isGroup) return extra.reply('🎅 Secret Santa works in groups. Try it in your group chat!');
    const st = F.load();
    const g = (st.santa[extra.from] = st.santa[extra.from] || { members: [], drawn: false, budget: '' });
    const me = extra.sender;
    const sub = String(args[0] || 'help').toLowerCase();
    if (sub === 'join') {
      if (g.drawn) return extra.reply('The names are already drawn. An admin can use *reset* to start again.');
      if (g.members.some((x) => num(x) === num(me))) return extra.reply('You are already in. 🎁');
      g.members.push(me); F.save();
      return send(sock, msg, `🎅 @${num(me)} joined Secret Santa! (${g.members.length} in)`, [me]);
    }
    if (sub === 'leave') {
      if (g.drawn) return extra.reply('Too late, the draw is done.');
      g.members = g.members.filter((x) => num(x) !== num(me)); F.save();
      return extra.reply('You left Secret Santa.');
    }
    if (sub === 'budget') {
      if (!extra.isAdmin && !extra.isOwner) return extra.reply('Only group admins can set the budget.');
      g.budget = args.slice(1).join(' ').slice(0, 60); F.save();
      return extra.reply(`💰 Budget set: ${g.budget || 'none'}`);
    }
    if (sub === 'list') {
      if (!g.members.length) return extra.reply(`Nobody has joined yet. Use ${P()}secretsanta join`);
      return send(sock, msg, `🎅 *Secret Santa* ${g.drawn ? '(drawn)' : ''}\n${g.budget ? '💰 Budget: ' + g.budget + '\n' : ''}\n${g.members.map((x, i) => `${i + 1}. @${num(x)}`).join('\n')}`, g.members);
    }
    if (sub === 'draw') {
      if (!extra.isAdmin && !extra.isOwner) return extra.reply('Only group admins can draw the names.');
      if (g.drawn) return extra.reply('Already drawn. Use *reset* to start over.');
      if (g.members.length < 3) return extra.reply('You need at least 3 people. Ask everyone to send *' + P() + 'secretsanta join*.');
      const to = derange(g.members);
      let failed = 0;
      for (let i = 0; i < g.members.length; i++) {
        const giver = g.members[i], getter = to[i];
        const wl = (st.wishlists[num(getter)] || []);
        const text = `🎅🎁 *SECRET SANTA*\n\nYou are buying a gift for *@${num(getter)}*.${g.budget ? '\n💰 Budget: ' + g.budget : ''}${wl.length ? '\n\n📝 Their wish list:\n' + wl.map((x, k) => `${k + 1}. ${x}`).join('\n') : ''}\n\nShhh, keep it secret! 🤫`;
        try { await sock.sendMessage(giver.includes('@') ? giver : giver + '@s.whatsapp.net', { text, mentions: [getter] }); await new Promise((r) => setTimeout(r, 1200)); }
        catch (e) { failed++; }
      }
      g.drawn = true; g.assignments = undefined; F.save();
      return extra.reply(`🎄 Names drawn! Everyone received their secret match in a private message.${failed ? `\n⚠️ ${failed} private message(s) failed. They should message the bot once and an admin can reset and redraw.` : ''}`);
    }
    if (sub === 'reset') {
      if (!extra.isAdmin && !extra.isOwner) return extra.reply('Only group admins can reset.');
      st.santa[extra.from] = { members: [], drawn: false, budget: '' }; F.save();
      return extra.reply('♻️ Secret Santa cleared for this group.');
    }
    extra.reply(`🎅 *Secret Santa*\n\n${P()}secretsanta join\n${P()}secretsanta leave\n${P()}secretsanta list\n${P()}secretsanta budget <amount> (admin)\n${P()}secretsanta draw (admin)\n${P()}secretsanta reset (admin)`);
  },
});

cmds.push({
  name: 'snow', aliases: ['letitsnow'], category: 'festive', description: 'Let it snow', usage: '.snow',
  async execute(sock, msg, args, extra) {
    const row = () => { let r = ''; for (let i = 0; i < 9; i++) r += Math.random() < 0.4 ? F.pick(['❄️', '✨', '❅', '⛄']) : '　'; return r; };
    extra.reply(`${row()}\n${row()}\n${row()}\n${row()}\n   🎄  ⛄  🎁\n\n❄️ *Let it snow!*`);
  },
});

cmds.push({
  name: 'festive', aliases: ['festivemode', 'festivepack'], category: 'festive', description: 'Festive pack overview. Owner: .festive on|off', usage: '.festive [on|off]',
  async execute(sock, msg, args, extra) {
    const st = F.load();
    const sub = String(args[0] || '').toLowerCase();
    if (sub === 'on' || sub === 'off') {
      if (!extra.isOwner) return extra.reply('Only the bot owner can switch festive mode.');
      st.enabled = sub === 'on'; F.save();
      return extra.reply(st.enabled ? '🎄 Festive mode is *ON*. The menu is dressed for the season.' : 'Festive mode is *OFF*.');
    }
    const p = P();
    extra.reply(`🎄 *LADYBUG FESTIVE PACK* 🎄\nStatus: ${st.enabled ? 'ON' : 'OFF'}${F.inSeason() ? ' (in season)' : ' (out of season)'}\n\n🎅 ${p}christmas - countdown\n🎆 ${p}newyear - countdown\n😇 ${p}santa @user - nice or naughty\n💌 ${p}xmasgreet @user - greeting card\n🎁 ${p}giftidea low|mid|high\n📝 ${p}wishlist add|list|remove\n🤫 ${p}secretsanta join|draw\n🕯️ ${p}advent - daily surprise\n😂 ${p}xmasjoke  ✨ ${p}xmasquote  ❄️ ${p}snow`);
  },
});

module.exports = cmds;
