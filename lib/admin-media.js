/**
 * Admin media review (/admin/media): see every image and video the bots have saved (ImageKit, local disk or
 * the old MongoDB copy), with the owner, bot and sender, so abuse (porn, gore, illegal content) can be spotted
 * and removed. Admin only, behind requireAdmin. Deleting removes the file from every store.
 */
const ik = require('./imagekit');
const persist = require('./persist');
const audit = require('./audit');
const safe = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '');

function install(app, requireAdmin, store) {
  const metaCache = new Map(); // "bot/id" -> meta
  const botInfo = (id) => {
    try {
      const b = store.findBotById(id); if (!b) return { name: null, owner: null, ownerId: null, email: null };
      const u = store.findUserById(b.userId) || {};
      return { name: b.name, owner: u.username || null, ownerId: b.userId, email: u.email || null };
    } catch (e) { return { name: null, owner: null }; }
  };
  let idxCache = { at: 0, items: [] };
  async function index(force) {
    if (!force && Date.now() - idxCache.at < 45_000) return idxCache.items;
    const out = new Map();
    for (const b of (store.listBots ? store.listBots() : [])) {
      try { for (const m of await persist.listMedia(b.id, 5000)) out.set(b.id + '/' + m.id, { bot: b.id, ...m }); } catch (e) { /* skip bot */ }
    }
    // media of bots that no longer exist (orphans) is only reachable through ImageKit
    if (ik.enabled()) {
      try { for (const f of await ik.list('wamedia', { recursive: true })) { const [b, n] = f.path.split('/').slice(1); if (n && n.endsWith('.dat') && !out.has(b + '/' + n.slice(0, -4))) out.set(b + '/' + n.slice(0, -4), { bot: b, id: n.slice(0, -4), size: f.size, at: f.at, cloud: true }); } } catch (e) { /* ignore */ }
    }
    idxCache = { at: Date.now(), items: [...out.values()].sort((a, b) => b.at - a.at) };
    return idxCache.items;
  }
  async function metaOf(bot, id) {
    const k = bot + '/' + id;
    if (metaCache.has(k)) return metaCache.get(k);
    let meta = {};
    try { const s = await persist.getMedia(bot, id); if (s) meta = s.meta || {}; } catch (e) { /* none */ }
    metaCache.set(k, meta); return meta;
  }
  const kind = (m) => { const mime = String(m.mime || '').toLowerCase(), t = String(m.type || '').toLowerCase(); return /^video\//.test(mime) || t === 'video' ? 'video' : /^image\//.test(mime) || t === 'image' || t === 'sticker' ? 'image' : /^audio\//.test(mime) || t === 'audio' || t === 'voice' ? 'audio' : 'file'; };

  app.get('/admin/media', requireAdmin, (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.type('html').send(PAGE); });

  app.get('/api/admin/media', requireAdmin, async (req, res) => {
    try {
      const all = await index(req.query.refresh === '1');
      const bot = safe(req.query.bot), want = String(req.query.type || 'visual');
      const limit = Math.min(100, Number(req.query.limit) || 48), skip = Math.max(0, Number(req.query.skip) || 0);
      const counts = new Map(); for (const i of all) counts.set(i.bot, (counts.get(i.bot) || 0) + 1);
      let pool = bot ? all.filter((i) => i.bot === bot) : all;
      // type needs the sidecar; resolve it in small parallel batches while filling the page
      const items = []; let scanned = 0, total = null;
      if (want === 'all') { total = pool.length; pool = pool.slice(skip, skip + limit); }
      const startAt = want === 'all' ? 0 : skip; // for filtered views we scan from the start of the pool
      let matched = 0;
      for (let i = want === 'all' ? 0 : 0; i < pool.length && items.length < limit; i += 8) {
        const batch = pool.slice(i, i + 8);
        const metas = await Promise.all(batch.map((x) => metaOf(x.bot, x.id)));
        batch.forEach((x, j) => {
          const m = metas[j], k = kind(m);
          if (want !== 'all' && !(want === 'visual' ? (k === 'image' || k === 'video') : k === want)) return;
          if (want !== 'all' && matched++ < startAt) return;
          if (items.length >= limit) return;
          const info = botInfo(x.bot);
          items.push({ bot: x.bot, botName: info.name, owner: info.owner, ownerId: info.ownerId, email: info.email, id: x.id, size: x.size, at: x.at, kind: k, mime: m.mime || null, name: m.name || null, jid: m.jid || m.from || null, text: m.text || m.caption || null, url: `/api/admin/media/raw?bot=${x.bot}&id=${encodeURIComponent(x.id)}` });
        });
      }
      res.json({ provider: ik.enabled() ? 'imagekit' : 'mongodb/local', total, skip, limit, hasMore: items.length >= limit, bots: [...counts].map(([id, n]) => ({ id, files: n, ...botInfo(id) })), items });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.get('/api/admin/media/raw', requireAdmin, async (req, res) => {
    try {
      const saved = await persist.getMedia(safe(req.query.bot), safe(req.query.id));
      if (!saved) return res.status(404).json({ error: 'Not found' });
      const mime = String((saved.meta && saved.meta.mime) || 'application/octet-stream').replace(/[^\w.+\/-]/g, '');
      const inline = /^(image|video|audio)\//.test(mime);
      res.setHeader('Content-Type', mime); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('Content-Disposition', `${inline && req.query.download !== '1' ? 'inline' : 'attachment'}; filename="${String((saved.meta && saved.meta.name) || req.query.id).replace(/[^\w.\- ]/g, '_')}"`);
      res.send(saved.buf);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.delete('/api/admin/media', requireAdmin, async (req, res) => {
    try {
      const refs = (Array.isArray(req.body && req.body.items) ? req.body.items : [{ bot: req.query.bot, id: req.query.id }]).slice(0, 200);
      let n = 0;
      for (const r of refs) {
        const bot = safe(r.bot), id = safe(r.id); if (!bot || !id) continue;
        await persist.deleteMedia(bot, id); metaCache.delete(bot + '/' + id); n++;
      }
      idxCache.at = 0;
      try { audit.fromReq(req, 'storage.delete', { targetType: 'media', targetId: refs.map((r) => safe(r.id)).join(',').slice(0, 200), targetLabel: 'Saved media', detail: `Admin removed ${n} saved media file(s) during review` }); } catch (e) { /* audit optional */ }
      res.json({ ok: true, deleted: n });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Media review (admin)</title>
<style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0f0d1f;color:#e8e6ff;font:15px/1.45 system-ui,Roboto,sans-serif}
header{padding:14px 18px;border-bottom:1px solid #2a2750;display:flex;gap:10px;align-items:center;flex-wrap:wrap;position:sticky;top:0;background:#0f0d1f;z-index:5}h1{font-size:18px;margin:0;flex:1}
button,.btn{background:#6366f1;color:#fff;border:0;border-radius:10px;padding:8px 14px;cursor:pointer;text-decoration:none;font-size:14px}button.alt{background:#23204a}button.del{background:#dc2626}
select{background:#0b0a1a;color:#fff;border:1px solid #2a2750;border-radius:8px;padding:8px}main{padding:16px;max-width:1400px;margin:auto}.muted{color:#9a96c8;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;margin-top:12px}.tile{background:#17142f;border:2px solid #2a2750;border-radius:12px;overflow:hidden;font-size:12px}.tile.sel{border-color:#dc2626}
.tile .th{height:170px;background:#0b0a1a;display:flex;align-items:center;justify-content:center;cursor:zoom-in}.tile img,.tile video{width:100%;height:170px;object-fit:cover}.tile .m{padding:7px 9px;word-break:break-all}.tile label{display:flex;gap:6px;align-items:center;padding:6px 9px;border-top:1px solid #2a2750;cursor:pointer}
.blur img,.blur video{filter:blur(18px)}#lb{position:fixed;inset:0;background:#000d;display:none;align-items:center;justify-content:center;z-index:20;flex-direction:column;gap:10px}#lb img,#lb video{max-width:94vw;max-height:80vh}</style></head><body>
<header><h1>Media review <span class="muted" id="src"></span></h1>
<select id="bot"></select><select id="type"><option value="visual">Images + videos</option><option value="image">Images</option><option value="video">Videos</option><option value="audio">Audio</option><option value="all">Everything</option></select>
<label class="muted"><input type="checkbox" id="blur" checked> Blur thumbnails</label>
<button class="alt" id="prev">Prev</button><button class="alt" id="next">Next</button><button class="del" id="delsel">Delete selected (0)</button><a class="btn alt" href="/">Back</a></header>
<main><div class="muted" id="info">Loading...</div><div class="grid" id="grid"></div></main><div id="lb"><div id="lbc"></div><button class="alt" onclick="lb.style.display='none';lbc.innerHTML=''">Close</button></div>
<script>
const $=s=>document.querySelector(s),esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let skip=0,LIM=48,SEL=new Map(),cur=[];
const J=async(u,o)=>{const r=await fetch(u,Object.assign({credentials:'same-origin'},o));const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);return j};
const mb=n=>(n/1048576).toFixed(2)+' MB';
function upd(){$('#delsel').textContent='Delete selected ('+SEL.size+')'}
async function load(refresh){$('#info').textContent='Loading...';try{
const b=$('#bot').value,t=$('#type').value;const m=await J('/api/admin/media?limit='+LIM+'&skip='+skip+'&type='+t+(b?'&bot='+encodeURIComponent(b):'')+(refresh?'&refresh=1':''));
$('#src').textContent='(' + m.provider + ')';
if(!$('#bot').dataset.f){$('#bot').innerHTML='<option value="">All bots</option>'+m.bots.sort((a,b)=>b.files-a.files).map(x=>'<option value="'+esc(x.id)+'">'+esc((x.name||x.id)+(x.owner?' - '+x.owner:'')+' ('+x.files+')')+'</option>').join('');$('#bot').dataset.f=1}
cur=m.items;SEL.clear();upd();
$('#info').textContent=m.items.length+' item(s) shown, from #'+(skip+1)+(m.hasMore?' (more on next page)':'');
$('#grid').innerHTML=m.items.map((i,n)=>{const th=i.kind==='image'?'<img loading="lazy" src="'+i.url+'">':i.kind==='video'?'<video preload="metadata" muted src="'+i.url+'#t=0.5"></video>':'<span style="font-size:34px">'+(i.kind==='audio'?'&#127925;':'&#128196;')+'</span>';
return '<div class="tile'+($('#blur').checked?' blur':'')+'" data-n="'+n+'"><div class="th" data-n="'+n+'">'+th+'</div><div class="m"><b>'+esc(i.botName||i.bot)+'</b>'+(i.owner?' &middot; owner: '+esc(i.owner):'')+(i.email?' ('+esc(i.email)+')':'')+'<br>'+esc(i.kind)+' &middot; '+mb(i.size)+(i.jid?' &middot; from '+esc(String(i.jid).split('@')[0]):'')+'<br>'+esc(new Date(i.at).toLocaleString())+(i.text?'<br><i>'+esc(String(i.text).slice(0,80))+'</i>':'')+'</div><label><input type="checkbox" data-n="'+n+'"> Select for deletion</label></div>'}).join('')||'<p class="muted">Nothing here.</p>';
}catch(e){$('#info').textContent='Error: '+e.message}}
$('#grid').onclick=e=>{const cb=e.target.closest('input[type=checkbox]');if(cb){const i=cur[cb.dataset.n];cb.checked?SEL.set(i.bot+'/'+i.id,i):SEL.delete(i.bot+'/'+i.id);cb.closest('.tile').classList.toggle('sel',cb.checked);upd();return}
const th=e.target.closest('.th');if(th){const i=cur[th.dataset.n];$('#lbc').innerHTML=i.kind==='video'?'<video controls autoplay src="'+i.url+'"></video>':i.kind==='image'?'<img src="'+i.url+'">':'<a class="btn" href="'+i.url+'&download=1">Download</a>';$('#lb').style.display='flex'}};
$('#blur').onchange=()=>document.querySelectorAll('.tile').forEach(t=>t.classList.toggle('blur',$('#blur').checked));
$('#bot').onchange=$('#type').onchange=()=>{skip=0;load()};$('#prev').onclick=()=>{skip=Math.max(0,skip-LIM);load()};$('#next').onclick=()=>{skip+=LIM;load()};
$('#delsel').onclick=async()=>{if(!SEL.size||!confirm('Permanently delete '+SEL.size+' file(s) from all storage?'))return;
await J('/api/admin/media',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:[...SEL.values()].map(i=>({bot:i.bot,id:i.id}))})});load(true)};
load();
</script></body></html>`;

module.exports = { install };
