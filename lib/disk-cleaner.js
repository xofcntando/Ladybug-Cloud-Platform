/**
 * Automatic disk cleaner.
 *
 * Bots and the site leave scratch files behind (video conversions, yt-dlp folders, pairing
 * folders, half-finished uploads, npm logs, package caches). On a small disk — the panel
 * gives this server 10 GB — those add up until a bot cannot write its session or the
 * container hits its disk limit and every write starts failing with ENOSPC.
 *
 * This module sweeps ONLY known scratch locations, on a timer, and does a deeper sweep when
 * the disk is nearly full. It also sweeps the panel's own build caches (~/.npm-cache,
 * ~/.cache, ~/.npm, ~/.tmp) which is where a Node container on Pterodactyl/Hydrodactyl
 * quietly loses gigabytes.
 *
 * It never touches: db.json, login sessions, bot sessions/data, the chat ledger, or any
 * file in a user's Drive (storage/u). Those are real data.
 *
 * Env:
 *   DISK_CLEAN=off                 disable everything
 *   DISK_CLEAN_INTERVAL_MIN=30     sweep interval
 *   DISK_CLEAN_HIGH_PCT=85         "disk is nearly full" threshold -> deep sweep
 *   DISK_CLEAN_FREE_MB=512         also deep-sweep when free space drops below this
 *   DISK_CLEAN_BOOT=1              sweep once shortly after boot (default on)
 *   DISK_CLEAN_QUIET=1             only log when something was actually freed
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Names created in the OS temp dir by the bots/installer that are safe to delete once stale.
const TMP_PATTERNS = [/^ytv-/, /^ytdlp-/, /^ladybug_\d+\.zip$/, /^ladybug_pair_/, /\.part$/];

function sizeOf(p) {
  let total = 0;
  let st;
  try { st = fs.lstatSync(p); } catch (e) { return 0; }
  if (st.isSymbolicLink()) return 0;
  if (!st.isDirectory()) return st.size;
  let entries = [];
  try { entries = fs.readdirSync(p); } catch (e) { return 0; }
  for (const n of entries) total += sizeOf(path.join(p, n));
  return total;
}

function newestMtime(p) {
  let st;
  try { st = fs.lstatSync(p); } catch (e) { return 0; }
  let newest = st.mtimeMs;
  if (st.isDirectory() && !st.isSymbolicLink()) {
    let entries = [];
    try { entries = fs.readdirSync(p); } catch (e) { return newest; }
    for (const n of entries) newest = Math.max(newest, newestMtime(path.join(p, n)));
  }
  return newest;
}

function remove(p) {
  const bytes = sizeOf(p);
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { return 0; }
  return fs.existsSync(p) ? 0 : bytes;
}

/** Delete direct children of `dir` older than `maxAgeMs` that pass `match`. */
function sweepDir(dir, maxAgeMs, match, now) {
  let freed = 0;
  let files = 0;
  let entries = [];
  try { entries = fs.readdirSync(dir); } catch (e) { return { freed, files }; }
  for (const name of entries) {
    if (match && !match(name)) continue;
    const p = path.join(dir, name);
    if (now - newestMtime(p) < maxAgeMs) continue;
    const b = remove(p);
    if (b || !fs.existsSync(p)) { freed += b; files++; }
  }
  return { freed, files };
}

/** Delete the whole directory's contents but keep the directory itself. */
function emptyDir(dir, maxAgeMs, now) {
  let freed = 0;
  let files = 0;
  let entries = [];
  try { entries = fs.readdirSync(dir); } catch (e) { return { freed, files }; }
  for (const name of entries) {
    const p = path.join(dir, name);
    if (maxAgeMs && now - newestMtime(p) < maxAgeMs) continue;
    const b = remove(p);
    if (b || !fs.existsSync(p)) { freed += b; files++; }
  }
  return { freed, files };
}

function mb(bytes) {
  return (bytes / 1048576).toFixed(1);
}

