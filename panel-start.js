// Panel bootstrap: installs the bot dependencies once, then starts Ladybug Cloud.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
process.chdir(__dirname);
const botDir = path.join(__dirname, 'bots', 'ladybug');
const env = { ...process.env, PUPPETEER_SKIP_DOWNLOAD: 'true', NPM_CONFIG_DANGEROUSLY_ALLOW_ALL_SCRIPTS: 'true' };
if (fs.existsSync(path.join(botDir, 'package.json')) && !fs.existsSync(path.join(botDir, 'node_modules'))) {
  console.log('[panel-start] installing bot dependencies (first start only, this can take a few minutes)...');
  const r = spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--maxsockets=2', '--legacy-peer-deps'], { cwd: botDir, stdio: 'inherit', env });
  if (r.status !== 0) console.error('[panel-start] bot dependency install exited with', r.status, '(platform will still start)');
}
require('./server.js');
