/* =====================================================================
   Ladybug Cloud — Follow-us gate + social rewards
   ---------------------------------------------------------------------
   - First open: a lightweight modal asks visitors to follow Ntandomods on
     Instagram, YouTube and TikTok. Each platform pays bonus coins once.
   - Logged-in visitors claim through POST /api/social/claim. Guests can
     still open the links; their intended claims are remembered in
     localStorage and auto-claimed right after login / registration.
   - Skipping hides the gate for 24h (localStorage). Once all three are
     claimed on the account the gate never shows again.
   - A permanent "Follow us" block is rendered anywhere an element has
     data-lb-social-block (landing footer + wallet).
   - The follow itself is honour-based: the site cannot verify it.
   ===================================================================== */
(function () {
  'use strict';

  var KEY_DISMISS = 'lb_social_gate_dismissed_at';
  var KEY_PENDING = 'lb_social_pending';
  var DAY_MS = 24 * 60 * 60 * 1000;

  // Keep these in sync with lib/social-rewards.js on the server.
  var PLATFORMS = [
    { id: 'instagram', label: 'Instagram', handle: 'ntandomodszw', url: 'https://www.instagram.com/ntandomodszw/', reward: 15 },
    { id: 'youtube', label: 'YouTube', handle: 'Ntandomods', url: 'https://www.youtube.com/@Ntandomods', reward: 15 },
    { id: 'tiktok', label: 'TikTok', handle: 'ntandomods', url: 'https://www.tiktok.com/@ntandomods', reward: 15 }
  ];

  var currentUser = null;
  var rewards = null;
  var lastCoins = null;
  var opened = {};
  var gateEl = null;
  var gateOpen = false;
  var flushing = false;
  var authPrompt = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg, kind) {
    if (typeof window.toast === 'function') return window.toast(msg, kind || 'ok');
    try {
      var t = document.getElementById('toast');
      if (!t) return;
      t.textContent = msg;
      t.className = 'toast ' + (kind || 'ok') + ' show';
      clearTimeout(t._timer);
      t._timer = setTimeout(function () { t.className = 'toast'; }, 3200);
    } catch (e) { /* ignore */ }
  }

  function storeGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storeSet(key, val) {
    try { localStorage.setItem(key, val); } catch (e) { /* ignore */ }
  }
  function storeRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  function getPending() {
    try {
      var raw = JSON.parse(storeGet(KEY_PENDING) || '[]');
      return Array.isArray(raw) ? raw.filter(function (id) { return typeof id === 'string'; }) : [];
    } catch (e) { return []; }
  }
  function savePending(list) {
    if (!list || !list.length) storeRemove(KEY_PENDING);
    else storeSet(KEY_PENDING, JSON.stringify(list));
  }
  function addPending(id) {
    var list = getPending();
    if (list.indexOf(id) < 0) list.push(id);
    savePending(list);
  }
  function removePending(id) {
    savePending(getPending().filter(function (x) { return x !== id; }));
  }

  function isDismissed() {
    var raw = Number(storeGet(KEY_DISMISS) || 0);
    return !!(raw && Date.now() - raw < DAY_MS);
  }
  function dismissForDay() {
    storeSet(KEY_DISMISS, String(Date.now()));
  }

  function isAuthRoute() {
    var path = (location.hash.replace(/^#/, '') || '/').split('?')[0];
    return path === '/login' || path === '/register' || path === '/reset' || path === '/verify';
  }

  function apiJson(path, opts) {
    opts = opts || {};
    return fetch(path, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error((data && data.error) || ('Request failed (' + res.status + ')'));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }

  function localRewards() {
    return {
      platforms: PLATFORMS.map(function (p) {
        return { id: p.id, label: p.label, url: p.url, reward: p.reward, claimed: false, claimedAt: null };
      }),
      totalEarned: 0,
      guest: true
    };
  }

  function activeRewards() {
    return rewards || localRewards();
  }

  function platformMeta(id) {
    for (var i = 0; i < PLATFORMS.length; i++) if (PLATFORMS[i].id === id) return PLATFORMS[i];
    return { id: id, label: id, handle: '', url: '#', reward: 15 };
  }

  function allClaimed() {
    if (!currentUser || !rewards || !rewards.platforms) return false;
    return rewards.platforms.every(function (p) { return p.claimed; });
  }

  function refreshNavCoins() {
    if (!lastCoins) return;
    var n = document.getElementById('navCoinsN');
    if (n) n.textContent = lastCoins.totalCoins != null ? lastCoins.totalCoins : (lastCoins.coins || 0);
    if (typeof window.loadWallet === 'function') {
      try { window.loadWallet(); } catch (e) { /* ignore */ }
    }
  }

  /* ------------------------------------------------------------ gate UI */
  function ensureGate() {
    if (gateEl) return gateEl;
    gateEl = document.createElement('div');
    gateEl.className = 'lb-social-back';
    gateEl.id = 'lbSocialGate';
    gateEl.setAttribute('role', 'dialog');
    gateEl.setAttribute('aria-modal', 'true');
    gateEl.setAttribute('aria-labelledby', 'lbSocialTitle');
    gateEl.hidden = true;
    gateEl.addEventListener('click', onGateClick);
    document.body.appendChild(gateEl);
    return gateEl;
  }

  function closeGate() {
    gateOpen = false;
    authPrompt = false;
    if (gateEl) {
      gateEl.hidden = true;
      gateEl.classList.remove('show');
    }
  }

  /* Never ambush a visitor: wait until they have had a look around (or scrolled) before asking. */
  var soonTimer = null;
  function showGateSoon() {
    if (gateOpen || soonTimer) return;
    soonTimer = setTimeout(function () {
      soonTimer = null;
      if (!isDismissed() && !isAuthRoute()) showGate();
    }, 25000);
  }
  function showGate() {
    if (isAuthRoute()) return;
    if (gateOpen) return renderGate();
    ensureGate();
    gateOpen = true;
    gateEl.hidden = false;
    gateEl.classList.add('show');
    renderGate();
  }

  function cardHTML(p) {
    var meta = platformMeta(p.id);
    var handle = meta.handle || '';
    var reward = p.reward != null ? p.reward : meta.reward;
    var isOpened = !!opened[p.id];
    var pending = getPending().indexOf(p.id) >= 0;
    var body;
    if (p.claimed) {
      body = '<span class="lb-social-claimed">Claimed &#10003;</span>';
    } else if (!currentUser && pending) {
      body = '<span class="lb-social-pending">Sign in to claim +' + esc(reward) + ' coins</span>';
    } else if (isOpened) {
      body = '<button type="button" class="btn btn-primary btn-sm lb-social-claim" data-social-claim="' + esc(p.id) + '">I followed &mdash; claim +' + esc(reward) + ' coins</button>';
    } else {
      body = '<span class="lb-social-hint">Open the page, follow, then come back to claim.</span>';
    }
    return (
      '<article class="lb-social-card' + (p.claimed ? ' is-claimed' : '') + '" data-platform="' + esc(p.id) + '">' +
        '<div class="lb-social-card-head">' +
          '<span class="lb-social-badge lb-social-' + esc(p.id) + '">' + esc(p.label.charAt(0)) + '</span>' +
          '<div><b>' + esc(p.label) + '</b><span>@' + esc(handle) + '</span></div>' +
        '</div>' +
        '<a class="btn ' + (isOpened || p.claimed ? '' : 'btn-primary') + ' btn-sm lb-social-open" href="' + esc(p.url) + '" target="_blank" rel="noopener" data-social-open="' + esc(p.id) + '">' +
          (isOpened ? 'Open again' : 'Open ' + esc(p.label)) +
        '</a>' +
        '<div class="lb-social-card-foot">' + body + '</div>' +
      '</article>'
    );
  }

  function renderGate() {
    if (!gateEl) return;
    var data = activeRewards();
    var claimedCount = data.platforms.filter(function (p) { return p.claimed; }).length;
    var balance = '';
    if (currentUser && lastCoins) {
      var total = lastCoins.totalCoins != null ? lastCoins.totalCoins : (lastCoins.coins || 0);
      balance = '<span class="lb-social-balance"><i class="coin-dot"></i>' + esc(total) + ' coins</span>';
    }
    var prompt = '';
    if (!currentUser && authPrompt) {
      prompt =
        '<div class="lb-social-authprompt">' +
          '<b>Almost there!</b> Sign in or create an account to claim your bonus coins. Your claim will be applied automatically right after you sign in.' +
          '<div class="lb-social-authacts">' +
            '<a class="btn btn-primary btn-sm" href="#/login" data-social-auth="login">Log in</a>' +
            '<a class="btn btn-sm" href="#/register" data-social-auth="register">Create account</a>' +
          '</div>' +
        '</div>';
    }
    gateEl.innerHTML =
      '<div class="lb-social-sheet">' +
        '<div class="lb-social-head">' +
          '<div>' +
            '<span class="lb-social-kicker">Bonus coins</span>' +
            '<h2 id="lbSocialTitle">Follow Ntandomods to unlock Ntando / Ladybug Cloud</h2>' +
            '<p class="lb-social-sub">Follow all three pages and earn ' + esc(data.platforms.reduce(function (s, p) { return s + (p.reward || 0); }, 0)) + ' bonus coins on your account.</p>' +
          '</div>' +
          balance +
        '</div>' +
        '<div class="lb-social-note">Honour-based reward: we can\u2019t verify a follow automatically. Open each page, follow, then tap <b>I followed</b> to claim. One reward per platform per account, forever.</div>' +
        '<div class="lb-social-progress"><span>' + claimedCount + ' of ' + data.platforms.length + ' claimed</span><div class="lb-social-bar"><i style="width:' + Math.round((claimedCount / Math.max(1, data.platforms.length)) * 100) + '%"></i></div></div>' +
        '<div class="lb-social-grid">' + data.platforms.map(cardHTML).join('') + '</div>' +
        prompt +
        '<div class="lb-social-foot">' +
          '<button type="button" class="lb-social-skip" data-social-skip="1">Skip for now</button>' +
        '</div>' +
      '</div>';
  }

  function onGateClick(e) {
    var target = e.target;
    var openBtn = target.closest ? target.closest('[data-social-open]') : null;
    if (openBtn) {
      var oid = openBtn.getAttribute('data-social-open');
      opened[oid] = true;
      // Let the anchor open its new tab, then reveal the claim button.
      setTimeout(function () { if (gateOpen) renderGate(); }, 0);
      return;
    }
    var claimBtn = target.closest ? target.closest('[data-social-claim]') : null;
    if (claimBtn) {
      e.preventDefault();
      claimPlatform(claimBtn.getAttribute('data-social-claim'), claimBtn);
      return;
    }
    var skip = target.closest ? target.closest('[data-social-skip]') : null;
    if (skip) {
      dismissForDay();
      closeGate();
      return;
    }
    var auth = target.closest ? target.closest('[data-social-auth]') : null;
    if (auth) {
      closeGate();
      return; // anchor href handles navigation
    }
  }

  /* ------------------------------------------------------------ claiming */
  async function fetchRewards() {
    if (!currentUser) { rewards = null; return null; }
    try {
      var r = await apiJson('/api/social/rewards');
      rewards = { platforms: r.platforms || [], totalEarned: r.totalEarned || 0 };
      if (r.coins) lastCoins = r.coins;
      return rewards;
    } catch (e) {
      return rewards;
    }
  }

  async function flushPending() {
    if (!currentUser || flushing) return;
    var pending = getPending();
    if (!pending.length) return;
    flushing = true;
    var total = 0;
    var labels = [];
    try {
      for (var i = 0; i < pending.length; i++) {
        var id = pending[i];
        var p = rewards && rewards.platforms ? rewards.platforms.filter(function (x) { return x.id === id; })[0] : null;
        if (p && p.claimed) { removePending(id); continue; }
        try {
          var r = await apiJson('/api/social/claim', { method: 'POST', body: { platform: id } });
          total += Number(r.added) || 0;
          labels.push(platformMeta(id).label);
          if (r.platforms) rewards = { platforms: r.platforms, totalEarned: r.totalEarned || 0 };
          if (r.coins) lastCoins = r.coins;
          removePending(id);
        } catch (e) {
          if (e && e.status === 409) removePending(id);
        }
      }
      try { await fetchRewards(); } catch (e) { /* ignore */ }
      if (total > 0) {
        toast('+' + total + ' coins added for following ' + labels.join(', '));
        refreshNavCoins();
      }
    } finally {
      flushing = false;
    }
  }

  async function claimPlatform(id, btn) {
    if (!currentUser) {
      addPending(id);
      authPrompt = true;
      renderGate();
      return;
    }
    if (btn) { btn.disabled = true; btn.innerHTML = 'Claiming...'; }
    try {
      var r = await apiJson('/api/social/claim', { method: 'POST', body: { platform: id } });
      rewards = { platforms: r.platforms || [], totalEarned: r.totalEarned || 0 };
      if (r.coins) lastCoins = r.coins;
      toast('+' + r.added + ' coins for following ' + platformMeta(id).label);
      refreshNavCoins();
      if (allClaimed()) closeGate();
      else renderGate();
      refreshBlocks();
    } catch (e) {
      if (e && e.status === 409) {
        try { await fetchRewards(); } catch (_) { /* ignore */ }
        toast(e.message || 'Already claimed');
        if (allClaimed()) closeGate();
        else renderGate();
        refreshBlocks();
      } else {
        toast((e && e.message) || 'Could not claim reward', 'err');
        if (btn) { btn.disabled = false; btn.innerHTML = 'I followed &mdash; claim +' + platformMeta(id).reward + ' coins'; }
      }
    }
  }

  /* ------------------------------------------------------- permanent block */
  function blockHTML(data) {
    var guest = !currentUser;
    var links = data.platforms.map(function (p) {
      var meta = platformMeta(p.id);
      var handle = meta.handle || '';
      var reward = p.reward != null ? p.reward : meta.reward;
      var status = p.claimed
        ? '<span class="sf-status is-claimed">Claimed &#10003;</span>'
        : '<span class="sf-status">' + (guest ? 'Sign in to earn +' + esc(reward) : 'Earn +' + esc(reward)) + '</span>';
      return (
        '<a class="sf-link' + (p.claimed ? ' is-claimed' : '') + '" href="' + esc(p.url) + '" target="_blank" rel="noopener">' +
          '<span class="sf-name">' + esc(p.label) + ' <small>@' + esc(handle) + '</small></span>' +
          status +
        '</a>'
      );
    }).join('');
    var extra = '';
    if (currentUser && data.totalEarned > 0) {
      extra = '<span class="sf-earned">' + esc(data.totalEarned) + ' coins earned</span>';
    }
    return (
      '<div class="social-follow">' +
        '<div class="social-follow-head">' +
          '<b>Follow us</b>' +
          '<span>Follow Ntandomods on Instagram, YouTube &amp; TikTok to earn bonus coins.' + (guest ? ' <a href="#/login">Sign in</a> to claim.' : '') + '</span>' +
          extra +
        '</div>' +
        '<div class="social-follow-links">' + links + '</div>' +
      '</div>'
    );
  }

  async function refreshBlocks() {
    var els = document.querySelectorAll('[data-lb-social-block]');
    if (!els.length) return;
    if (currentUser && !rewards) {
      try { await fetchRewards(); } catch (e) { /* ignore */ }
    }
    var data = currentUser && rewards ? rewards : localRewards();
    var html = blockHTML(data);
    for (var i = 0; i < els.length; i++) els[i].innerHTML = html;
  }

  /* --------------------------------------------------------------- lifecycle */
  async function sync(user) {
    var nextUser = user || null;
    var changedUser = (!!nextUser) !== (!!currentUser) || (nextUser && currentUser && nextUser.id !== currentUser.id);
    if (changedUser) { opened = {}; authPrompt = false; }
    currentUser = nextUser;
    if (currentUser) {
      await fetchRewards();
      await flushPending();
      refreshBlocks();
      if (allClaimed()) { closeGate(); return; }
      if (!isDismissed() && !isAuthRoute()) showGateSoon();
      else if (isAuthRoute()) closeGate();
      else closeGate();
    } else {
      rewards = null;
      lastCoins = null;
      refreshBlocks();
      if (!isDismissed() && !isAuthRoute()) showGateSoon();
      else closeGate();
    }
  }

  async function afterAuth() {
    try {
      var res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (!res.ok) return;
      var data = await res.json();
      if (data && data.user) await sync(data.user);
    } catch (e) { /* ignore */ }
  }

  function reset() {
    currentUser = null;
    rewards = null;
    lastCoins = null;
    authPrompt = false;
    closeGate();
  }

  window.LBSOCIAL = {
    PLATFORMS: PLATFORMS,
    sync: sync,
    afterAuth: afterAuth,
    refreshBlocks: refreshBlocks,
    reset: reset,
    openGate: function () { authPrompt = false; showGate(); }
  };

  // If app.js already booted before this script (or for safety), sync once.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(afterAuth, 300); });
  } else {
    setTimeout(afterAuth, 300);
  }
})();
