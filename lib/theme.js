/**
 * Site themes ("seasons").
 *
 * The admin picks a preset (Christmas, New Year, ...) and can then change every colour,
 * switch effects on and off, edit the banner, add custom CSS and schedule an automatic
 * switch. The result is stored in settings.siteTheme (so it is mirrored to MongoDB with the
 * rest of the database) and served to every visitor from GET /api/site-theme.
 */
const store = require('./store');

const hexOk = (v) => /^#[0-9a-fA-F]{3,8}$/.test(String(v || '').trim());
const cssColor = (v) => hexOk(v) || /^rgba?\([\d\s.,%/]+\)$/.test(String(v || '').trim());

/** The CSS variables a preset (or the admin) may override. Anything else is ignored. */
const VAR_KEYS = [
  'bg', 'ink', 'surface', 'surface-2', 'surface-3', 'line', 'line-strong', 'text', 'muted', 'faint',
  'brand', 'brand-hover', 'brand-soft', 'ok', 'warn', 'coin',
];

const EFFECTS = ['snow', 'lights', 'hat', 'sparkle', 'confetti', 'hearts', 'bats', 'petals', 'lanterns', 'bubbles', 'fireworks'];

const PRESETS = {
  default: {
    name: 'Ladybug Beta', emoji: '🐞', vars: {},
    effects: {}, banner: { enabled: false, text: '', link: '', cta: '' }, themeColor: '#0b0618',
  },
  christmas: {
    name: 'Christmas', emoji: '🎄',
    vars: {
      bg: '#07140f', ink: '#07140f', surface: '#0d2218', 'surface-2': '#123021', 'surface-3': '#18402b',
      line: '#1f4d33', 'line-strong': '#2f7a50', text: '#fff7ee', muted: '#b9d9c4', faint: '#7fae92',
      brand: '#e0262d', 'brand-hover': '#ff4a50', 'brand-soft': 'rgba(224,38,45,.18)',
      ok: '#5be39b', warn: '#ffd166', coin: '#ffd166',
    },
    effects: { snow: true, lights: true, hat: true, sparkle: false },
    banner: {
      enabled: true,
      text: '🎄 Merry Christmas from Ladybug Cloud! Only {days} - keep your bot flying all season. 🎁',
      link: '#/register', cta: 'Start free',
    },
    themeColor: '#07140f',
  },
  newyear: {
    name: 'New Year', emoji: '🎆',
    vars: {
      bg: '#0a0a14', ink: '#0a0a14', surface: '#14142a', 'surface-2': '#1c1c3a', 'surface-3': '#262650',
      line: '#33336b', 'line-strong': '#5252a8', text: '#fffaf0', muted: '#c9c3e6', faint: '#8c86b8',
      brand: '#ffc933', 'brand-hover': '#ffdb70', 'brand-soft': 'rgba(255,201,51,.16)',
      ok: '#5be39b', warn: '#ffc933', coin: '#ffc933',
    },
    effects: { confetti: true, sparkle: true },
    banner: { enabled: true, text: '🎆 Happy New Year from Ladybug Cloud! {days} to go.', link: '#/register', cta: 'Start free' },
    themeColor: '#0a0a14',
  },
  halloween: {
    name: 'Halloween', emoji: '🎃',
    vars: {
      bg: '#0d0a12', ink: '#0d0a12', surface: '#1a1322', 'surface-2': '#241a30', 'surface-3': '#30223f',
      line: '#44305a', 'line-strong': '#6a4a8f', text: '#fff1e0', muted: '#d1bfe3', faint: '#9a86b3',
      brand: '#ff7a00', 'brand-hover': '#ff9a3c', 'brand-soft': 'rgba(255,122,0,.16)',
      ok: '#7bf0a8', warn: '#ffb347', coin: '#ffb347',
    },
    effects: { bats: true, sparkle: true },
    banner: { enabled: true, text: '🎃 Happy Halloween! Spooky-good bot hosting.', link: '#/register', cta: 'Start free' },
    themeColor: '#0d0a12',
  },
  valentine: {
    name: "Valentine's", emoji: '💖',
    vars: {
      bg: '#16080f', ink: '#16080f', surface: '#240f1a', 'surface-2': '#321625', 'surface-3': '#431e32',
      line: '#5e2a45', 'line-strong': '#8f3f68', text: '#fff0f5', muted: '#e6bccd', faint: '#b0829a',
      brand: '#ff3d7f', 'brand-hover': '#ff6b9f', 'brand-soft': 'rgba(255,61,127,.18)',
      ok: '#5be39b', warn: '#ffc4d6', coin: '#ffc4d6',
    },
    effects: { hearts: true },
    banner: { enabled: true, text: "💖 Happy Valentine's Day from Ladybug Cloud!", link: '#/register', cta: 'Start free' },
    themeColor: '#16080f',
  },
  eid: {
    name: 'Eid / Ramadan', emoji: '🌙',
    vars: {
      bg: '#06130f', ink: '#06130f', surface: '#0c231b', 'surface-2': '#123226', 'surface-3': '#19442f',
      line: '#1f5a40', 'line-strong': '#2f8a63', text: '#fffbea', muted: '#bfe0cf', faint: '#85b5a0',
      brand: '#e6b422', 'brand-hover': '#f4cc55', 'brand-soft': 'rgba(230,180,34,.16)',
      ok: '#5be39b', warn: '#e6b422', coin: '#e6b422',
    },
    effects: { sparkle: true, lights: true },
    banner: { enabled: true, text: '🌙 Blessed celebrations from Ladybug Cloud!', link: '#/register', cta: 'Start free' },
    themeColor: '#06130f',
  },
  blackfriday: {
    name: 'Black Friday', emoji: '🛍️',
    vars: {
      bg: '#000000', ink: '#000000', surface: '#0d0d0d', 'surface-2': '#161616', 'surface-3': '#212121',
      line: '#2c2c2c', 'line-strong': '#454545', text: '#ffffff', muted: '#b5b5b5', faint: '#7d7d7d',
      brand: '#ffe600', 'brand-hover': '#fff066', 'brand-soft': 'rgba(255,230,0,.14)',
      ok: '#5be39b', warn: '#ffe600', coin: '#ffe600',
    },
    effects: { sparkle: true },
    banner: { enabled: true, text: '🛍️ Black Friday deals on Ladybug Cloud plans.', link: '#/pay', cta: 'See plans' },
    themeColor: '#000000',
  },
  ladybug: {
    name: 'Ladybug Red', emoji: '🐞',
    vars: {
      bg: '#0e0708', ink: '#0e0708', surface: '#1a0d0f', 'surface-2': '#251315', 'surface-3': '#331a1d',
      line: '#44242a', 'line-strong': '#6e3a43', text: '#fff4f2', muted: '#e0bcb8', faint: '#a98582',
      brand: '#e8352e', 'brand-hover': '#ff5b52', 'brand-soft': 'rgba(232,53,46,.18)',
      ok: '#5be39b', warn: '#ffb84d', coin: '#ffb84d',
    },
    effects: {}, banner: { enabled: false, text: '', link: '', cta: '' }, themeColor: '#0e0708',
  },
  ocean: {
    name: 'Deep Ocean', emoji: '🌊',
    vars: {
      bg: '#04101a', ink: '#04101a', surface: '#091c2b', 'surface-2': '#0e2a3f', 'surface-3': '#143a56',
      line: '#18496b', 'line-strong': '#2a7099', text: '#eef9ff', muted: '#b5d6e8', faint: '#7ba5bf',
      brand: '#22b8f0', 'brand-hover': '#5fd0ff', 'brand-soft': 'rgba(34,184,240,.17)',
      ok: '#4fe3b0', warn: '#ffd166', coin: '#ffd166',
    },
    effects: { bubbles: true },
    banner: { enabled: false, text: '', link: '', cta: '' }, themeColor: '#04101a',
  },
  neon: {
    name: 'Neon Night', emoji: '🌆',
    vars: {
      bg: '#08040f', ink: '#08040f', surface: '#130a22', 'surface-2': '#1d0f35', 'surface-3': '#2a1550',
      line: '#42207a', 'line-strong': '#7a35d6', text: '#fbf3ff', muted: '#d6bdf2', faint: '#9d7fc4',
      brand: '#ff2bd6', 'brand-hover': '#ff6ae4', 'brand-soft': 'rgba(255,43,214,.17)',
      ok: '#2bffb0', warn: '#ffe14a', coin: '#ffe14a',
    },
    effects: { sparkle: true },
    banner: { enabled: false, text: '', link: '', cta: '' }, themeColor: '#08040f',
  },
  sakura: {
    name: 'Sakura / Spring', emoji: '🌸',
    vars: {
      bg: '#150a12', ink: '#150a12', surface: '#22111d', 'surface-2': '#301829', 'surface-3': '#412137',
      line: '#5a2f4b', 'line-strong': '#8c4c75', text: '#fff2f8', muted: '#e8c3d6', faint: '#b38aa1',
      brand: '#ff7eb6', 'brand-hover': '#ffa3cc', 'brand-soft': 'rgba(255,126,182,.17)',
      ok: '#6beaa6', warn: '#ffd9a0', coin: '#ffd9a0',
    },
    effects: { petals: true },
    banner: { enabled: true, text: '🌸 Spring is here on Ladybug Cloud!', link: '#/register', cta: 'Start free' },
    themeColor: '#150a12',
  },
  easter: {
    name: 'Easter', emoji: '🐣',
    vars: {
      bg: '#0d1410', ink: '#0d1410', surface: '#16211a', 'surface-2': '#1e3024', 'surface-3': '#29402f',
      line: '#35523d', 'line-strong': '#52805f', text: '#fbfff6', muted: '#c4dccb', faint: '#8fb09a',
      brand: '#b48cff', 'brand-hover': '#cdb0ff', 'brand-soft': 'rgba(180,140,255,.17)',
      ok: '#6beaa6', warn: '#ffe08a', coin: '#ffe08a',
    },
    effects: { petals: true, sparkle: true },
    banner: { enabled: true, text: '🐣 Happy Easter from Ladybug Cloud!', link: '#/register', cta: 'Start free' },
    themeColor: '#0d1410',
  },
  lunar: {
    name: 'Lunar New Year', emoji: '🏮',
    vars: {
      bg: '#140505', ink: '#140505', surface: '#220b0b', 'surface-2': '#321212', 'surface-3': '#451a1a',
      line: '#5e2626', 'line-strong': '#923a3a', text: '#fff6e6', muted: '#ecc9b0', faint: '#b58f7a',
      brand: '#e8262a', 'brand-hover': '#ff5a4d', 'brand-soft': 'rgba(232,38,42,.2)',
      ok: '#5be39b', warn: '#ffcf4a', coin: '#ffcf4a',
    },
    effects: { lanterns: true, sparkle: true },
    banner: { enabled: true, text: '🏮 Happy Lunar New Year from Ladybug Cloud!', link: '#/register', cta: 'Start free' },
    themeColor: '#140505',
  },
  diwali: {
    name: 'Diwali', emoji: '🪔',
    vars: {
      bg: '#120a04', ink: '#120a04', surface: '#201208', 'surface-2': '#2f1b0c', 'surface-3': '#42270f',
      line: '#5c3716', 'line-strong': '#92571f', text: '#fff7e8', muted: '#ecd2a8', faint: '#b99a70',
      brand: '#ff9d1c', 'brand-hover': '#ffb94d', 'brand-soft': 'rgba(255,157,28,.18)',
      ok: '#5be39b', warn: '#ffd24d', coin: '#ffd24d',
    },
    effects: { fireworks: true, sparkle: true },
    banner: { enabled: true, text: '🪔 Happy Diwali from Ladybug Cloud!', link: '#/register', cta: 'Start free' },
    themeColor: '#120a04',
  },
  summer: {
    name: 'Summer', emoji: '☀️',
    vars: {
      bg: '#0e0b04', ink: '#0e0b04', surface: '#1b160a', 'surface-2': '#271f0e', 'surface-3': '#372c14',
      line: '#4d3e1b', 'line-strong': '#7d6428', text: '#fffbea', muted: '#e6d8a8', faint: '#b3a574',
      brand: '#ffb100', 'brand-hover': '#ffc94d', 'brand-soft': 'rgba(255,177,0,.17)',
      ok: '#5be39b', warn: '#ffb100', coin: '#ffb100',
    },
    effects: { sparkle: true },
    banner: { enabled: false, text: '', link: '', cta: '' }, themeColor: '#0e0b04',
  },
};


