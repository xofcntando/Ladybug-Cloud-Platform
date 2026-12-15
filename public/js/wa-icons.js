/* Ladybug icon set: rounded 1.9px strokes with a small filled "spot" on every icon (our own look,
 * not the stock WhatsApp glyphs). Loaded before app.js; app.js merges these over its built-in icons. */
(function () {
  'use strict';
  var svg = function (body, size) {
    size = size || 24;
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  };
  var spot = function (x, y, r) { return '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 1.25) + '" fill="currentColor" stroke="none"/>'; };
  var bubble = 'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6.500L7 21.500V18H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z';

  var main = {
    chat: svg('<path d="' + bubble + '"/>' + spot(9, 11) + spot(15, 11)),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c.6-3.600 3.600-5.500 7.500-5.500s6.900 1.900 7.500 5.500"/>' + spot(12, 8, 1.1), 22),
    bots: svg('<path d="M12 6.500a7 7 0 0 1 7 7c0 3.900-3.100 7-7 7s-7-3.100-7-7a7 7 0 0 1 7-7z"/><path d="M12 6.500v14M10 4.500 8.500 2.500M14 4.500l1.500-2"/>' + spot(8.700, 12.500) + spot(15.300, 14.500) + spot(8.800, 17, 1)),
    moon: svg('<path d="M20 14.500A8.500 8.500 0 1 1 9.500 4 6.500 6.500 0 0 0 20 14.500z"/>' + spot(15.500, 8.500, 1), 22),
    'new': svg('<path d="' + bubble + '"/><path d="M12 8v6M9 11h6"/>', 22),
    search: svg('<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>' + spot(9, 9.500, 1), 20),
    send: svg('<path d="M3 11.500 20.500 4 16 20l-4.500-6.500L3 11.500z"/><path d="m11.500 13.500 4-5"/>'),
    emoji: svg('<circle cx="12" cy="12" r="9"/><path d="M8.500 14.500c.9 1.300 2.100 2 3.500 2s2.600-.7 3.500-2"/>' + spot(9, 9.800) + spot(15, 9.800), 26),
    lock: svg('<rect x="5" y="10.500" width="14" height="10" rx="3"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>', 12),
    radar: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.500"/><path d="m12 12 5-5"/>' + spot(12, 12, 1.1), 22)
  };
  var more = {
    clip: svg('<path d="m20 11-8.500 8.500a5 5 0 0 1-7-7L13 4a3.300 3.300 0 0 1 4.700 4.700L9.200 17.200a1.700 1.700 0 0 1-2.400-2.400L14.500 7"/>'),
    find: svg('<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>' + spot(9, 9.500, 1), 22),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500"/>' + spot(12, 7.800, 1.150), 22),
    star: svg('<path d="m12 3 2.700 5.600 6.100.9-4.400 4.300 1 6.100L12 17l-5.400 2.900 1-6.100-4.400-4.300 6.100-.9z"/>'),
    chev: svg('<path d="m6 9 6 6 6-6"/>', 16),
    doc: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 16.500h4"/>', 30)
  };
  window.LBICONS = { main: main, more: more, svg: svg, spot: spot };
})();
