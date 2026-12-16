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

const EFFECTS = ['snow', 'lights', 'hat', 'sparkle', 'confetti', 'hearts', 'bats'];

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
};

// Beta is the platform identity now; seasonal presets stay available but are opt-in.
const DEFAULT_ACTIVE = 'default';

function blank() {
  return { preset: DEFAULT_ACTIVE, vars: {}, effects: null, banner: null, customCss: '', schedule: { enabled: false, from: '', to: '', preset: 'default' }, updatedAt: 0 };
}

function raw() {
  const s = store.getSettings ? store.getSettings() : (store.load ? store.load().settings : {});
  return s.siteTheme && typeof s.siteTheme === 'object' ? s.siteTheme : null;
}

const dateOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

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
  return cfg.preset;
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
    updatedAt: cfg.updatedAt || 0,
  };
}

function nextTarget(id, at) {
  const y = new Date(at).getUTCFullYear();
  const d = { christmas: [11, 25], newyear: [0, 1], halloween: [9, 31], valentine: [1, 14] }[id];
  if (!d) return null;
  let t = Date.UTC(y, d[0], d[1], 0, 0, 0);
  if (t < at - 24 * 3600 * 1000) t = Date.UTC(y + 1, d[0], d[1], 0, 0, 0);
  return { ts: t, label: ({ christmas: 'Christmas', newyear: 'New Year', halloween: 'Halloween', valentine: "Valentine's Day" })[id] };
}

function admin() {
  const cfg = Object.assign(blank(), raw() || {});
  return {
    config: cfg,
    live: resolved(),
    presets: Object.entries(PRESETS).map(([id, p]) => ({ id, name: p.name, emoji: p.emoji, vars: p.vars, effects: p.effects, banner: p.banner })),
    varKeys: VAR_KEYS,
    effectKeys: EFFECTS,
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
  next.updatedAt = Date.now();
  store.setSettings({ siteTheme: next });
  return admin();
}

function reset() {
  store.setSettings({ siteTheme: Object.assign(blank(), { preset: 'default', updatedAt: Date.now() }) });
  return admin();
}

module.exports = { resolved, admin, update, reset, PRESETS, VAR_KEYS, EFFECTS };
