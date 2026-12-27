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

  /* ---- electricity: fast jagged bolts + energy pulses racing along the links ---- */
  var bolts = [], pulses = [], nextBolt = 0;
  function jag(x1, y1, x2, y2, d, out) {
    if (d < 6) { out.push([x2, y2]); return; }
    var mx2 = (x1 + x2) / 2 + (Math.random() - .5) * d, my2 = (y1 + y2) / 2 + (Math.random() - .5) * d;
    jag(x1, y1, mx2, my2, d / 2, out); jag(mx2, my2, x2, y2, d / 2, out);
  }
  function spawnBolt(t) {
    var x1 = Math.random() * W, y1 = Math.random() < .6 ? -10 : Math.random() * H * .5;
    var x2 = x1 + (Math.random() - .5) * W * .35, y2 = y1 + H * (.35 + Math.random() * .5);
    var main = [[x1, y1]]; jag(x1, y1, x2, y2, 90, main);
    var branches = [];
    for (var k = 0; k < 3; k++) { var b = main[(Math.random() * (main.length - 2) | 0) + 1], br = [b]; jag(b[0], b[1], b[0] + (Math.random() - .5) * 240, b[1] + 80 + Math.random() * 160, 50, br); branches.push(br); }
    bolts.push({ main: main, br: branches, born: t, life: 260 + Math.random() * 140, hue: Math.random() < .6 ? '167,139,250' : '56,200,255' });
  }
  function stroke(path, a, w, c) {
    ctx.beginPath(); ctx.moveTo(path[0][0], path[0][1]); for (var i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
    ctx.strokeStyle = 'rgba(' + c + ',' + a.toFixed(3) + ')'; ctx.lineWidth = w; ctx.stroke();
  }
  function drawElectric(t) {
    if (reduce) return;
    if (t > nextBolt) { spawnBolt(t); if (Math.random() < .35) spawnBolt(t + 40); nextBolt = t + 500 + Math.random() * 1400; }
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (var i = bolts.length - 1; i >= 0; i--) {
      var b = bolts[i], age = t - b.born; if (age > b.life) { bolts.splice(i, 1); continue; }
      var f = (1 - age / b.life) * (age % 70 < 35 ? 1 : .55); /* flicker */
      ctx.shadowColor = 'rgba(' + b.hue + ',.9)'; ctx.shadowBlur = 18;
      stroke(b.main, .35 * f, 4, b.hue); stroke(b.main, .95 * f, 1.4, '255,255,255');
      for (var k = 0; k < b.br.length; k++) stroke(b.br[k], .6 * f, 1, b.hue);
    }
    ctx.restore();
    if (pulses.length < 14 && Math.random() < .25 && pts.length > 2) {
      var a = pts[Math.random() * pts.length | 0], c = pts[Math.random() * pts.length | 0];
      if (a !== c && Math.hypot(a.x - c.x, a.y - c.y) < 200) pulses.push({ a: a, b: c, t: 0, s: .05 + Math.random() * .05 });
    }
    ctx.save(); ctx.shadowColor = 'rgba(56,200,255,1)'; ctx.shadowBlur = 12;
    for (var j = pulses.length - 1; j >= 0; j--) {
      var p = pulses[j]; p.t += p.s; if (p.t >= 1) { pulses.splice(j, 1); continue; }
      var x = p.a.x + (p.b.x - p.a.x) * p.t, y = p.a.y + (p.b.y - p.a.y) * p.t;
      ctx.fillStyle = 'rgba(224,247,255,.95)'; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  function frame(t) {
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
    drawElectric(t || performance.now());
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
