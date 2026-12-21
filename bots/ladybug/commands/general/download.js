/**
 * Download Command — `.download <url>` / `.media`
 * Made under Ntandomods
 *
 * A single entry point for the platform downloaders. It detects the link and
 * hands off to the matching command (song/video/tiktok/instagram/facebook/
 * twitter/pinterest), or shows the available downloaders when no URL is given.
 * The actual downloading logic stays in the existing media commands.
 */

const theme = require('../../utils/ladybugTheme');
const { loadCommands } = require('../../utils/commandLoader');

function detect(url) {
  const u = String(url || '');
  if (/(?:youtube\.com|youtu\.be)/i.test(u)) return 'youtube';
  if (/tiktok\.com|vm\.tiktok\.com/i.test(u)) return 'tiktok';
  if (/instagram\.com/i.test(u)) return 'instagram';
  if (/facebook\.com|fb\.watch/i.test(u)) return 'facebook';
  if (/(?:twitter\.com|x\.com)/i.test(u)) return 'twitter';
  if (/pinterest\./i.test(u)) return 'pinterest';
  return '';
}

function helpText(prefix) {
  let out = `${theme.header('Downloader')}\n`;
  out += `${theme.line(`${theme.ICON.leaf} Send a link and I will route it to the right downloader.`)}\n`;
  out += `${theme.divider()}\n`;
  out += `${theme.row(theme.ICON.chart, 'YouTube', `${prefix}song <link> (audio) · ${prefix}video <link> (video)`)}\n`;
  out += `${theme.row(theme.ICON.chart, 'TikTok', `${prefix}tiktok <link>`)}\n`;
  out += `${theme.row(theme.ICON.chart, 'Instagram', `${prefix}instagram <link>`)}\n`;
  out += `${theme.row(theme.ICON.chart, 'Facebook', `${prefix}facebook <link>`)}\n`;
  out += `${theme.row(theme.ICON.chart, 'X / Twitter', `${prefix}twitter <link>`)}\n`;
  out += `${theme.row(theme.ICON.chart, 'Pinterest', `${prefix}pinterest <link>`)}\n`;
  out += `${theme.divider()}\n`;
  out += `${theme.row(theme.ICON.sparkle, 'Shortcut', `${prefix}download <link>`)}\n`;
  out += theme.footer();
  return out;
}

module.exports = {
  name: 'download',
  aliases: ['dl', 'downloader', 'media'],
  category: 'media',
  description: 'Route a media link to the right downloader',
  usage: '.download <url>  |  .download',
  detect,

  async execute(sock, msg, args, extra) {
    try {
      const prefix = require('../../config').prefix || '.';
      const url = args.join(' ').trim();
      if (!url) return extra.reply(helpText(prefix));

      const platform = detect(url);
      if (!platform) {
        return extra.reply(
          `${theme.ICON.cross} I do not recognise that link.\n\n` +
          `${theme.line(`Supported: YouTube, TikTok, Instagram, Facebook, X/Twitter, Pinterest.`)}\n` +
          `${theme.line(`Type ${prefix}download to see the commands.`)}`
        );
      }

      const wantAudio = /(?:^|\s)(?:-a|--audio|audio|mp3|song)(?:\s|$)/i.test(url);
      const cleanUrl = url.replace(/\s+(?:-a|--audio|audio|mp3|song)\s*$/i, '').trim();
      const targetName = platform === 'youtube' ? (wantAudio ? 'song' : 'video') : platform;
      const commands = loadCommands();
      const target = commands.get(targetName);
      if (!target || typeof target.execute !== 'function') {
        return extra.reply(`${theme.ICON.cross} The *${targetName}* downloader is not loaded on this bot.`);
      }
      return target.execute(sock, msg, [cleanUrl], extra);
    } catch (error) {
      await extra.reply(`${theme.ICON.cross} *Download failed:* ${error.message}`);
    }
  },
};
