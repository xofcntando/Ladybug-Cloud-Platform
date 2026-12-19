/**
 * JWT Decode - inspect a JWT header and payload (no signature verification)
 * Usage: .jwt eyJhbGciOi...
 */
function b64urlDecode(part) {
  const s = String(part).replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return Buffer.from(s + pad, 'base64').toString('utf8');
}

module.exports = {
  name: 'jwt',
  aliases: ['jwtdecode', 'decodejwt'],
  category: 'utility',
  description: 'Decode a JWT header and payload (does not verify signature)',
  usage: '.jwt <token>',
  async execute(sock, msg, args, extra) {
    const token = args.join('').trim();
    if (!token) return extra.reply('🔏 Usage: `.jwt <token>`\nShows the header and payload without verifying the signature.');
    const parts = token.split('.');
    if (parts.length < 2) return extra.reply('❌ Not a JWT: expected three dot-separated parts.');
    let header, payload;
    try { header = JSON.parse(b64urlDecode(parts[0])); payload = JSON.parse(b64urlDecode(parts[1])); }
    catch (e) { return extra.reply('❌ Could not decode JWT: ' + e.message); }
    const exp = payload.exp ? new Date(payload.exp * 1000).toISOString() : null;
    const expired = payload.exp ? payload.exp * 1000 < Date.now() : null;
    return extra.reply(`🔏 *JWT decoded* _(signature not verified)_\n\n*Header*\n\`\`\`\n${JSON.stringify(header, null, 2)}\n\`\`\`\n*Payload*\n\`\`\`\n${JSON.stringify(payload, null, 2)}\n\`\`\`${exp ? `\nExpires: ${exp}${expired ? ' *(expired)*' : ''}` : ''}`);
  },
};
