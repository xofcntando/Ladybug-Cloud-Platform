/* In-app announcements. Admin posts a title + text; every signed-in user sees it in the app
 * (and gets a notification). No phone number is involved, so nothing about the sender is exposed. */
const crypto = require('crypto');
const db = require('./store');
const MAX = 50;
const list = () => { if (!Array.isArray(db.data.announcements)) db.data.announcements = []; return db.data.announcements; };
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

function latest(limit = 20) { return list().slice(-limit).reverse().map((a) => ({ id: a.id, title: a.title, body: a.body, ts: a.ts })); }
function add({ title, body }) {
  const t = clean(title, 80), b = clean(body, 1000);
  if (!t || !b) return { error: 'Title and message are required' };
  const a = { id: 'an_' + crypto.randomBytes(5).toString('hex'), title: t, body: b, ts: Date.now() };
  const l = list(); l.push(a);
  if (l.length > MAX) l.splice(0, l.length - MAX);
  db.save();
  return { announcement: a };
}
function remove(id) { const l = list(); const i = l.findIndex((a) => a.id === id); if (i < 0) return false; l.splice(i, 1); db.save(); return true; }
module.exports = { latest, add, remove };
