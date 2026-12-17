/**
 * List Command — the full command index
 *
 * Kept as a separate command name for muscle memory, but it now renders the
 * same beta card as `.menu all` instead of a button sheet, so there is exactly
 * one menu design across the bot.
 */

const menu = require('./menu');

module.exports = {
  name: 'list',
  aliases: [],
  description: 'Full command index (same as .menu all)',
  usage: '.list',
  category: 'general',

  async execute(sock, msg, args, extra) {
    try {
      return await menu.execute(sock, msg, ['all'], extra);
    } catch (err) {
      console.error('list.js error:', err);
      await extra.reply('\u274c Failed to load commands list.');
    }
  },
};
