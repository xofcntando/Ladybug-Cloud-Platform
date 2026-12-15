/* Ladybug WhatsApp - the WhatsApp-only app.
 *
 * Loaded in <head>, before app.js. It only does anything inside the native "Ladybug WhatsApp" Android
 * app (user agent contains LadybugWA). It keeps the app on the WhatsApp console: any other page
 * (dashboard, storage, pay, ...) is bounced back to the chats, and the app bar / tab bar are hidden by
 * css/waonly.css. Sign-in screens stay reachable so you can log in.
 */
(function () {
  if (!/LadybugWA/.test(navigator.userAgent)) return;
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
