// Panel bootstrap: clears stale disk, installs the bot dependencies once, then starts Ladybug Cloud.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
process.chdir(__dirname);
const botDir = path.join(__dirname, 'bots', 'ladybug');
const env = { ...process.env, PUPPETEER_SKIP_DOWNLOAD: 'true', NPM_CONFIG_DANGEROUSLY_ALLOW_ALL_SCRIPTS: 'true' };

// Auto-clear disk BEFORE anything else runs. On a panel-hosted container the disk limit is
// small and hard: when it fills, session writes fail with ENOSPC and every bot on the box
// stops reconnecting. This is the same module the app arms on a timer, run once here so a
// restart always starts from a clean scratch state — and so the result is visible in the
// panel console right at the top of the log.
try {
  const cleaner = require('./lib/disk-cleaner').create();
  const r = cleaner.clean({ reason: 'panel-boot' });
  const freed = (r.freedBytes / 1048576).toFixed(1);
  console.log(
    `[panel-start] disk auto-clear: ${freed} MB freed (${r.removed} item(s), ${r.deep ? 'deep' : 'normal'} sweep), ` +
    `${r.usedPctAfter}% used, ${r.freeMbAfter} MB free`
  );
} catch (e) {
  console.error('[panel-start] disk auto-clear skipped:', e.message);
}

if (fs.existsSync(path.join(botDir, 'package.json')) && !fs.existsSync(path.join(botDir, 'node_modules'))) {
  console.log('[panel-start] installing bot dependencies (first start only, this can take a few minutes)...');
  const r = spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--maxsockets=2', '--legacy-peer-deps'], { cwd: botDir, stdio: 'inherit', env });
  if (r.status !== 0) console.error('[panel-start] bot dependency install exited with', r.status, '(platform will still start)');
}
require('./server.js');
