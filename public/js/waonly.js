/* Ladybug WhatsApp - the WhatsApp-only app.
 *
 * Loaded in <head>, before app.js. It only does anything inside the native "Ladybug WhatsApp" Android
 * app (user agent contains LadybugWA). It keeps the app on the WhatsApp console: any other page
 * (dashboard, storage, pay, ...) is bounced back to the chats, and the app bar / tab bar are hidden by
 * css/waonly.css. Sign-in screens stay reachable so you can log in.
 */
(function () {
  var forced = false;
  try { if (/[?&]wa=1\b/.test(location.search)) localStorage.setItem('lb_waonly', '1'); if (/[?&]wa=0\b/.test(location.search)) localStorage.removeItem('lb_waonly'); forced = localStorage.getItem('lb_waonly') === '1'; } catch (e) { /* private mode */ }
  if (!/LadybugWA/.test(navigator.userAgent) && !forced) return; // forced = preview in a normal browser: add ?wa=1
  document.documentElement.setAttribute('data-waonly', '1');
  var ALLOW = ['/web', '/login', '/register', '/verify', '/reset', '/terms', '/join'];
  function path() { return (location.hash.replace('#', '') || '/').split('?')[0]; }
  function gate(e) {
    if (ALLOW.indexOf(path()) >= 0) return;
    if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
    location.replace(location.pathname + '#/web');
  }
  gate();
  window.addEventListener('hashchange', gate);
})();
