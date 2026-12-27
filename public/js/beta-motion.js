/* Beta motion runtime: scroll progress bar + reveal-on-scroll. Tiny, passive, reduced-motion aware. */
(function () {
  if (window.__bmMotion) return; window.__bmMotion = 1;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var bar = document.createElement('div'); bar.id = 'bm-progress'; document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(bar); });
  var tick = false;
  addEventListener('scroll', function () {
    if (tick) return; tick = true;
    requestAnimationFrame(function () {
      var h = document.documentElement; var max = h.scrollHeight - h.clientHeight;
      bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, h.scrollTop / max) : 0) + ')'; tick = false;
    });
  }, { passive: true });
  if (reduce || !('IntersectionObserver' in window)) return;
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('bm-in'); io.unobserve(e.target); } });
  }, { threshold: .12 });
  function scan() {
    document.querySelectorAll('.hero ~ section, .section, .features > *, .steps > *, .plans > *, .faq > *').forEach(function (n) {
      if (n.__bm || n.closest('.hero') || n.closest('.wa-app')) return; n.__bm = 1;
      var r = n.getBoundingClientRect(); if (r.top < innerHeight) return; /* already on screen: leave alone */
      n.classList.add('bm-reveal'); io.observe(n);
    });
  }
  new MutationObserver(function () { scan(); }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', scan);
})();
