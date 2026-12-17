/**
 * AutoBio — set or rotate the bot's WhatsApp about line.
 * Made under Ntandomods
 *
 *   {p}autobio                 status + pool
 *   {p}autobio <text>          set the bio right now (one-off)
 *   {p}autobio add <text>      add a line to the rotation pool
 *   {p}autobio del <n>         remove line n from the pool
 *   {p}autobio list            show the pool
 *   {p}autobio on | off        start / stop the rotation
 *   {p}autobio every <mins>    rotation interval (5 - 1440)
 *   {p}autobio next            rotate immediately
 *   {p}autobio reset           restore the default pool
 *   {p}autobio clear           empty the pool
 *
 * Owner only: this edits the bot's own profile, not the caller's.
 */

const config = require('../../config');
const theme = require('../../utils/ladybugTheme');
const autobio = require('../../utils/autobio');

function px() {
  return config.prefix;
}

function poolText(cfg) {
  const pool = cfg.pool || [];
  if (!pool.length) return theme.line(`_the pool is empty - add one with_ \`${px()}autobio add <text>\``);
  return pool
    .map((line, i) => {
      const mark = i === cfg.lastIndex ? '▶' : ' ';
      return `${mark} ${String(i + 1).padStart(2, ' ')}. ${line}`;
    })
    .join('\n');
}

function statusText(cfg) {
  const s = autobio.status(cfg);
  const waitMin = Math.ceil(s.remainingMs / 60000);
  return [
    theme.header('AutoBio'),
    theme.row(theme.ICON.bug, 'Rotation', s.enabled ? 'ON' : 'OFF'),
    theme.row(theme.ICON.clock, 'Every', `${s.intervalMinutes} min`),
    theme.row(theme.ICON.tag, 'Pool', `${s.count} line${s.count === 1 ? '' : 's'}`),
    theme.row(theme.ICON.sparkle, 'Current', s.current ? `"${s.current}"` : '_not set yet_'),
    s.enabled ? theme.row(theme.ICON.bolt, 'Next swap', waitMin > 0 ? `in ${waitMin} min` : 'due now') : '',
    theme.divider(),
    theme.line('*Pool*'),
    poolText(cfg),
    theme.divider(),
    theme.line(`\`${px()}autobio <text>\` - set it now`),
    theme.line(`\`${px()}autobio add <text>\` - add to pool`),
    theme.line(`\`${px()}autobio on|off\` - rotation`),
    theme.line(`\`${px()}autobio every 30\` - interval`),
    theme.line(`\`${px()}autobio next\` - swap now`),
    theme.footer(),
  ]
    .filter((l) => l !== '')
    .join('\n');
}

