/** Admin-only browser for the MongoDB cloud copy (collections, documents, saved images/videos/audio/files).
 *  Mounted behind requireAdmin in app.js. Read-only. Secrets (password hashes, tokens, keys) are redacted. */
const mongoSync = require('./mongo-sync');

const SECRET_KEY = /pass|hash|token|secret|apikey|api_key|otp|totp|cookie|authorization|sess$/i;
function redact(v, depth = 0) {
  if (depth > 8 || v == null) return v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  if (Buffer.isBuffer(v)) return `<${v.length} bytes>`;
  if (typeof v === 'object') {
    if (v._bsontype) return String(v);
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = SECRET_KEY.test(k) ? '<hidden>' : redact(x, depth + 1);
    return o;
  }
  if (typeof v === 'string' && v.length > 600) return v.slice(0, 600) + '...';
  return v;
}
const safe = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '');
const READABLE = new Set(['backup', 'locks', 'wachats', 'sessions', 'waledger', 'botstate.files', 'wamedia.files']);

function install(app, requireAdmin, store) {
  const need = (res) => { const db = mongoSync.database(); if (!db) { res.status(503).json({ error: 'MongoDB is not connected right now.', mongo: mongoSync.status() }); return null; } return db; };
  const botName = (id) => { try { const b = store.findBotById(id); return b ? b.name : null; } catch (e) { return null; } };

  app.get('/admin/data', requireAdmin, (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.type('html').send(PAGE); });

  app.get('/api/admin/data/overview', requireAdmin, async (req, res) => {
    const db = need(res); if (!db) return;
    try {
      const cols = [];
      for (const c of await db.listCollections().toArray()) {
        const n = await db.collection(c.name).estimatedDocumentCount();
        let size = null;
        try { size = (await db.command({ collStats: c.name })).size; } catch (e) { /* GridFS chunk stats optional */ }
        cols.push({ name: c.name, count: n, size });
      }
      const st = await db.command({ dbStats: 1 });
      const b = await db.collection('backup').findOne({ _id: 'db' });
      const d = (b && b.data) || {};
      res.json({
        mongo: mongoSync.status(), storageMB: Math.round(st.storageSize / 1048576), dataMB: Math.round(st.dataSize / 1048576), quotaMB: 512, collections: cols,
        backup: { savedAt: d.meta && d.meta.savedAt, users: (d.users || []).map((u) => ({ id: u.id, email: u.email, role: u.role, createdAt: u.createdAt })), bots: (d.bots || []).map((x) => ({ id: x.id, name: x.name, userId: x.userId, status: x.status })) },
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.get('/api/admin/data/docs/:col', requireAdmin, async (req, res) => {
    const db = need(res); if (!db) return;
    const col = String(req.params.col);
    if (!READABLE.has(col)) return res.status(400).json({ error: 'Collection not browsable.' });
    try {
      const limit = Math.min(100, Number(req.query.limit) || 25), skip = Math.max(0, Number(req.query.skip) || 0);
      const q = {};
      if (req.query.bot && ['waledger', 'wachats'].includes(col)) q[col === 'waledger' ? 'b' : '_id'] = safe(req.query.bot);
      const docs = await db.collection(col).find(q).skip(skip).limit(limit).toArray();
      res.json({ total: await db.collection(col).countDocuments(q), skip, limit, docs: docs.map((d) => redact(col === 'wachats' && d.gz ? { ...d, gz: `<${d.gz.length ? d.gz.length() : ''} compressed bytes>` } : d)) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.get('/api/admin/data/backup.json', requireAdmin, async (req, res) => {
    const db = need(res); if (!db) return;
    const b = await db.collection('backup').findOne({ _id: 'db' });
    res.setHeader('Content-Disposition', 'attachment; filename="ladybug-backup-redacted.json"');
    res.json(redact((b && b.data) || {}));
  });

  app.get('/api/admin/data/media', requireAdmin, async (req, res) => {
    const db = need(res); if (!db) return;
    try {
      const bot = safe(req.query.bot), limit = Math.min(200, Number(req.query.limit) || 60), skip = Math.max(0, Number(req.query.skip) || 0);
      const rx = new RegExp('^' + (bot ? bot.replace(/[-_]/g, '\\$&') + '/' : '[^/]+/') + '.+\\.dat$');
      const files = db.collection('wamedia.files');
      const total = await files.countDocuments({ filename: rx });
      const list = await files.find({ filename: rx }).sort({ uploadDate: -1 }).skip(skip).limit(limit).toArray();
      const bots = await files.aggregate([{ $match: { filename: /\.dat$/ } }, { $group: { _id: { $arrayElemAt: [{ $split: ['$filename', '/'] }, 0] }, n: { $sum: 1 }, bytes: { $sum: '$length' } } }]).toArray();
      const items = [];
      for (const f of list) {
        const [b, rest] = f.filename.split('/'); const id = rest.replace(/\.dat$/, '');
        let meta = null;
        try { const m = await db.collection('wamedia.files').findOne({ filename: `${b}/${id}.json` }); if (m) { const chunks = await db.collection('wamedia.chunks').find({ files_id: m._id }).sort({ n: 1 }).toArray(); meta = JSON.parse(Buffer.concat(chunks.map((c) => c.data.buffer ? Buffer.from(c.data.buffer) : c.data)).toString('utf8')); } } catch (e) { /* meta optional */ }
        items.push({ bot: b, botName: botName(b), id, size: f.length, at: f.uploadDate, type: meta && meta.type, mime: meta && meta.mime, name: meta && meta.name, jid: meta && meta.jid, url: `/api/admin/data/media/raw?bot=${b}&id=${encodeURIComponent(id)}` });
      }
      res.json({ total, skip, limit, bots: bots.map((x) => ({ id: x._id, name: botName(x._id), files: x.n, bytes: x.bytes })), items });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.get('/api/admin/data/media/raw', requireAdmin, async (req, res) => {
    try {
      const saved = await require('./persist').getMedia(safe(req.query.bot), safe(req.query.id));
      if (!saved) return res.status(404).json({ error: 'Not found' });
      const mime = String((saved.meta && saved.meta.mime) || 'application/octet-stream').replace(/[^\w.+\/-]/g, '');
      const inline = /^(image|video|audio)\//.test(mime) || mime === 'application/pdf';
      const name = String((saved.meta && saved.meta.name) || req.query.id).replace(/[^\w.\- ]/g, '_');
      res.setHeader('Content-Type', mime); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('Content-Disposition', `${inline && req.query.download !== '1' ? 'inline' : 'attachment'}; filename="${name}"`);
      res.send(saved.buf);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ladybug Cloud - Data (admin)</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0f0d1f;color:#e8e6ff;font:15px/1.45 system-ui,Roboto,sans-serif}
header{padding:16px 18px;border-bottom:1px solid #2a2750;display:flex;gap:12px;align-items:center;flex-wrap:wrap}h1{font-size:18px;margin:0;flex:1}
a,button{color:#fff}button,.btn{background:#6366f1;border:0;border-radius:10px;padding:8px 14px;cursor:pointer;text-decoration:none;font-size:14px}button.alt{background:#23204a}
main{padding:16px;max-width:1200px;margin:auto}.card{background:#17142f;border:1px solid #2a2750;border-radius:14px;padding:14px;margin-bottom:14px}
.bar{height:10px;background:#23204a;border-radius:6px;overflow:hidden}.bar i{display:block;height:100%;background:#6366f1}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:6px 8px;border-bottom:1px solid #23204a;text-align:left}
.tabs{display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap}.tabs button.on{background:#6366f1}.tabs button{background:#23204a}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}.tile{background:#100e24;border:1px solid #2a2750;border-radius:12px;overflow:hidden;font-size:12px}
.tile .th{height:120px;display:flex;align-items:center;justify-content:center;background:#0b0a1a;font-size:34px}.tile img,.tile video{width:100%;height:120px;object-fit:cover}.tile .m{padding:6px 8px;word-break:break-all}
pre{background:#0b0a1a;padding:10px;border-radius:10px;overflow:auto;max-height:420px;font-size:12px}select,input{background:#0b0a1a;color:#fff;border:1px solid #2a2750;border-radius:8px;padding:7px}.muted{color:#9a96c8}
</style></head><body>
<header><h1>Ladybug Cloud - MongoDB data <span class="muted">(admin only, read-only)</span></h1><a class="btn" href="/admin/media">Media review</a><a class="btn" href="/">Back to site</a><a class="btn" href="/api/admin/data/backup.json">Download backup JSON</a></header>
<main><div id="over" class="card">Loading...</div>
<div class="tabs"><button data-t="media" class="on">Media</button><button data-t="users">Users &amp; bots</button><button data-t="docs">Raw collections</button></div>
<div id="t-media"><div class="card"><select id="botSel"></select> <button class="alt" id="prev">Prev</button> <button class="alt" id="next">Next</button> <span id="pg" class="muted"></span></div><div id="grid" class="grid"></div></div>
<div id="t-users" hidden></div>
<div id="t-docs" hidden><div class="card"><select id="colSel"></select> <button class="alt" id="dprev">Prev</button> <button class="alt" id="dnext">Next</button> <span id="dpg" class="muted"></span><pre id="dout"></pre></div></div></main>
<script>
const $=(s)=>document.querySelector(s),esc=(s)=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const J=async(u)=>{const r=await fetch(u,{credentials:'same-origin'});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);return j};
const mb=(n)=>n==null?'-':(n/1048576).toFixed(1)+' MB';let skip=0,LIM=48,dskip=0;
async function over(){try{const o=await J('/api/admin/data/overview');const pct=Math.min(100,Math.round(o.storageMB/o.quotaMB*100));
$('#over').innerHTML='<b>'+esc(o.storageMB)+' MB of '+o.quotaMB+' MB used</b> ('+pct+'%) &middot; connected: '+o.mongo.connected+'<div class="bar"><i style="width:'+pct+'%"></i></div><table><tr><th>Collection</th><th>Docs</th><th>Size</th></tr>'+o.collections.map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+c.count+'</td><td>'+mb(c.size)+'</td></tr>').join('')+'</table>';
$('#t-users').innerHTML='<div class="card"><h3>Users</h3><table><tr><th>Email</th><th>Role</th><th>Created</th><th>ID</th></tr>'+o.backup.users.map(u=>'<tr><td>'+esc(u.email)+'</td><td>'+esc(u.role)+'</td><td>'+esc(u.createdAt)+'</td><td>'+esc(u.id)+'</td></tr>').join('')+'</table></div><div class="card"><h3>Bots</h3><table><tr><th>Name</th><th>Status</th><th>ID</th><th>Owner</th></tr>'+o.backup.bots.map(b=>'<tr><td>'+esc(b.name)+'</td><td>'+esc(b.status)+'</td><td>'+esc(b.id)+'</td><td>'+esc(b.userId)+'</td></tr>').join('')+'</table></div>';
$('#colSel').innerHTML=o.collections.filter(c=>/^(backup|locks|wachats|sessions|waledger|botstate.files|wamedia.files)$/.test(c.name)).map(c=>'<option>'+esc(c.name)+'</option>').join('');docs()}catch(e){$('#over').textContent='Error: '+e.message}}
async function media(){try{const b=$('#botSel').value;const m=await J('/api/admin/data/media?limit='+LIM+'&skip='+skip+(b?'&bot='+encodeURIComponent(b):''));
if(!$('#botSel').dataset.f){$('#botSel').innerHTML='<option value="">All bots</option>'+m.bots.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name||x.id)+' ('+x.files+' files, '+mb(x.bytes)+')</option>').join('');$('#botSel').dataset.f=1}
$('#pg').textContent=(skip+1)+'-'+Math.min(skip+LIM,m.total)+' of '+m.total;
$('#grid').innerHTML=m.items.map(i=>{const t=(i.mime||'').split('/')[0];const th=t==='image'?'<img loading="lazy" src="'+i.url+'">':t==='video'?'<video preload="metadata" controls src="'+i.url+'"></video>':t==='audio'?'<div class="th">&#127925;</div><audio controls preload="none" style="width:100%" src="'+i.url+'"></audio>':'<div class="th">&#128196;</div>';
return '<div class="tile">'+th+'<div class="m">'+esc(i.botName||i.bot)+' &middot; '+esc(i.type||i.mime||'file')+' &middot; '+mb(i.size)+'<br>'+esc(new Date(i.at).toLocaleString())+'<br><a href="'+i.url+'&download=1">Download</a> &middot; <a target="_blank" href="'+i.url+'">Open</a></div></div>'}).join('')||'<div class="muted">No media.</div>'}catch(e){$('#grid').textContent='Error: '+e.message}}
async function docs(){const c=$('#colSel').value;if(!c)return;try{const d=await J('/api/admin/data/docs/'+encodeURIComponent(c)+'?limit=10&skip='+dskip);$('#dpg').textContent=(dskip+1)+'-'+Math.min(dskip+10,d.total)+' of '+d.total;$('#dout').textContent=JSON.stringify(d.docs,null,2)}catch(e){$('#dout').textContent='Error: '+e.message}}
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('on',x===b));for(const t of ['media','users','docs'])$('#t-'+t).hidden=t!==b.dataset.t});
$('#botSel').onchange=()=>{skip=0;media()};$('#prev').onclick=()=>{skip=Math.max(0,skip-LIM);media()};$('#next').onclick=()=>{skip+=LIM;media()};
$('#colSel').onchange=()=>{dskip=0;docs()};$('#dprev').onclick=()=>{dskip=Math.max(0,dskip-10);docs()};$('#dnext').onclick=()=>{dskip+=10;docs()};
over();media();
</script></body></html>`;

module.exports = { install, redact };