function create(opts = {}) {
  const DATA_DIR = opts.dataDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const TMP = opts.tmpDir || process.env.TMPDIR || os.tmpdir();
  const HOME = opts.homeDir || process.env.HOME || os.homedir();
  const ROOT = opts.rootDir || path.join(__dirname, '..');
  const STORAGE = opts.storageDir || process.env.STORAGE_DIR || path.join(DATA_DIR, 'storage');
  const HIGH_PCT = opts.highPct || Math.min(98, Math.max(50, parseInt(process.env.DISK_CLEAN_HIGH_PCT || '85', 10)));
  const FREE_MB = opts.freeMb || Math.max(64, parseInt(process.env.DISK_CLEAN_FREE_MB || '512', 10));
  const intervalMin = opts.intervalMin || Math.max(5, parseInt(process.env.DISK_CLEAN_INTERVAL_MIN || '30', 10));
  const quiet = opts.quiet != null ? opts.quiet : String(process.env.DISK_CLEAN_QUIET || '') === '1';
  const diskInfo = opts.diskInfo || (() => {
    try { const s = fs.statfsSync(DATA_DIR); return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize }; } catch (e) { return null; }
  });

  let timer = null;
  let last = null;
  let runs = 0;
  let totalFreed = 0;

  function usedPct() {
    const d = diskInfo();
    if (!d || !d.totalBytes) return null;
    return Math.round(((d.totalBytes - d.freeBytes) / d.totalBytes) * 100);
  }
  function freeMb() {
    const d = diskInfo();
    return d ? Math.round(d.freeBytes / 1048576) : null;
  }
  /* The "low free space" trigger only makes sense on a real volume. A unit test or a
     tiny overlay filesystem reports a few hundred bytes and would otherwise look
     permanently critical, so the rule is skipped below 2 GB. */
  function lowFree() {
    const d = diskInfo();
    if (!d || !d.totalBytes || d.totalBytes < 2 * 1024 * 1024 * 1024) return false;
    return d.freeBytes < FREE_MB * 1048576;
  }

  /**
   * One sweep. `force` runs the deep sweep regardless of how full the disk is.
   * `reason` is only used in the log line, so the panel console says why it ran.
   */
  function clean({ force = false, now = Date.now(), reason = 'timer' } = {}) {
    const before = usedPct();
    const freeBefore = freeMb();
    const deep = force || (before !== null && before >= HIGH_PCT) || lowFree();
    const tmpAge = deep ? 10 * MIN : 2 * HOUR;
    const report = {
      at: now, deep, reason, usedPctBefore: before, freeMbBefore: freeBefore,
      freedBytes: 0, removed: 0, details: {},
    };
    const add = (key, r) => {
      report.freedBytes += r.freed;
      report.removed += r.files;
      report.details[key] = r;
    };

    // 1. stale scratch in the OS temp dir
    add('tmp', sweepDir(TMP, tmpAge, (n) => TMP_PATTERNS.some((re) => re.test(n)), now));

    // 2. per-bot scratch folders: ladybug_<botId>/ keep the folder, drop its stale files
    let perBot = { freed: 0, files: 0 };
    try {
      for (const n of fs.readdirSync(TMP)) {
        if (!/^ladybug_[A-Za-z0-9_-]+$/.test(n) || /^ladybug_pair_/.test(n)) continue;
        const dir = path.join(TMP, n);
        let st; try { st = fs.lstatSync(dir); } catch (e) { continue; }
        if (!st.isDirectory()) continue;
        const r = sweepDir(dir, tmpAge, null, now);
        perBot.freed += r.freed; perBot.files += r.files;
      }
    } catch (e) { /* tmp unreadable */ }
    add('botTmp', perBot);

    // 3. half-finished Drive uploads and leftover session write temps
    add('uploadTmp', sweepDir(path.join(STORAGE, '.tmp'), HOUR, null, now));
    add('sessionTmp', sweepDir(path.join(DATA_DIR, 'sessions'), HOUR, (n) => n.endsWith('.tmp'), now));

    // 4. npm logs (always) and the npm download cache (only when the disk is nearly full)
    add('npmLogs', sweepDir(path.join(HOME, '.npm', '_logs'), 24 * HOUR, null, now));
    add('npmLogs2', sweepDir(path.join(HOME, '.npm-cache', '_logs'), 24 * HOUR, null, now));

    // 5. panel build caches. A Node container on a hosting panel accumulates these from
    //    every npm install and every build; they are pure cache and safe to drop.
    if (deep) {
      // caches rebuild themselves, so the whole directory goes
      const dropDir = (key, dir) => {
        const b = fs.existsSync(dir) ? remove(dir) : 0;
        add(key, { freed: b, files: b ? 1 : 0 });
      };
      dropDir('npmCache', path.join(HOME, '.npm', '_cacache'));
      dropDir('npmCachePanel', path.join(HOME, '.npm-cache', '_cacache'));
      dropDir('npmCacheNode', path.join(ROOT, 'node_modules', '.cache'));
      dropDir('npmCacheBot', path.join(ROOT, 'bots', 'ladybug', 'node_modules', '.cache'));
      add('panelCache', emptyDir(path.join(HOME, '.cache'), 0, now));
      add('panelTmp', emptyDir(path.join(HOME, '.tmp'), 0, now));
    } else {
      // light pass: caches older than three days still go, they rebuild themselves
      add('npmCache', emptyDir(path.join(HOME, '.npm', '_cacache'), 3 * DAY, now));
      add('npmCachePanel', emptyDir(path.join(HOME, '.npm-cache', '_cacache'), 3 * DAY, now));
      add('panelCache', emptyDir(path.join(HOME, '.cache'), 3 * DAY, now));
      add('panelTmp', emptyDir(path.join(HOME, '.tmp'), DAY, now));
    }

    // 6. rotated/old log files the app itself writes
    add('logs', sweepDir(path.join(DATA_DIR, 'logs'), 7 * DAY, (n) => /\.log(\.\d+)?$/.test(n), now));

    report.usedPctAfter = usedPct();
    report.freeMbAfter = freeMb();
    last = report;
    runs++;
    totalFreed += report.freedBytes;

    if (report.freedBytes > 0 || !quiet) {
      const tag = deep ? 'deep sweep' : 'sweep';
      console.log(
        `[disk] ${tag} (${reason}): freed ${mb(report.freedBytes)} MB, ${report.removed} item(s), ` +
        `disk ${report.usedPctAfter}% used, ${report.freeMbAfter} MB free`
      );
    }
    return report;
  }

  function start() {
    if (timer || String(process.env.DISK_CLEAN || '').toLowerCase() === 'off') return;
    const boot = String(process.env.DISK_CLEAN_BOOT || '1') !== '0';
    // Boot sweep: 20s in, so the panel console shows the disk state right after a restart
    // without competing with the bot restore that runs first.
    if (boot) {
      setTimeout(() => {
        try { clean({ reason: 'boot' }); } catch (e) { console.error('[disk] clean failed:', e.message); }
      }, 20 * 1000).unref();
    }
    timer = setInterval(() => {
      try { clean({ reason: 'timer' }); } catch (e) { console.error('[disk] clean failed:', e.message); }
    }, intervalMin * MIN);
    timer.unref();
    console.log(
      `[disk] auto-clear armed: every ${intervalMin} min, deep sweep at ${HIGH_PCT}% used or under ${FREE_MB} MB free` +
      (boot ? ', boot sweep in 20s' : '')
    );
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function status() {
    const d = diskInfo();
    return {
      enabled: String(process.env.DISK_CLEAN || '').toLowerCase() !== 'off',
      intervalMin, highPct: HIGH_PCT, freeMbThreshold: FREE_MB,
      disk: d ? { totalBytes: d.totalBytes, freeBytes: d.freeBytes, usedPct: usedPct(), freeMb: freeMb() } : null,
      runs, totalFreedBytes: totalFreed,
      last,
    };
  }

  return { clean, start, stop, status };
}

module.exports = { create };
