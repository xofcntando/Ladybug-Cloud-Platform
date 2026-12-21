/* Ladybug Cloud — on-demand module loader.
 *
 * The long tail of feature modules is declared in index.html as inert
 * <script type="text/x-lazy-module" data-src="..." data-group="..."> tags.
 * They are not fetched or parsed on first paint. The router calls
 * LB_LAZY.ensureForPath(path) before rendering a route, and a small idle
 * prefetch warms the non-WhatsApp modules once the page is interactive.
 * Every module still exposes its original window.* global, so nothing else
 * in the app has to change.
 */
(function () {
  'use strict';
  if (window.LB_LAZY && window.LB_LAZY.__ready) return;

  var bySrc = {};
  var byGroup = {};
  var pending = {};

  function collect() {
    var tags = document.querySelectorAll('script[type="text/x-lazy-module"]');
    for (var i = 0; i < tags.length; i++) {
      var src = tags[i].getAttribute('data-src');
      if (!src || bySrc[src]) continue;
      bySrc[src] = true;
      var groups = (tags[i].getAttribute('data-group') || '').split(',');
      for (var g = 0; g < groups.length; g++) {
        var name = groups[g].trim();
        if (!name) continue;
        (byGroup[name] = byGroup[name] || []).push(src);
      }
    }
  }
  collect();

  function loadOne(src) {
    if (pending[src]) return pending[src];
    pending[src] = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.setAttribute('data-lazy-loaded', '1');
      s.onload = function () { resolve(src); };
      s.onerror = function () {
        console.warn('[lazy] could not load', src);
        delete pending[src];
        resolve(null);
      };
      document.head.appendChild(s);
    });
    return pending[src];
  }

  function ensureSrcs(list) {
    if (!list || !list.length) return Promise.resolve([]);
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(loadOne(list[i]));
    return Promise.all(out);
  }

  function ensureGroup(name) {
    return ensureSrcs(byGroup[name] || []);
  }

  var PATH_GROUP = {
    '/web': ['web'],
    '/dashboard': ['dashboard'],
    '/plans': ['plans'],
    '/parental': ['parental'],
    '/business': ['business'],
    '/feedback': ['hub'],
    '/security': ['security']
  };

  function ensureForPath(path) {
    var groups = PATH_GROUP[path] || [];
    if (!groups.length) return Promise.resolve([]);
    return Promise.all(groups.map(ensureGroup));
  }

  function prefetchIdle() {
    // These are small and are used by chrome/auto-prompt flows, so warm them
    // after first interaction instead of blocking the initial render.
    var idle = ['hub', 'security', 'parental', 'business', 'plans'];
    for (var i = 0; i < idle.length; i++) ensureGroup(idle[i]);
  }

  function scheduleIdle() {
    if (window.requestIdleCallback) {
      window.requestIdleCallback(prefetchIdle, { timeout: 2500 });
    } else {
      setTimeout(prefetchIdle, 1500);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleIdle, { once: true });
  } else {
    scheduleIdle();
  }

  window.LB_LAZY = {
    __ready: true,
    ensureSrcs: ensureSrcs,
    ensureGroup: ensureGroup,
    ensureForPath: ensureForPath,
    prefetchIdle: prefetchIdle,
    groups: function () { return Object.keys(byGroup); }
  };
})();
