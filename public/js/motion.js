/* Motion helpers: staggered reveal of cards as they appear, button ripple. Pure progressive enhancement. */
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var SEL = '.card,.panel,.bot-card,.plan,.plan-card,.step-card,.cmd-card,.bento-card,.usecase,.quote,.usage-card,.stat,.mr-tile,tr';
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('mo-in'); io.unobserve(e.target); } });
  }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
  function scan(root) {
    var n = 0;
    (root.querySelectorAll ? root.querySelectorAll(SEL) : []).forEach(function (el) {
      if (el.dataset.mo || el.tagName === 'TR') return;
      el.dataset.mo = '1';
      var r = el.getBoundingClientRect();
      if (r.width === 0) return;
      el.style.setProperty('--mo-i', Math.min(n++, 10));
      el.classList.add('mo-pre');
      io.observe(el);
    });
  }
  var view = document.getElementById('view') || document.body;
  var t;
  new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { scan(view); }, 30); }).observe(view, { childList: true, subtree: true });
  scan(view);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.btn');
    if (!b) return;
    var r = b.getBoundingClientRect(), d = Math.max(r.width, r.height), s = document.createElement('span');
    s.className = 'mo-ripple'; s.style.cssText = 'width:' + d + 'px;height:' + d + 'px;left:' + (e.clientX - r.left - d / 2) + 'px;top:' + (e.clientY - r.top - d / 2) + 'px';
    b.appendChild(s); setTimeout(function () { s.remove(); }, 650);
  }, true);
})();

(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var $ = function (s, r) { return (r || document).querySelector(s); };

  /* scroll progress bar */
  var bar = document.createElement('div'); bar.id = 'mo-progress'; document.body.appendChild(bar);
  addEventListener('scroll', function () { var h = document.documentElement; bar.style.transform = 'scaleX(' + (h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight)) + ')'; }, { passive: true });

  /* split hero headline into words that rise in */
  function splitHero() {
    var h = $('.hero h1'); if (!h || h.dataset.moSplit) return; h.dataset.moSplit = '1';
    var w = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (c) {
        if (c.nodeType === 3) {
          var frag = document.createDocumentFragment();
          c.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            var sp = document.createElement('span'); sp.className = 'mo-word'; sp.style.setProperty('--w', w++); sp.textContent = part; frag.appendChild(sp);
          });
          c.replaceWith(frag);
        } else if (c.nodeType === 1 && c.tagName !== 'BR') walk(c);
      });
    })(h);
  }

  /* count-up for numbers in the stats band */
  var cio = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return; cio.unobserve(e.target);
      var b = e.target, m = b.textContent.match(/\d+/); if (!m || /\//.test(b.textContent)) return;
      var end = +m[0], pre = b.textContent.slice(0, m.index), post = b.textContent.slice(m.index + m[0].length), t0 = performance.now();
      (function tick(t) { var p = Math.min(1, (t - t0) / 1400), v = Math.round(end * (1 - Math.pow(1 - p, 3))); b.textContent = pre + v + post; if (p < 1) requestAnimationFrame(tick); })(t0);
    });
  }, { threshold: 0.6 });
  function counters() { document.querySelectorAll('.sb-item b').forEach(function (b) { if (!b.dataset.moC) { b.dataset.moC = '1'; cio.observe(b); } }); }

  /* 3D tilt + parallax on cards (desktop pointer only) */
  var TILT = '.bot-card,.plan,.plan-card,.bento-card,.usecase,.step-card,.cmd-card,.quote';
  if (matchMedia('(hover: hover)').matches) {
    document.addEventListener('mousemove', function (e) {
      var c = e.target.closest && e.target.closest(TILT); if (!c) return;
      var r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      c.classList.add('mo-tilt'); c.classList.remove('mo-leave');
      c.style.transform = 'perspective(800px) rotateX(' + (-y * 8).toFixed(2) + 'deg) rotateY(' + (x * 10).toFixed(2) + 'deg) translateY(-4px)';
    }, { passive: true });
    document.addEventListener('mouseout', function (e) {
      var c = e.target.closest && e.target.closest(TILT); if (!c || (e.relatedTarget && c.contains(e.relatedTarget))) return;
      c.classList.add('mo-leave'); c.style.transform = '';
    });
    /* hero phone follows the cursor a little */
    document.addEventListener('mousemove', function (e) {
      var v = $('.hero-visual'); if (!v) return;
      var x = (e.clientX / innerWidth - .5) * 14, y = (e.clientY / innerHeight - .5) * 10;
      v.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    }, { passive: true });
  }

  /* confetti on success toasts about coins / rewards / created / saved */
  var cv, cx, parts = [], run = false;
  function confetti() {
    if (!cv) { cv = document.createElement('canvas'); cv.id = 'mo-confetti'; document.body.appendChild(cv); cx = cv.getContext('2d'); }
    cv.width = innerWidth; cv.height = innerHeight;
    var cols = ['#8b5cf6', '#ec4899', '#38bdf8', '#facc15', '#34d399'];
    for (var i = 0; i < 90; i++) parts.push({ x: innerWidth / 2, y: innerHeight * .6, vx: (Math.random() - .5) * 16, vy: -Math.random() * 15 - 4, s: Math.random() * 7 + 4, c: cols[i % 5], r: Math.random() * 6, vr: (Math.random() - .5) * .4, life: 120 });
    if (run) return; run = true;
    (function frame() {
      cx.clearRect(0, 0, cv.width, cv.height);
      parts = parts.filter(function (p) { return p.life-- > 0; });
      parts.forEach(function (p) { p.vy += .35; p.x += p.vx; p.y += p.vy; p.r += p.vr; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.globalAlpha = Math.min(1, p.life / 40); cx.fillStyle = p.c; cx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .6); cx.restore(); });
      if (parts.length) requestAnimationFrame(frame); else { run = false; cx.clearRect(0, 0, cv.width, cv.height); }
    })();
  }
  window.moConfetti = confetti;
  var origToast = window.toast;
  if (typeof origToast === 'function') window.toast = function (msg, kind) { origToast.apply(this, arguments); if ((kind || 'ok') === 'ok' && /coin|claimed|reward|created|started|saved|deleted|paid|welcome|success/i.test(String(msg))) confetti(); };

  var t; new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { splitHero(); counters(); }, 30); }).observe(document.getElementById('view') || document.body, { childList: true, subtree: true });
  splitHero(); counters();
})();
