/* Tech background: drifting node network + faint scanning grid. Canvas 2D, ~60 lines, pauses when hidden. */
(function () {
  if (window.__techBg) return; window.__techBg = 1;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cv = document.createElement('canvas'); cv.id = 'tech-bg'; cv.setAttribute('aria-hidden', 'true');
  var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = Math.min(devicePixelRatio || 1, 2), pts = [], raf = 0, mx = -999, my = -999;
  function chromeFree() { var h = document.documentElement; return h.dataset.app === '1' || h.dataset.appweb === '1' || document.body && document.body.dataset.page === '/web' || /#\/web/.test(location.hash); }
  function size() {
    W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.round(Math.min(90, Math.max(24, W * H / 16000))); if (W < 640) n = Math.round(n * .6);
    while (pts.length < n) pts.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .35, vy: (Math.random() - .5) * .35, r: Math.random() * 1.4 + .6, a: Math.random() < .15 });
    pts.length = n;
  }
  function frame() {
    raf = 0; if (document.hidden) return;
    ctx.clearRect(0, 0, W, H);
    var L = W < 640 ? 100 : 140;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (!reduce) { p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > W) p.vx *= -1; if (p.y < 0 || p.y > H) p.vy *= -1; }
      for (var j = i + 1; j < pts.length; j++) {
        var q = pts[j], dx = p.x - q.x, dy = p.y - q.y, d = dx * dx + dy * dy;
        if (d < L * L) { ctx.strokeStyle = 'rgba(167,139,250,' + (.22 * (1 - Math.sqrt(d) / L)).toFixed(3) + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
      }
      var m = Math.hypot(p.x - mx, p.y - my);
      if (m < 160) { ctx.strokeStyle = 'rgba(56,200,255,' + (.35 * (1 - m / 160)).toFixed(3) + ')'; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(mx, my); ctx.stroke(); }
      ctx.fillStyle = p.a ? 'rgba(245,158,11,.85)' : 'rgba(196,181,253,.7)'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
    }
    if (!reduce) raf = requestAnimationFrame(frame);
  }
  function start() { if (!raf) raf = requestAnimationFrame(frame); }
  function init() {
    if (chromeFree()) return;
    document.body.insertBefore(cv, document.body.firstChild); size(); start();
    addEventListener('resize', function () { size(); start(); }, { passive: true });
    addEventListener('pointermove', function (e) { mx = e.clientX; my = e.clientY; }, { passive: true });
    addEventListener('pointerleave', function () { mx = my = -999; });
    document.addEventListener('visibilitychange', start);
    addEventListener('hashchange', function () { cv.style.display = chromeFree() ? 'none' : ''; });
  }
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);
})();
