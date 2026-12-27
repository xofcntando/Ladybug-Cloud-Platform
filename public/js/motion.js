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
