/**
 * Follow-us rewards.
 *
 * One config constant holds the three social profiles so they are easy to
 * change. Each platform pays SOCIAL_REWARD_COINS (default 15) bonus coins once
 * per account, forever. The site cannot verify a follow, so claiming is an
 * honour-based click-through: the visitor opens the profile, then confirms
 * "I followed" to claim the reward.
 *
 * Claim state lives on the user as:
 *   user.socialRewards = { instagram: { at, coins }, youtube: {...}, tiktok: {...} }
 */
const billing = require('./billing');

const num = (v, d) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : d;
};

const PLATFORMS = [
  { id: 'instagram', label: 'Instagram', handle: 'ntandomodszw', url: 'https://www.instagram.com/ntandomodszw/' },
  { id: 'youtube', label: 'YouTube', handle: 'Ntandomods', url: 'https://www.youtube.com/@Ntandomods' },
  { id: 'tiktok', label: 'TikTok', handle: 'ntandomods', url: 'https://www.tiktok.com/@ntandomods' },
];

const cfg = {
  rewardCoins: Math.max(0, Math.round(num(process.env.SOCIAL_REWARD_COINS, 15))),
};

function findPlatform(platformId) {
  const id = String(platformId == null ? '' : platformId).trim().toLowerCase();
  return PLATFORMS.find((p) => p.id === id) || null;
}

function rewardsOf(user) {
  return (user && user.socialRewards && typeof user.socialRewards === 'object') ? user.socialRewards : {};
}

/** Public shape returned by GET /api/social/rewards and claim responses. */
function summary(user) {
  const rewards = rewardsOf(user);
  const platforms = PLATFORMS.map((p) => {
    const rec = rewards[p.id];
    const claimed = !!(rec && rec.at);
    return {
      id: p.id,
      label: p.label,
      url: p.url,
      reward: cfg.rewardCoins,
      claimed,
      claimedAt: claimed ? rec.at : null,
    };
  });
  const totalEarned = PLATFORMS.reduce((sum, p) => {
    const rec = rewards[p.id];
    return sum + (rec && rec.at ? (Number(rec.coins) || 0) : 0);
  }, 0);
  return { platforms, totalEarned };
}

/**
 * Claim one platform's follow reward.
 * Returns { ok:true, platform, added, at } or { ok:false, code, error }.
 * Synchronous, so two rapid requests cannot both pass the duplicate check.
 */
function claim(user, platformId) {
  if (!user) return { ok: false, code: 401, error: 'Not authenticated' };
  const platform = findPlatform(platformId);
  if (!platform) return { ok: false, code: 400, error: 'Unknown social platform' };
  user.socialRewards = rewardsOf(user);
  if (user.socialRewards[platform.id] && user.socialRewards[platform.id].at) {
    return { ok: false, code: 409, error: `You already claimed the ${platform.label} reward` };
  }
  const at = Date.now();
  const coins = cfg.rewardCoins;
  const added = billing.grantBonus(user, coins, `Follow reward: ${platform.label}`);
  user.socialRewards[platform.id] = { at, coins: added || coins };
  return { ok: true, platform: platform.id, added: added || 0, at };
}

module.exports = {
  cfg,
  PLATFORMS,
  findPlatform,
  summary,
  claim,
};