// Beta is the platform identity now; seasonal presets stay available but are opt-in.
const DEFAULT_ACTIVE = 'default';

function blank() {
  return { preset: DEFAULT_ACTIVE, vars: {}, effects: null, banner: null, customCss: '', schedule: { enabled: false, from: '', to: '', preset: 'default' }, auto: { enabled: false }, updatedAt: 0 };
}

function raw() {
  const s = store.getSettings ? store.getSettings() : (store.load ? store.load().settings : {});
  return s.siteTheme && typeof s.siteTheme === 'object' ? s.siteTheme : null;
}

const dateOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

/** Easter Sunday (UTC) for a year, Anonymous Gregorian algorithm. */
function easterUTC(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, month - 1, day);
}

/** The Friday after US Thanksgiving (UTC), the anchor for the Black Friday window. */
function blackFridayUTC(y) {
  const first = new Date(Date.UTC(y, 10, 1)).getUTCDay();            // weekday of 1 Nov
  const thursday = 1 + ((4 - first + 7) % 7) + 21;                      // 4th Thursday
  return Date.UTC(y, 10, thursday + 1);
}

const DAY = 86400000;

/**
 * "Auto season": the calendar picks the preset (all dates UTC, inclusive). Returns a preset id or null.
 *   New Year 27 Dec-3 Jan, Christmas 1-26 Dec, Valentine's 7-14 Feb, Halloween 24-31 Oct,
 *   Easter the week before to the day after, Black Friday the 4 days before to Cyber Monday.
 */
