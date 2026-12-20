/**
 * Ping Command — Check bot response time (Ladybug style)
 * Sends one plain-text reply directly (no send-then-edit, no buttons).
 */

const theme = require('../../utils/ladybugTheme');

module.exports = {
  name: 'ping',
  aliases: ['p', 'latency'],
  category: 'general',
  description: 'Check bot response time',
  usage: '.ping',

  async execute(sock, msg, args, extra) {
    try {
      const start = Date.now();
      // Warm the socket with a presence update (not a visible message) so the
      // measured time reflects a real round trip without editing any message.
      try { await sock.sendPresenceUpdate('available', extra.from); } catch (_) { /* optional */ }
      const now = new Date();
      const elapsed = Math.max(1, Date.now() - start);
      const verdict = theme.latencyVerdict(elapsed);
      const spotsLit = elapsed < 80 ? 5 : elapsed < 200 ? 4 : elapsed < 500 ? 3 : elapsed < 1200 ? 2 : 1;
      const spots = `${'🔴'.repeat(spotsLit)}${'⚪'.repeat(5 - spotsLit)}`;

      const text = `🏓 Pong! ${elapsed}ms`;

      await sock.sendMessage(extra.from, { text }, { quoted: msg });
    } catch (error) {
      await extra.reply(`${theme.ICON.cross} *Ping failed:* ${error.message}`);
    }
  },
};
