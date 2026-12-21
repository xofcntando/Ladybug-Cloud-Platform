/**
 * Command Loader - Separate module to avoid circular dependencies
 *
 * Scanning every category directory with sync fs calls on each `.help`,
 * `.menu` or `.diag` invocation is wasteful. The registry is cached for a
 * short TTL; `.reload` (or invalidateCommandsCache) forces a fresh scan.
 */

const fs = require('fs');
const path = require('path');

let registryCache = null;
let registryAt = 0;
const CACHE_TTL_MS = 30_000;

function registerRegistryCommands(commands, modulePath, label, { noOverwrite = false } = {}) {
  try {
    const list = require(modulePath);
    for (const cmd of list) {
      if (!cmd?.name) continue;
      if (noOverwrite && commands.has(cmd.name)) continue;
      commands.set(cmd.name, cmd);
      cmd.aliases?.forEach((alias) => {
        if (noOverwrite && commands.has(alias)) return;
        commands.set(alias, cmd);
      });
    }
  } catch (error) {
    console.error(`Error loading ${label} commands:`, error.message);
  }
}

function registerFunCommands(commands) {
  // Don't clobber file-based games (coinflip, rps, …)
  registerRegistryCommands(commands, './funCommands', 'fun', { noOverwrite: true });
}

function registerEconomyCommands(commands) {
  registerRegistryCommands(commands, './economyCommands', 'economy', { noOverwrite: true });
}

function registerRpgCommands(commands) {
  registerRegistryCommands(commands, './rpgCommands', 'rpg', { noOverwrite: true });
}

/* Simple mode (default): Ladybug Mini loads only the commands people actually use.
   Set LADYBUG_FULL=1 on the bot to bring the whole library (fun, games, economy, prank...) back. */
const SIMPLE_COMMANDS = new Set([
  'general/ping', 'general/menu', 'general/help', 'general/list', 'general/sticker', 'general/take', 'general/tts',
  'general/translate', 'general/qr', 'general/viewonce', 'general/vv2', 'general/owner', 'general/uptime',
  'general/getpp', 'general/define', 'general/wiki', 'general/ssweb', 'general/status', 'general/download',
  'general/id', 'general/poll', 'general/report', 'general/rate', 'general/diag', 'general/lbstatus',
  'ai/ai', 'ai/chatgpt', 'ai/img', 'ai/summarize',
  'media/song', 'media/play', 'media/video', 'media/tiktok', 'media/instagram', 'media/facebook',
  'media/twitter', 'media/pinterest', 'media/shazam', 'media/lyrics',
  'utility/calc', 'utility/weather', 'utility/remind', 'utility/note',
  'admin/kick', 'admin/promote', 'admin/demote', 'admin/tagall', 'admin/hidetag', 'admin/mute', 'admin/unmute',
  'admin/warn', 'admin/resetwarn', 'admin/antilink', 'admin/welcome', 'admin/goodbye', 'admin/setwelcome',
  'admin/setgoodbye', 'admin/delete', 'admin/grouplink', 'admin/chatbot',
  'owner/mode', 'owner/setprefix', 'owner/restart', 'owner/block', 'owner/unblock', 'owner/sudo',
  'owner/antidelete', 'owner/autoread', 'owner/autoreply', 'owner/broadcast', 'owner/setbotname',
  'owner/update', 'owner/reload', 'owner/micro', 'owner/human', 'owner/anticall', 'owner/pmblocker',
  'owner/reports',
]);
const simpleMode = () => process.env.LADYBUG_FULL !== '1';

function scanCommands() {
  const commands = new Map();
  const commandsPath = path.join(__dirname, '..', 'commands');

  if (!fs.existsSync(commandsPath)) {
    console.log('Commands directory not found');
    return commands;
  }

  const categories = fs.readdirSync(commandsPath);

  categories.forEach(category => {
    const categoryPath = path.join(commandsPath, category);
    if (fs.statSync(categoryPath).isDirectory()) {
      const files = fs.readdirSync(categoryPath).filter(f => f.endsWith('.js'));

      files.forEach(file => {
        if (simpleMode() && !SIMPLE_COMMANDS.has(`${category}/${file.replace(/\.js$/, '')}`)) return;
        try {
          const mod = require(path.join(categoryPath, file));
          const list = Array.isArray(mod) ? mod : (mod?.name ? [mod] : []);
          list.forEach((command) => {
            if (!command?.name) return;
            commands.set(command.name, command);
            if (command.aliases) {
              command.aliases.forEach(alias => {
                commands.set(alias, command);
              });
            }
          });
        } catch (error) {
          console.error(`Error loading command ${file}:`, error.message);
        }
      });
    }
  });

  if (!simpleMode()) {
    registerFunCommands(commands);
    registerEconomyCommands(commands);
    registerRpgCommands(commands);
  }
  return commands;
}

const loadCommands = ({ fresh = false } = {}) => {
  if (!fresh && registryCache && Date.now() - registryAt < CACHE_TTL_MS) return registryCache;
  const commands = scanCommands();
  registryCache = commands;
  registryAt = Date.now();
  return commands;
};

function invalidateCommandsCache() {
  registryCache = null;
  registryAt = 0;
}

/** Remove cached command modules from require.cache so `.reload` picks up edits. */
function clearCommandRequireCache() {
  const commandsPath = path.join(__dirname, '..', 'commands');
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(commandsPath)) delete require.cache[key];
  }
}

module.exports = {
  loadCommands,
  registerFunCommands,
  registerEconomyCommands,
  registerRpgCommands,
  invalidateCommandsCache,
  clearCommandRequireCache,
  SIMPLE_COMMANDS,
};