function autoSeason(at = Date.now()) {
  const dt = new Date(at);
  const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate();
  const day = Date.UTC(y, m - 1, d);
  const bf = blackFridayUTC(y);
  if (day >= bf - 4 * DAY && day <= bf + 3 * DAY) return 'blackfriday';
  const easter = easterUTC(y);
  if (day >= easter - 7 * DAY && day <= easter + DAY) return 'easter';
  if ((m === 12 && d >= 27) || (m === 1 && d <= 3)) return 'newyear';
  if (m === 12 && d <= 26) return 'christmas';
  if (m === 2 && d >= 7 && d <= 14) return 'valentine';
  if (m === 10 && d >= 24) return 'halloween';
  return null;
}

/** Which preset is live right now (honours the optional schedule: from/to dates in UTC, inclusive). */
function livePreset(cfg, at = Date.now()) {
  const sc = cfg.schedule || {};
  if (sc.enabled && dateOk(sc.from) && dateOk(sc.to)) {
    const from = Date.parse(sc.from + 'T00:00:00Z');
    const to = Date.parse(sc.to + 'T23:59:59Z');
    // inside the window: the chosen preset; outside: the fallback preset
    if (at >= from && at <= to) return cfg.preset;
    return PRESETS[sc.preset] ? sc.preset : 'default';
  }
  if (cfg.auto && cfg.auto.enabled) return autoSeason(at) || cfg.preset;
  return cfg.preset;
}

