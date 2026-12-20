/**
 * Command Loader - Separate module to avoid circular dependencies
 */

const fs = require('fs');
const path = require('path');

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
  'general/getpp', 'general/define', 'general/wiki', 'general/ssweb',
  'ai/ai', 'ai/chatgpt', 'ai/img',
  'media/song', 'media/play', 'media/video', 'media/tiktok', 'media/instagram', 'media/facebook',
  'media/twitter', 'media/pinterest', 'media/shazam', 'media/lyrics',
  'utility/calc', 'utility/weather', 'utility/remind',
  'admin/kick', 'admin/promote', 'admin/demote', 'admin/tagall', 'admin/hidetag', 'admin/mute', 'admin/unmute',
  'admin/warn', 'admin/resetwarn', 'admin/antilink', 'admin/welcome', 'admin/goodbye', 'admin/setwelcome',
  'admin/setgoodbye', 'admin/delete', 'admin/grouplink', 'admin/chatbot',
  'owner/mode', 'owner/setprefix', 'owner/restart', 'owner/block', 'owner/unblock', 'owner/sudo',
  'owner/antidelete', 'owner/autoread', 'owner/autoreply', 'owner/broadcast', 'owner/setbotname',
  'owner/update', 'owner/reload', 'owner/micro', 'owner/human', 'owner/anticall', 'owner/pmblocker',
]);
const simpleMode = () => process.env.LADYBUG_FULL !== '1';

const loadCommands = () => {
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
};

module.exports = { loadCommands, registerFunCommands, registerEconomyCommands, registerRpgCommands };