module.exports = {
  name: 'autobio',
  aliases: ['setbio', 'botbio'],
  category: 'owner',
  description: "Set or auto-rotate the bot's WhatsApp about line",
  ownerOnly: true,
  get usage() {
    const p = px();
    return `${p}autobio [<text>|add <text>|del <n>|list|on|off|every <mins>|next|reset|clear]`;
  },

  async execute(sock, msg, args, extra) {
    const p = px();
    const cfg = autobio.load();
    const sub = String(args[0] || '').toLowerCase();

    /* ---------- no args: status ---------- */
    if (!args.length) {
      return extra.reply(statusText(cfg));
    }

    /* ---------- status ---------- */
    if (sub === 'status' || sub === 'info' || sub === 'show') {
      return extra.reply(statusText(cfg));
    }

    /* ---------- on / off ---------- */
    if (sub === 'on' || sub === 'off') {
      cfg.enabled = sub === 'on';
      if (cfg.enabled && !cfg.lastAt) cfg.lastAt = 0; // rotate on the first tick
      autobio.save(cfg);
      if (cfg.enabled) autobio.start(sock);
      return extra.reply(
        cfg.enabled
          ? `✅ *AutoBio is ON* - swapping every ${cfg.intervalMinutes} min across ${cfg.pool.length} line(s).\n\nUse \`${p}autobio next\` to swap right now.`
          : '❌ *AutoBio is OFF.* The current bio stays as it is.'
      );
    }

    /* ---------- list ---------- */
    if (sub === 'list') {
      return extra.reply(
        [
          theme.header('AutoBio Pool'),
          theme.line(`${cfg.pool.length} line(s), every ${cfg.intervalMinutes} min`),
          theme.divider(),
          poolText(cfg),
          theme.footer(),
        ].join('\n')
      );
    }

    /* ---------- next ---------- */
    if (sub === 'next') {
      const line = autobio.next(cfg);
      const ok = await autobio.apply(sock, line);
      if (!ok) return extra.reply('❌ WhatsApp rejected the bio update. Try again in a moment.');
      autobio.save(cfg);
      return extra.reply(`🔄 *Bio updated*\n\n"${line}"`);
    }

    /* ---------- every <mins> ---------- */
    if (sub === 'every') {
      const mins = Number(args[1]);
      if (!Number.isFinite(mins)) {
        return extra.reply(`Usage: ${p}autobio every <minutes>\n\nRange: ${autobio.MIN_INTERVAL}-${autobio.MAX_INTERVAL}`);
      }
      if (mins < autobio.MIN_INTERVAL || mins > autobio.MAX_INTERVAL) {
        return extra.reply(`❌ Pick between ${autobio.MIN_INTERVAL} and ${autobio.MAX_INTERVAL} minutes.`);
      }
      cfg.intervalMinutes = Math.round(mins);
      autobio.save(cfg);
      if (cfg.enabled) autobio.start(sock);
      return extra.reply(`⏱️ *AutoBio* will now swap every *${cfg.intervalMinutes} minutes*.`);
    }

    /* ---------- add <text> ---------- */
    if (sub === 'add') {
      const text = args.slice(1).join(' ').trim();
      if (!text) return extra.reply(`Usage: ${p}autobio add <text>`);
      if (cfg.pool.length >= autobio.MAX_POOL) {
        return extra.reply(`❌ The pool is full (${autobio.MAX_POOL} lines). Remove one with \`${p}autobio del <n>\`.`);
      }
      cfg.pool.push(text.slice(0, autobio.MAX_BIO));
      autobio.save(cfg);
      return extra.reply(`✅ Added to the pool (${cfg.pool.length} line(s)):\n\n"${text.slice(0, autobio.MAX_BIO)}"`);
    }

    /* ---------- del <n> ---------- */
    if (sub === 'del' || sub === 'remove' || sub === 'rm') {
      const n = Number(args[1]);
      if (!Number.isInteger(n) || n < 1 || n > cfg.pool.length) {
        return extra.reply(`Usage: ${p}autobio del <number 1-${cfg.pool.length}>`);
      }
      const [removed] = cfg.pool.splice(n - 1, 1);
      if (cfg.lastIndex >= cfg.pool.length) cfg.lastIndex = cfg.pool.length - 1;
      autobio.save(cfg);
      return extra.reply(`🗑️ Removed line ${n}: "${removed}"\n\n${cfg.pool.length} left.`);
    }

    /* ---------- reset / clear ---------- */
    if (sub === 'reset') {
      cfg.pool = [...autobio.DEFAULT_POOL];
      cfg.lastIndex = -1;
      autobio.save(cfg);
      return extra.reply(`♻️ Pool restored to the ${cfg.pool.length} default lines.`);
    }

    if (sub === 'clear') {
      cfg.pool = [];
      cfg.lastIndex = -1;
      cfg.enabled = false;
      autobio.save(cfg);
      return extra.reply('🧹 Pool emptied and rotation stopped.');
    }

    /* ---------- anything else: set the bio now ---------- */
    const text = args.join(' ').trim().slice(0, autobio.MAX_BIO);
    const ok = await autobio.apply(sock, text);
    if (!ok) return extra.reply('❌ WhatsApp rejected the bio update. Try again in a moment.');
    return extra.reply(`✅ *Bio set*\n\n"${text}"`);
  },
};
