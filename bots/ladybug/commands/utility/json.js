/**
 * JSON - format, validate and minify JSON
 * Usage: .json {"a":1,"b":[2,3]}   |   .json min {"a": 1}
 */
module.exports = {
  name: 'json',
  aliases: ['jsonfmt', 'formatjson', 'jsonpretty'],
  category: 'utility',
  description: 'Format, validate or minify JSON',
  usage: '.json [pretty|min] <json>',
  async execute(sock, msg, args, extra) {
    let mode = 'pretty';
    let raw = args.join(' ');
    const first = String(args[0] || '').toLowerCase();
    if (first === 'min' || first === 'minify' || first === 'compact') { mode = 'min'; raw = args.slice(1).join(' '); }
    else if (first === 'pretty' || first === 'format' || first === 'beautify') { raw = args.slice(1).join(' '); }
    if (!raw.trim()) return extra.reply('🧩 Usage: `.json {"name":"ladybug","ok":true}`\nAlso: `.json min {...}`');
    let data;
    try { data = JSON.parse(raw); } catch (e) { return extra.reply(`❌ Invalid JSON: ${e.message}`); }
    const out = mode === 'min' ? JSON.stringify(data) : JSON.stringify(data, null, 2);
    const type = Array.isArray(data) ? `array (${data.length})` : typeof data === 'object' && data ? `object (${Object.keys(data).length} keys)` : typeof data;
    const trimmed = out.length > 3000 ? out.slice(0, 3000) + '\n… (truncated)' : out;
    return extra.reply(`🧩 *Valid JSON* — ${type}\n\n\`\`\`\n${trimmed}\n\`\`\``);
  },
};
