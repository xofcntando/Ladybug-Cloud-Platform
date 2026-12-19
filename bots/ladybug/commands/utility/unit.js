/**
 * Unit Converter - convert length, weight, temperature, speed and data sizes
 * Usage: .unit 10 km mi | .unit 100 f c | .unit 5 kg lb | .unit 1 gb mb
 */
const FACTORS = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254, nmi: 1852 },
  weight: { kg: 1, g: 0.001, mg: 0.000001, lb: 0.45359237, oz: 0.028349523125, t: 1000, st: 6.35029318 },
  data: { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4, bit: 0.125 },
  speed: { kmh: 1, mph: 1.609344, ms: 3.6, kn: 1.852 },
};
const ALIASES = { meter: 'm', meters: 'm', metre: 'm', metres: 'm', kilometer: 'km', kilometers: 'km', kilometre: 'km', centimetre: 'cm', centimeter: 'cm', millimetre: 'mm', millimeter: 'mm', mile: 'mi', miles: 'mi', yard: 'yd', yards: 'yd', feet: 'ft', foot: 'ft', inch: 'in', inches: 'in', kilogram: 'kg', kilograms: 'kg', gram: 'g', grams: 'g', pound: 'lb', pounds: 'lb', ounce: 'oz', ounces: 'oz', tonne: 't', ton: 't', byte: 'b', bytes: 'b', kilobyte: 'kb', megabytes: 'mb', megabyte: 'mb', gigabytes: 'gb', gigabyte: 'gb', terabytes: 'tb', terabyte: 'tb', 'km/h': 'kmh', kph: 'kmh', 'm/s': 'ms', knots: 'kn', knot: 'kn' };
const TEMP = new Set(['c', 'f', 'k', 'celsius', 'fahrenheit', 'kelvin']);
const norm = (u) => { const s = String(u || '').toLowerCase().trim(); return ALIASES[s] || s; };
const fmt = (n) => { if (!isFinite(n)) return '0'; const a = Math.abs(n); return a >= 1e9 ? n.toExponential(4) : String(Number(n.toFixed(6))); };

function convertTemp(value, from, to) {
  let c;
  if (from === 'c' || from === 'celsius') c = value;
  else if (from === 'f' || from === 'fahrenheit') c = (value - 32) * 5 / 9;
  else c = value - 273.15;
  if (to === 'c' || to === 'celsius') return c;
  if (to === 'f' || to === 'fahrenheit') return c * 9 / 5 + 32;
  return c + 273.15;
}

module.exports = {
  name: 'unit',
  aliases: ['units', 'convertunit'],
  category: 'utility',
  description: 'Convert units (length, weight, temperature, data, speed)',
  usage: '.unit <value> <from> <to>   e.g. .unit 10 km mi',
  async execute(sock, msg, args, extra) {
    const [rawVal, rawFrom, rawTo] = args;
    const value = Number(rawVal);
    if (!rawVal || !rawFrom || !rawTo || !isFinite(value)) {
      return extra.reply('🔁 *Unit converter*\n\nUsage: `.unit <value> <from> <to>`\n\nExamples:\n`.unit 10 km mi`\n`.unit 100 f c`\n`.unit 5 kg lb`\n`.unit 2 gb mb`\n\nSupported: length, weight, temperature, data, speed.');
    }
    const from = norm(rawFrom), to = norm(rawTo);
    if (TEMP.has(from) && TEMP.has(to)) {
      return extra.reply(`🌡️ *${value} ${from.toUpperCase()} = ${fmt(convertTemp(value, from, to))} ${to.toUpperCase()}*`);
    }
    for (const [cat, table] of Object.entries(FACTORS)) {
      if (table[from] && table[to]) {
        return extra.reply(`📐 *${value} ${from} = ${fmt(value * table[from] / table[to])} ${to}*`);
      }
    }
    return extra.reply(`❌ Cannot convert *${rawFrom}* to *${rawTo}*. Supported: km, m, cm, mm, mi, yd, ft, in, nmi, kg, g, mg, lb, oz, t, b, kb, mb, gb, tb, c, f, k, kmh, mph, ms, kn.`);
  },
};