/** WCAG contrast helpers, so the admin is warned before publishing unreadable colours. */
function rgbOf(v) {
  const m = String(v || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function lum(rgb) {
  const [r, g, b] = rgb.map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const x = rgbOf(a), y = rgbOf(b);
  if (!x || !y) return null;
  const l1 = lum(x), l2 = lum(y);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Readability warnings for a set of resolved variables (empty when everything passes AA). */
function checkContrast(vars) {
  const v = vars || {};
  const checks = [
    ['text', 'bg', 4.5, 'Body text on the page background'],
    ['text', 'surface', 4.5, 'Body text on cards'],
    ['muted', 'surface', 4.5, 'Secondary text on cards'],
    ['brand', 'bg', 3, 'Accent colour on the page background'],
  ];
  const out = [];
  for (const [fg, bgk, min, label] of checks) {
    if (!v[fg] || !v[bgk]) continue;
    const c = contrast(v[fg], v[bgk]);
    if (c !== null && c < min) out.push({ pair: fg + '/' + bgk, ratio: Math.round(c * 100) / 100, min, message: label + ' is hard to read (contrast ' + (Math.round(c * 10) / 10) + ':1, needs ' + min + ':1).' });
  }
  return out;
}

/** The full, resolved theme every visitor receives. */
function resolved(at = Date.now()) {
  const cfg = Object.assign(blank(), raw() || {});
  const id = PRESETS[livePreset(cfg, at)] ? livePreset(cfg, at) : 'default';
  const base = PRESETS[id];
  const inWindow = id === cfg.preset; // admin overrides belong to the preset they were saved on
  const vars = Object.assign({}, base.vars, inWindow ? cfg.vars : {});
  const effects = Object.assign({}, base.effects, inWindow && cfg.effects ? cfg.effects : {});
  const banner = Object.assign({}, base.banner, inWindow && cfg.banner ? cfg.banner : {});
  return {
    preset: id, name: base.name, emoji: base.emoji, vars, effects, banner,
    customCss: inWindow ? cfg.customCss || '' : '',
    themeColor: vars.bg || base.themeColor || '#0b0618',
    // Christmas countdown target for the {days} placeholder (next 25 Dec, UTC)
    target: nextTarget(id, at),
    auto: !!(cfg.auto && cfg.auto.enabled), warnings: checkContrast(Object.assign({}, PRESETS.default.vars, vars)),
    updatedAt: cfg.updatedAt || 0,
  };
}

function nextTarget(id, at) {
  const y = new Date(at).getUTCFullYear();
  const labels = { christmas: 'Christmas', newyear: 'New Year', halloween: 'Halloween', valentine: "Valentine's Day", easter: 'Easter', blackfriday: 'Black Friday' };
  if (!labels[id]) return null;
  const stamp = (yr) => {
    if (id === 'easter') return easterUTC(yr);
    if (id === 'blackfriday') return blackFridayUTC(yr);
    const d = { christmas: [11, 25], newyear: [0, 1], halloween: [9, 31], valentine: [1, 14] }[id];
    return Date.UTC(yr, d[0], d[1], 0, 0, 0);
  };
  let t = stamp(y);
  if (t < at - DAY) t = stamp(y + 1);
  return { ts: t, label: labels[id] };
}

function admin() {
  const cfg = Object.assign(blank(), raw() || {});
  const live = resolved();
  return {
    config: cfg,
    live,
    presets: Object.entries(PRESETS).map(([id, p]) => ({ id, name: p.name, emoji: p.emoji, vars: p.vars, effects: p.effects, banner: p.banner })),
    varKeys: VAR_KEYS,
    effectKeys: EFFECTS,
    warnings: live.warnings,
    autoNow: autoSeason(),
  };
}

function update(body) {
  const b = body || {};
  const cur = Object.assign(blank(), raw() || {});
  const next = Object.assign({}, cur);
  if (b.preset !== undefined) {
    if (!PRESETS[b.preset]) throw new Error('Unknown theme');
    // switching preset clears the old preset's manual tweaks unless the request carries new ones
    if (b.preset !== cur.preset) { next.vars = {}; next.effects = null; next.banner = null; next.customCss = ''; }
    next.preset = b.preset;
  }
  if (b.vars && typeof b.vars === 'object') {
    next.vars = {};
    for (const k of VAR_KEYS) if (b.vars[k] !== undefined && b.vars[k] !== '' && cssColor(b.vars[k])) next.vars[k] = String(b.vars[k]).trim();
  }
  if (b.effects && typeof b.effects === 'object') {
    next.effects = {};
    for (const k of EFFECTS) if (b.effects[k] !== undefined) next.effects[k] = !!b.effects[k];
  }
  if (b.banner && typeof b.banner === 'object') {
    const bn = b.banner;
    next.banner = {
      enabled: !!bn.enabled,
      text: String(bn.text || '').slice(0, 240),
      link: /^(#\/|https?:\/\/|\/)[^\s<>"']{0,200}$/.test(String(bn.link || '')) ? String(bn.link) : '',
      cta: String(bn.cta || '').slice(0, 30),
    };
  }
  if (b.customCss !== undefined) {
    // admin-only field; strip anything that could close the style tag or load remote code
    next.customCss = String(b.customCss || '').replace(/<\/?style[^>]*>/gi, '').replace(/@import[^;]*;?/gi, '').slice(0, 8000);
  }
  if (b.schedule && typeof b.schedule === 'object') {
    const s = b.schedule;
    next.schedule = {
      enabled: !!s.enabled && dateOk(s.from) && dateOk(s.to),
      from: dateOk(s.from) ? s.from : '',
      to: dateOk(s.to) ? s.to : '',
      preset: PRESETS[s.preset] ? s.preset : 'default',
    };
  }
  if (b.auto && typeof b.auto === 'object') next.auto = { enabled: !!b.auto.enabled };
  next.updatedAt = Date.now();
  store.setSettings({ siteTheme: next });
  return admin();
}

function reset() {
  store.setSettings({ siteTheme: Object.assign(blank(), { preset: 'default', updatedAt: Date.now() }) });
  return admin();
}

module.exports = { resolved, admin, update, reset, autoSeason, checkContrast, contrast, PRESETS, VAR_KEYS, EFFECTS };
