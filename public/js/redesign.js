/* Ladybug Cloud — Redesign UI runtime.
   Adds the dark/light theme toggle and keeps <meta name="theme-color"> in sync.
   Purely additive: no existing element ids, data attributes or feature hooks change. */
(function () {
  var KEY = 'lb_ui_theme';
  var root = document.documentElement;

  function current() {
    return root.getAttribute('data-lb-theme') === 'light' ? 'light' : 'dark';
  }

  function applyMeta(theme) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f7fb' : '#070810');
  }

  function syncButton() {
    var btn = document.getElementById('lbThemeToggle');
    if (!btn) return;
    var light = current() === 'light';
    btn.textContent = light ? '\u263E' : '\u2600';
    btn.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
    btn.setAttribute('title', light ? 'Switch to dark mode' : 'Switch to light mode');
    btn.setAttribute('aria-pressed', light ? 'true' : 'false');
  }

  function setTheme(theme) {
    theme = theme === 'light' ? 'light' : 'dark';
    if (theme === 'light') root.setAttribute('data-lb-theme', 'light');
    else root.removeAttribute('data-lb-theme');
    try { localStorage.setItem(KEY, theme); } catch (e) { /* ignore */ }
    applyMeta(theme);
    syncButton();
  }

  function toggle() {
    setTheme(current() === 'light' ? 'dark' : 'light');
  }

  function init() {
    var btn = document.getElementById('lbThemeToggle');
    if (btn) {
      btn.addEventListener('click', toggle);
    }
    applyMeta(current());
    syncButton();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.LBUI = { getTheme: current, setTheme: setTheme, toggle: toggle };
})();
