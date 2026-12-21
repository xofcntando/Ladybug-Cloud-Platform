/**
 * Status / Settings Command — `.status`, `.settings`
 * Made under Ntandomods
 *
 * One read-only view of how the bot is configured right now: prefix, mode,
 * uptime, loaded commands, memory and (in a group) the current chat's safety
 * and welcome toggles. Uses the cached command registry and cached group
 * settings so it is cheap to run even in a busy group.
 */

const config = require('../../config');
const theme = require('../../utils/ladybugTheme');
const { loadCommands } = require('../../utils/commandLoader');
const database = require('../../database');

function onOff(value) {
  return value ? 'on' : 'off';
}

module.exports = {
  name: 'status',
  aliases: ['settings', 'botstatus', 'config'],
  category: 'general',
  description: 'Show bot status and current settings',
  usage: '.status [group]',

  async execute(sock, msg, args, extra) {
    try {
      const sub = String(args[0] || '').toLowerCase();
      const prefix = config.prefix || '.';

      if (sub === 'group' || sub === 'chat') {
        if (!extra.isGroup) return extra.reply(`${theme.ICON.cross} Group settings are only available inside a group.`);
        const gs = database.getGroupSettings(extra.from);
        const name = (extra.groupMetadata && extra.groupMetadata.subject) || 'This group';
        let out = `${theme.header('Group Settings')}\n`;
        out += `${theme.row(theme.ICON.tag, 'Group', name)}\n`;
        out += `${theme.row(theme.ICON.bug, 'Antilink', `${onOff(gs.antilink)} (${gs.antilinkAction || 'delete'})`)}\n`;
        out += `${theme.row(theme.ICON.bolt, 'Antispam', `${onOff(gs.antiSpam)} (${gs.antiSpamAction || 'warn'})`)}\n`;
        out += `${theme.row(theme.ICON.warn, 'Antitag', `${onOff(gs.antitag)} (${gs.antitagAction || 'delete'})`)}\n`;
        out += `${theme.row(theme.ICON.bug, 'Antibadword', `${onOff(gs.antibadword)} (${gs.antibadwordAction || 'delete'})`)}\n`;
        out += `${theme.row(theme.ICON.cross, 'Antisticker', onOff(gs.antisticker))}\n`;
        out += `${theme.row(theme.ICON.robot, 'Antibot', onOff(gs.antibot))}\n`;
        out += `${theme.row(theme.ICON.leaf, 'Welcome', onOff(gs.welcome))}\n`;
        out += `${theme.row(theme.ICON.leaf, 'Goodbye', onOff(gs.goodbye))}\n`;
        out += `${theme.row(theme.ICON.sparkle, 'Autosticker', onOff(gs.autosticker))}\n`;
        out += `${theme.row(theme.ICON.robot, 'Chatbot', onOff(gs.chatbot))}\n`;
        out += `${theme.row(theme.ICON.warn, 'Suppress', onOff(gs.suppress))}\n`;
        out += `${theme.divider()}\n`;
        out += `${theme.line(`Change a setting with ${prefix}antilink, ${prefix}welcome, ${prefix}chatbot…`)}\n`;
        out += theme.footer();
        return extra.reply(out);
      }

      let commandCount = 0;
      try { commandCount = loadCommands().size; } catch (_) { /* optional */ }
      const mem = process.memoryUsage();
      const mode = config.selfMode ? 'private (owner only)' : 'public';

      let out = `${theme.header('Bot Status')}\n`;
      out += `${theme.row(theme.ICON.robot, 'Bot', config.botName || 'Ladybug Mini')}\n`;
      out += `${theme.row(theme.ICON.dna, 'Version', '2.1.0')}\n`;
      out += `${theme.row(theme.ICON.crown, 'Prefix', `\`${prefix}\``)}\n`;
      out += `${theme.row(theme.ICON.bolt, 'Mode', mode)}\n`;
      out += `${theme.row(theme.ICON.clock, 'Uptime', theme.humanDuration(process.uptime()))}\n`;
      out += `${theme.row(theme.ICON.chart, 'Commands', `${commandCount} entries`)}\n`;
      out += `${theme.row(theme.ICON.ram, 'Memory', theme.humanBytes(mem.rss))}\n`;
      out += `${theme.divider()}\n`;
      out += `${theme.row(theme.ICON.sparkle, 'AutoRead', onOff(config.autoRead))}\n`;
      out += `${theme.row(theme.ICON.sparkle, 'AutoTyping', onOff(config.autoTyping))}\n`;
      out += `${theme.row(theme.ICON.sparkle, 'AutoReact', onOff(config.autoReact))}\n`;
      out += `${theme.divider()}\n`;
      out += `${theme.line(`Use ${prefix}settings group in a group to see that chat's toggles.`)}\n`;
      out += `${theme.line(`Use ${prefix}diag for a full health check.`)}\n`;
      out += theme.footer();
      await extra.reply(out);
    } catch (error) {
      await extra.reply(`${theme.ICON.cross} *Could not read status:* ${error.message}`);
    }
  },
};
