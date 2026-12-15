/* Ladybug Cloud - seasonal site themes.
   Loads the admin's chosen theme from /api/site-theme and dresses the whole site:
   colours (CSS variables), snow, lights, banner, custom CSS. Cached so there is no flash. */
(function () {
  var KEY = 'lb_site_theme';
  var FX_KEY = 'lb_fx_off';
  var root = document.documentElement;
  var applied = [];
  var raf = 0;
  var styleEl = null;

  function reduced() { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function fxOff() { try { return localStorage.getItem(FX_KEY) === '1'; } catch (e) { return false; } }

  function countdown(t) {
    if (!t || !t.ts) return '';
    var ms = t.ts - Date.now();
    if (ms <= 0) return 'today';
    var d = Math.ceil(ms / 86400000);
    return d + (d === 1 ? ' day' : ' days') + ' to ' + t.label;
  }

  function clear() {
    applied.forEach(function (k) { root.style.removeProperty('--' + k); });
    applied = [];
    ['fxSnow', 'fxLights', 'fxBanner', 'fxToggle', 'fxFloat'].forEach(function (id) { var e = document.getElementById(id); if (e) e.remove(); });
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    root.removeAttribute('data-site-theme');
    ['snow', 'lights', 'hat', 'sparkle', 'confetti', 'hearts', 'bats'].forEach(function (k) { root.classList.remove('fx-' + k); });
    if (styleEl) styleEl.textContent = '';
  }

  function snow(kind) {
    var c = document.createElement('canvas');
    c.id = 'fxSnow';
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    var ctx = c.getContext('2d');
    var W = 0, H = 0, flakes = [];
    function size() { W = c.width = innerWidth; H = c.height = innerHeight; }
    size();
    addEventListener('resize', size);
    var n = Math.min(140, Math.round(W / 11));
    for (var i = 0; i < n; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 2.6 + 0.8, s: Math.random() * 0.9 + 0.35, d: Math.random() * Math.PI * 2, v: Math.random() * 0.02 + 0.005 });
    function frame() {
      if (document.hidden) { raf = requestAnimationFrame(frame); return; }
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.d += f.v; f.y += f.s; f.x += Math.sin(f.d) * 0.5;
        if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; }
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }
    frame();
  }

  function floaters(emojis, count) {
    var box = document.createElement('div');
    box.id = 'fxFloat';
    box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < count; i++) {
      var s = document.createElement('span');
      s.textContent = emojis[i % emojis.length];
      s.style.left = Math.round(Math.random() * 100) + '%';
      s.style.animationDuration = (9 + Math.random() * 12).toFixed(1) + 's';
      s.style.animationDelay = (-Math.random() * 15).toFixed(1) + 's';
      s.style.fontSize = (14 + Math.random() * 16).toFixed(0) + 'px';
      box.appendChild(s);
    }
    document.body.appendChild(box);
  }

  function lights() {
    var bar = document.createElement('div');
    bar.id = 'fxLights';
    bar.setAttribute('aria-hidden', 'true');
    var n = Math.ceil(innerWidth / 38);
    var cols = ['#ff3b3b', '#ffd54a', '#3ddc84', '#4db8ff', '#ff7ad9'];
    var html = '';
    for (var i = 0; i < n; i++) html += '<i style="--c:' + cols[i % cols.length] + ';animation-delay:' + ((i % 5) * 0.35).toFixed(2) + 's"></i>';
    bar.innerHTML = html;
    document.body.appendChild(bar);
  }

  function banner(b, target) {
    if (!b || !b.enabled || !b.text) return;
    try { if (sessionStorage.getItem('lb_banner_x') === b.text) return; } catch (e) {}
    var el = document.createElement('div');
    el.id = 'fxBanner';
    var txt = String(b.text).replace(/\{days\}/g, countdown(target) || '');
    var span = document.createElement('span');
    span.textContent = txt;
    el.appendChild(span);
    if (b.cta && b.link) {
      var a = document.createElement('a');
      a.href = b.link; a.textContent = b.cta;
      el.appendChild(a);
    }
    var x = document.createElement('button');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.textContent = '\u00d7';
    x.onclick = function () { el.remove(); try { sessionStorage.setItem('lb_banner_x', b.text); } catch (e) {} };
    el.appendChild(x);
    document.body.insertBefore(el, document.body.firstChild);
  }

  function toggle() {
    var b = document.createElement('button');
    b.id = 'fxToggle'; b.type = 'button';
    b.title = 'Turn festive effects on or off';
    b.textContent = fxOff() ? '\u2728' : '\u2744\ufe0f';
    b.onclick = function () {
      try { localStorage.setItem(FX_KEY, fxOff() ? '0' : '1'); } catch (e) {}
      apply(window.__lbTheme);
    };
    document.body.appendChild(b);
  }

  function apply(t) {
    if (!t) return;
    window.__lbTheme = t;
    if (!document.body) { document.addEventListener('DOMContentLoaded', function () { apply(t); }); return; }
    clear();
    if (!styleEl) { styleEl = document.createElement('style'); styleEl.id = 'siteThemeCss'; document.head.appendChild(styleEl); }
    root.setAttribute('data-site-theme', t.preset || 'default');
    var v = t.vars || {};
    Object.keys(v).forEach(function (k) { root.style.setProperty('--' + k, v[k]); applied.push(k); });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && t.themeColor) meta.setAttribute('content', t.themeColor);
    styleEl.textContent = t.customCss || '';
    // The Ladybug WhatsApp app is a WhatsApp look-alike: no snow, lights, hats, banners or effect toggle there.
    if (document.documentElement.hasAttribute('data-waonly')) { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) {} return; }
    banner(t.banner, t.target);
    var fx = t.effects || {};
    var anyFx = Object.keys(fx).some(function (k) { return fx[k]; });
    if (anyFx) toggle();
    if (!fxOff() && !reduced()) {
      Object.keys(fx).forEach(function (k) { if (fx[k]) root.classList.add('fx-' + k); });
      if (fx.snow) snow();
      if (fx.lights) lights();
      if (fx.hearts) floaters(['\u2764\ufe0f', '\ud83d\udc96', '\ud83d\udc95'], 14);
      if (fx.bats) floaters(['\ud83e\udd87', '\ud83c\udf83', '\ud83d\udd77\ufe0f'], 12);
      if (fx.confetti) floaters(['\ud83c\udf8a', '\u2728', '\ud83c\udf89', '\ud83c\udf86'], 18);
      if (fx.sparkle) floaters(['\u2728', '\u2b50'], 12);
    } else if (fx.hat) {
      root.classList.add('fx-hat');
    }
    try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) {}
  }

  function load() {
    fetch('/api/site-theme', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(apply).catch(function () {});
  }

  // paint instantly from the last known theme, then refresh from the server
  try { var cached = JSON.parse(localStorage.getItem(KEY) || 'null'); if (cached && cached.preset) { var v = cached.vars || {}; Object.keys(v).forEach(function (k) { root.style.setProperty('--' + k, v[k]); applied.push(k); }); } } catch (e) {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
  setInterval(load, 5 * 60 * 1000);
  window.LBTheme = { apply: apply, reload: load };
})();
