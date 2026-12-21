/* In-process HTTP test for the follow-us reward endpoints.
   Binds the real Express app to an ephemeral loopback port and uses a throwaway
   DATA_DIR so the real data/db.json is never touched.
   Run: node test/social-rewards.test.js */
'use strict';
const path = require('path');
const os = require('os');
const fs = require('fs');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-social-'));
process.env.DATA_DIR = DATA;
process.env.SESSION_SECRET = 'social-secret';
process.env.KEEP_ALIVE = 'false';
process.env.BOOT_RESUME_DELAY_SEC = '0';
delete process.env.SOCIAL_REWARD_COINS;

const PORT = Number(process.env.SOCIAL_TEST_PORT || 45813);
process.env.PORT = String(PORT);
require('../app');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('  FAIL ' + name + (extra ? ' -> ' + extra : '')); }
}
function section(t) { console.log('\n' + t); }

setTimeout(async () => {
  const base = 'http://127.0.0.1:' + PORT;
  let cookie = '';

  const call = async (method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    return { status: res.status, json };
  };

  try {
    section('unauthenticated');
    const unauthGet = await call('GET', '/api/social/rewards');
    ok('GET rewards without auth is 401', unauthGet.status === 401, unauthGet.status);
    const unauthClaim = await call('POST', '/api/social/claim', { platform: 'instagram' });
    ok('POST claim without auth is 401', unauthClaim.status === 401, unauthClaim.status);

    section('setup');
    const reg = await call('POST', '/api/auth/register', { username: 'socialtester', password: 'secret123', acceptTerms: '1' });
    ok('register succeeds', reg.status === 200 && reg.json && reg.json.ok, JSON.stringify(reg.json).slice(0, 160));

    section('GET /api/social/rewards');
    const list = await call('GET', '/api/social/rewards');
    ok('GET rewards is 200', list.status === 200, list.status);
    const platforms = (list.json && list.json.platforms) || [];
    ok('lists three platforms', platforms.length === 3, JSON.stringify(platforms));
    ok('platform ids are instagram, youtube, tiktok', platforms.map((p) => p.id).join(',') === 'instagram,youtube,tiktok');
    ok('every platform has a url', platforms.every((p) => /^https:\/\//.test(p.url)));
    ok('default reward is 15 per platform', platforms.every((p) => p.reward === 15), JSON.stringify(platforms.map((p) => p.reward)));
    ok('all start unclaimed', platforms.every((p) => p.claimed === false && p.claimedAt === null));
    ok('totalEarned starts at 0', list.json.totalEarned === 0, list.json.totalEarned);
    ok('coins summary included', list.json.coins && typeof list.json.coins.bonusCoins === 'number', JSON.stringify(list.json.coins || {}).slice(0, 120));

    section('validation + claim');
    const bad = await call('POST', '/api/social/claim', { platform: 'myspace' });
    ok('invalid platform is 400', bad.status === 400, bad.status);
    const missing = await call('POST', '/api/social/claim', {});
    ok('missing platform is 400', missing.status === 400, missing.status);

    const claim = await call('POST', '/api/social/claim', { platform: 'instagram' });
    ok('claim instagram is 200', claim.status === 200 && claim.json && claim.json.ok, JSON.stringify(claim.json).slice(0, 160));
    ok('claim adds 15 coins', claim.json.added === 15, claim.json.added);
    ok('bonusCoins increased to 15', claim.json.coins && claim.json.coins.bonusCoins === 15, JSON.stringify(claim.json.coins || {}).slice(0, 160));
    ok('totalEarned is 15', claim.json.totalEarned === 15, claim.json.totalEarned);
    const insta = claim.json.platforms.find((p) => p.id === 'instagram');
    ok('instagram marked claimed with timestamp', insta && insta.claimed === true && typeof insta.claimedAt === 'number', JSON.stringify(insta));
    ok('claim reason logged', claim.json.coins.log && claim.json.coins.log[0] && claim.json.coins.log[0].reason === 'Follow reward: Instagram', JSON.stringify((claim.json.coins.log || [])[0]));

    const dup = await call('POST', '/api/social/claim', { platform: 'instagram' });
    ok('duplicate claim is 409', dup.status === 409, dup.status);
    const after = await call('GET', '/api/social/rewards');
    ok('duplicate did not add coins', after.json.coins.bonusCoins === 15, after.json.coins.bonusCoins);
    ok('duplicate did not change totalEarned', after.json.totalEarned === 15, after.json.totalEarned);

    section('double-click idempotence');
    const [a, b] = await Promise.all([
      call('POST', '/api/social/claim', { platform: 'youtube' }),
      call('POST', '/api/social/claim', { platform: 'youtube' }),
    ]);
    const statuses = [a.status, b.status].sort();
    ok('one double-click succeeds, the other is 409', statuses[0] === 200 && statuses[1] === 409, JSON.stringify(statuses));
    const after2 = await call('GET', '/api/social/rewards');
    ok('double-click credited youtube only once', after2.json.coins.bonusCoins === 30, after2.json.coins.bonusCoins);
    ok('totalEarned is 30 after two platforms', after2.json.totalEarned === 30, after2.json.totalEarned);
    const yt = after2.json.platforms.find((p) => p.id === 'youtube');
    ok('GET shows youtube claimed', yt && yt.claimed === true && typeof yt.claimedAt === 'number', JSON.stringify(yt));

    section('third platform + stored shape');
    const tk = await call('POST', '/api/social/claim', { platform: 'tiktok' });
    ok('claim tiktok is 200', tk.status === 200 && tk.json.added === 15, JSON.stringify(tk.json).slice(0, 120));
    ok('all three claimed, totalEarned 45', tk.json.totalEarned === 45 && tk.json.platforms.every((p) => p.claimed), JSON.stringify(tk.json.platforms));
    ok('bonusCoins is 45', tk.json.coins.bonusCoins === 45, tk.json.coins.bonusCoins);
    const db = require('../lib/store');
    const user = db.findUserByUsername('socialtester');
    ok('rewards stored on the user', !!(user.socialRewards && user.socialRewards.instagram && user.socialRewards.youtube && user.socialRewards.tiktok), JSON.stringify(user.socialRewards));
    ok('stored rewards carry at + coins', user.socialRewards.instagram.coins === 15 && typeof user.socialRewards.instagram.at === 'number', JSON.stringify(user.socialRewards.instagram));

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('SOCIAL TEST ERROR', e);
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) { /* ignore */ }
    process.exit(1);
  }
}, 2500);
