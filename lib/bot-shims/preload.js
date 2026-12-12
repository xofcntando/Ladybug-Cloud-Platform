/**
 * Ladybug Cloud - bot preload (runs inside the bot process via `node -r`).
 *
 * Makes the bot's uptime survive restarts: process.uptime() starts from the total the bot had
 * already reached (LADYBUG_UPTIME_BASE, kept by the platform) instead of from zero, so `.uptime`,
 * `.menu`, `.wings` and `.sysinfo` keep counting after a redeploy, a crash or a manual restart.
 * The current total is reported to the platform every 20 seconds; the platform stores it in the
 * database (mirrored to MongoDB), so at most 20 seconds are ever lost.
 */
(function () {
  if (typeof process.send !== 'function' || process.env.LADYBUG_WEB !== '1') return;
  const base = Math.max(0, Number(process.env.LADYBUG_UPTIME_BASE) || 0);
  const real = process.uptime.bind(process);
  process.uptime = () => base + real();
  process.env.LADYBUG_UPTIME_CARRIED = String(Math.floor(base));
  const beat = () => { try { process.send({ type: 'uptime-beat', seconds: Math.floor(base + real()) }); } catch (e) { /* parent gone */ } };
  setTimeout(beat, 3000).unref();
  setInterval(beat, 20000).unref();
  process.on('exit', beat);
})();
