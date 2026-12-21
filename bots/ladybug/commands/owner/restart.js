/**
 * Restart Command — safely restart this bot process (owner only)
 * Made under Ntandomods
 *
 *   .restart            show what will happen and ask for confirmation
 *   .restart confirm    restart now
 *
 * Only the bot owner (OWNER_NUMBER, permanent owners, or the linked account —
 * the same check every owner-only command uses) may run it. The handler blocks
 * non-owners before execute(), and execute() checks extra.isOwner as a second
 * guard so the command is safe even if called directly.
 *
 * How the restart happens:
 *   - Hosted on Ladybug Cloud (child process with IPC): send the parent a
 *     `{ type: 'wa', event: 'restart' }` request. lib/bots.js restarts only
 *     this bot. If the parent does not answer, the process exits cleanly after
 *     a few seconds and the supervisor's auto-restart brings it back.
 *   - Standalone: flush state and exit with code 0 after a short delay so PM2,
 *     nodemon, systemd, Render or a panel can start it again. We deliberately
 *     do NOT run `pm2 restart all`, which could restart unrelated apps.
 */

const config = require('../../config');
const theme = require('../../utils/ladybugTheme');

const CONFIRM_WORDS = new Set(['confirm', 'yes', 'now', 'go']);
const RESTART_DELAY_MS = 1200;
const HOSTED_FALLBACK_MS = 5000;

let restarting = false;

/** True when this bot is a child process managed by the Ladybug Cloud host. */
function isHosted(env = process.env, send = process.send) {
  return typeof send === 'function' && (env.LADYBUG_WEB === '1' || !!env.LADYBUG_BOT_ID);
}

function actorId(extra, msg) {
  const raw = (extra && (extra.sender || extra.from)) || (msg && msg.key && (msg.key.participant || msg.key.remoteJid)) || '';
  return String(raw).split('@')[0].split(':')[0].replace(/[^0-9A-Za-z_-]/g, '').slice(0, 32);
}

function safeReply(extra, text) {
  if (extra && typeof extra.reply === 'function') return extra.reply(text);
  return Promise.resolve();
}

function gracefulExit(exit) {
  try { require('../../utils/groupstats').flush?.(); } catch (_) { /* optional */ }
  try { exit(0); } catch (_) { process.exit(0); }
}

/**
 * Perform the restart after confirmation. Exported so tests can drive both the
 * hosted and standalone paths with injected send/exit/schedule functions.
 * @param {{extra?:object, msg?:object, send?:Function, exit?:Function, schedule?:Function, delay?:number, env?:object, hosted?:boolean}} opts
 */
function runRestart(opts = {}) {
  const extra = opts.extra || {};
  const msg = opts.msg || {};
  const env = opts.env || process.env;
  const send = opts.send === undefined ? process.send : opts.send;
  const exit = opts.exit || process.exit.bind(process);
  const schedule = opts.schedule || setTimeout;

  if (restarting) return { ok: false, reason: 'busy', mode: 'none' };
  restarting = true;

  const hosted = opts.hosted === undefined ? isHosted(env, send) : !!opts.hosted;
  const by = actorId(extra, msg);
  console.log(`[restart] owner requested restart (${hosted ? 'hosted' : 'standalone'}${by ? `, actor ${by}` : ''})`);

  if (hosted) {
    try {
      send({
        type: 'wa',
        event: 'restart',
        reason: 'owner-command',
        by,
        at: Date.now(),
      });
      // Safety net: if the parent host is an older build that ignores the
      // request, exit cleanly and let its auto-restart supervisor revive us.
      const t = schedule(() => gracefulExit(exit), opts.delay || HOSTED_FALLBACK_MS);
      if (t && typeof t.unref === 'function') t.unref();
      return { ok: true, mode: 'hosted' };
    } catch (e) {
      console.error('[restart] IPC request failed, falling back to exit:', e.message);
    }
  }

  const t = schedule(() => gracefulExit(exit), opts.delay || RESTART_DELAY_MS);
  if (t && typeof t.unref === 'function') t.unref();
  return { ok: true, mode: 'standalone' };
}

function confirmationText(extra, prefix) {
  const hosted = isHosted();
  let out = `${theme.header('Restart')}\n`;
  out += `${theme.line(`${theme.ICON.warn} This restarts the bot process${hosted ? ' from the Ladybug Cloud host' : ''}.`)}\n`;
  out += `${theme.divider()}\n`;
  out += `${theme.row(theme.ICON.bug, 'Bot', config.botName || 'Ladybug Mini')}\n`;
  out += `${theme.row(theme.ICON.bolt, 'Mode', hosted ? 'hosted (IPC to parent)' : 'standalone (graceful exit)')}\n`;
  out += `${theme.row(theme.ICON.crown, 'Who', 'bot owner only')}\n`;
  out += `${theme.divider()}\n`;
  out += `${theme.line('*To confirm, send:*')}\n`;
  out += `${theme.line(`• ${prefix}restart confirm`)}\n`;
  out += `${theme.divider()}\n`;
  out += `${theme.line('Nothing has been restarted yet. The bot will be offline for a few seconds while it reconnects to WhatsApp.')}\n`;
  out += theme.footer();
  return out;
}

module.exports = {
  name: 'restart',
  aliases: ['reboot', 'restartserver', 'restartbot'],
  category: 'owner',
  description: 'Safely restart the bot process (owner only, needs confirmation)',
  usage: '.restart  |  .restart confirm',
  ownerOnly: true,

  CONFIRM_WORDS,
  isHosted,
  runRestart,
  isRestarting: () => restarting,
  resetRestartState: () => { restarting = false; },

  async execute(sock, msg, args, extra) {
    try {
      const prefix = config.prefix || '.';

      // Defence in depth: handler already enforces ownerOnly, but a direct call
      // must never let a non-owner restart the process.
      if (!extra || !extra.isOwner) {
        return safeReply(extra, `${theme.ICON.crown} This command is only for the bot owner.`);
      }

      const word = String((args && args[0]) || '').trim().toLowerCase();
      if (!CONFIRM_WORDS.has(word)) {
        return safeReply(extra, confirmationText(extra, prefix));
      }

      if (restarting) {
        return safeReply(extra, `${theme.ICON.clock} A restart is already in progress.`);
      }

      let out = `${theme.header('Restarting')}\n`;
      out += `${theme.line(`${theme.ICON.ok} Restart confirmed. Restarting now…`)}\n`;
      out += `${theme.line('I will be back in a few seconds. If I do not return within a minute, start me again from the Ladybug Cloud panel.')}\n`;
      out += theme.footer();
      await safeReply(extra, out);

      const result = await module.exports.runRestart({ extra, msg });
      if (result && result.ok === false && result.reason === 'busy') {
        await safeReply(extra, `${theme.ICON.clock} A restart is already in progress.`);
      }
    } catch (error) {
      console.error('[restart] command error:', error.message);
      await safeReply(extra, `${theme.ICON.cross} *Restart failed:* ${error.message}`);
    }
  },
};
