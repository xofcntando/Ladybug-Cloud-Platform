/** Colour converter. Usage: .color #8b5cf6 | .color 139 92 246 */
module.exports = {
  name: 'color', aliases: ['colour', 'hex'], category: 'utility',
  description: 'Convert a colour between HEX, RGB and HSL', usage: '.color #8b5cf6  |  .color 139 92 246',
  async execute(sock, msg, args, extra) {
    let r, g, b; const raw = args.join(' ').trim();
    const hex = raw.replace(/^#/, '').match(/^([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) { let h = hex[1]; if (h.length === 3) h = h.split('').map((c) => c + c).join(''); r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16); }
    else { const n = raw.split(/[\s,]+/).map(Number); if (n.length === 3 && n.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) [r, g, b] = n; }
    if (r === undefined) return extra.reply('🎨 Usage: `.color #8b5cf6` or `.color 139 92 246`');
    const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
    let h = 0; if (d) h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
    h = Math.round((h * 60 + 360) % 360); const l = (mx + mn) / 2, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    const HEX = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    return extra.reply(`🎨 *Colour*\n\nHEX: ${HEX}\nRGB: ${r}, ${g}, ${b}\nHSL: ${h}°, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`);
  },
};
