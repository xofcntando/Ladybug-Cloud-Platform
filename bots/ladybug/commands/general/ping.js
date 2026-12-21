/**
 * Ping Command — Check bot response time (Ladybug style)
 * Fast diagnostics: socket round-trip, event-loop lag, uptime and memory.
 */

const theme = require('../../utils/ladybugTheme');

function loopLag() {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    setImmediate(() => resolve(Math.max(0, Number(process.hrtime.bigint() - start) / 1e6)));
  });
}

module.exports = {
  name: 'ping',
  aliases: ['p', 'latency'],
  category: 'general',
  description: 'Check bot response time and live health',
  usage: '.ping',

  async execute(sock, msg, args, extra) {
    try {
      const start = Date.now();
      // Warm the socket with a presence update (not a visible message) so the
      // measured time reflects a real round trip without editing any message.
      try { await sock.sendPresenceUpdate('available', extra.from); } catch (_) { /* optional */ }
      const elapsed = Math.max(1, Date.now() - start);
      const lag = await loopLag();
      const verdict = theme.latencyVerdict(elapsed);
      const mem = process.memoryUsage();

      let text = `🏓 Pong! ${elapsed}ms\n`;
      text += `${verdict.icon} ${verdict.text}\n`;
      text += `${theme.row(theme.ICON.bolt, 'Event loop', `${lag.toFixed(1)} ms`)}\n`;
      text += `${theme.row(theme.ICON.clock, 'Uptime', theme.humanDuration(process.uptime()))}\n`;
      text += `${theme.row(theme.ICON.ram, 'Memory', theme.humanBytes(mem.rss))}`;

      await sock.sendMessage(extra.from, { text }, { quoted: msg });
    } catch (error) {
      await extra.reply(`${theme.ICON.cross} *Ping failed:* ${error.message}`);
    }
  },
};
