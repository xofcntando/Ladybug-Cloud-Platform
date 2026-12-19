/**
 * Ladybug API status — check the API site and key
 * Usage: .lbstatus
 */
const api = require('../../utils/lbapi');

module.exports = {
  name: 'lbstatus',
  aliases: ['lbapi', 'apiping'],
  category: 'general',
  description: 'Check Ladybug API health and your API key',
  usage: '.lbstatus',
  async execute(sock, msg, args, extra) {
    const t0 = Date.now();
    let health;
    try {
      const h = await api.health();
      health = `🟢 *Online* — ${Date.now() - t0} ms${h && h.status ? ` (${h.status})` : ''}`;
    } catch (e) {
      health = `🔴 *Offline* — ${String(e.message || e).slice(0, 120)}`;
    }
    const usage = await api.status();
    let usageLine = '';
    if (usage) {
      const used = usage.used ?? usage.requests ?? usage.total ?? usage.count;
      const limit = usage.limit ?? usage.quota ?? usage.max;
      if (used !== undefined) usageLine = `\n📊 Usage: ${used}${limit !== undefined ? ' / ' + limit : ''}`;
      else usageLine = '\n📊 Usage: ' + JSON.stringify(usage).slice(0, 140);
    }
    return extra.reply(`🐞 *Ladybug API*\n\n🌐 ${api.BASE}\n🔑 API key: *${api.KEY === 'set' ? 'configured' : 'missing'}*\n${health}${usageLine}\n\n⚡ Fast commands: \`.lbdl\`, \`.lbmusic\`, \`.lbvideo\`, \`.lbsearch\`, \`.lbtranscript\`, \`.lblyrics\`, \`.lbai\`, \`.lbimage\`, \`.lbtts\``);
  },
};
