/* NK-Brands Drive AI — by NtandoKelly-Mods
   Front end for /api/drive-ai/*. Four tabs over one page: Ask, Search,
   Organise, Insights. Every tab degrades gracefully when no AI provider is
   connected — the server tells us which mode we are in and the banner says so.

   Loaded as a classic script; it uses the helpers app.js already exposes
   ($, $$, api, toast, esc, fmtBytes, state). */
(function () {
  'use strict';

  const S = {
    tab: 'ask',
    status: null,
    messages: [],
    busy: false,
    searchResults: null,
    plan: null,
    insights: null,
    folder: '',
  };

  const SUGGESTIONS = [
    'What is in my drive?',
    'Summarise my most recent document',
    'Which files mention an invoice or payment?',
    'Find anything about a contract or agreement',
  ];

  function el(id) { return document.getElementById(id); }

  function md(text) {
    // Tiny, safe renderer: escape first, then bold / italics / bullets / breaks.
    const safe = esc(String(text || ''));
    return safe
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|\s)_([^_]+)_(?=\s|$)/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .split(/\n{2,}/)
      .map((block) => {
        const lines = block.split('\n');
        if (lines.every((l) => /^\s*[•\-*]\s+/.test(l))) {
          return '<ul>' + lines.map((l) => '<li>' + l.replace(/^\s*[•\-*]\s+/, '') + '</li>').join('') + '</ul>';
        }
        return '<p>' + block.replace(/\n/g, '<br>') + '</p>';
      })
      .join('');
  }

  function fileIcon(name) {
    const ext = (String(name).split('.').pop() || '').toLowerCase();
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'].includes(ext)) return '🖼️';
    if (['mp4', 'mkv', 'mov', 'webm', 'avi'].includes(ext)) return '🎬';
    if (['mp3', 'wav', 'ogg', 'm4a', 'opus', 'flac'].includes(ext)) return '🎵';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '📦';
    if (['pdf'].includes(ext)) return '📕';
    if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return '📄';
    if (['xls', 'xlsx', 'csv'].includes(ext)) return '📊';
    if (['txt', 'md', 'json', 'log', 'yml', 'yaml'].includes(ext)) return '📝';
    return '📁';
  }

  function parseHash() {
    const h = location.hash || '';
    const q = h.split('?')[1] || '';
    const p = new URLSearchParams(q);
    return { tab: p.get('tab'), file: p.get('file'), folder: p.get('p') || '' };
  }

  async function loadStatus(force) {
    try {
      S.status = await api('/api/drive-ai/status' + (force ? '?force=1' : ''));
    } catch (e) {
      S.status = null;
    }
  }

  /* --------------------------------------------------------------- shell */

  function shell(body) {
    const st = S.status;
    const ai = st && st.aiConfigured;
    const idx = st && st.indexed;
    const mode = ai
      ? '<span class="dai-mode on"><i></i>AI connected</span>'
      : '<span class="dai-mode"><i></i>Local mode</span>';

    return `
    <div class="app"><div class="wrap">
      <div class="app-head dai-head">
        <div>
          <div class="dai-kicker">${esc(st ? st.brand.house : 'NK-Brands')} &middot; by ${esc(st ? st.brand.vendor : 'NtandoKelly-Mods')}</div>
          <h1>Drive AI</h1>
          <p>Ask your files anything, search inside them, summarise a document and tidy up — without leaving your own server.</p>
        </div>
        <div class="app-head-actions">
          ${mode}
          <button class="btn btn-ghost" id="daiReindex" title="Rebuild the search index">Refresh index</button>
          <a class="btn" href="#/storage">Open drive</a>
        </div>
      </div>

      <div class="dai-stats">
        <div class="dai-stat"><b>${idx ? idx.files : '—'}</b><span>files indexed</span></div>
        <div class="dai-stat"><b>${idx ? idx.readable : '—'}</b><span>readable documents</span></div>
        <div class="dai-stat"><b>${idx ? idx.chunks : '—'}</b><span>passages searched</span></div>
        <div class="dai-stat"><b>${st ? (st.usage.asks + st.usage.summaries) : 0}</b><span>AI answers this account</span></div>
      </div>

      ${ai ? '' : `<div class="alert dai-note" style="display:block">
        <b>Running in local mode.</b> Everything here works without a key — search, extracts, tidy-up and duplicate detection.
        Connect an AI provider in the WhatsApp console (AI button) and this page will write answers and summaries for you.
      </div>`}

      <div class="dai-tabs" role="tablist">
        ${tabBtn('ask', '💬 Ask')}
        ${tabBtn('search', '🔎 Search')}
        ${tabBtn('organise', '🗂️ Organise')}
        ${tabBtn('insights', '✨ Insights')}
      </div>

      <div class="dai-body" id="daiBody">${body}</div>
      <div class="dai-foot">${esc(st ? st.brand.product : 'NK-Brands Drive AI')} v${esc(st ? st.brand.version : '1.0.0')} &middot; files stay on this server &middot; only selected excerpts reach your AI provider</div>
    </div></div>`;
  }

  function tabBtn(id, label) {
    return `<button class="dai-tab ${S.tab === id ? 'on' : ''}" data-tab="${id}" role="tab" aria-selected="${S.tab === id}">${label}</button>`;
  }

  /* ----------------------------------------------------------------- ask */

  function askBody() {
    const msgs = S.messages.length
      ? S.messages.map((m) => {
        if (m.role === 'user') return `<div class="dai-msg me"><div class="dai-bubble">${md(m.text)}</div></div>`;
        if (m.role === 'summary') {
          return `<div class="dai-msg ai"><div class="dai-av">📄</div><div class="dai-bubble">
            <div class="dai-file-head">${fileIcon(m.name)} <b>${esc(m.name)}</b>
              <span class="chip">${m.mode === 'ai' ? 'AI summary' : m.mode === 'local' ? 'local extract' : 'no text'}</span></div>
            <div class="dai-md">${md(m.text)}</div>
            <div class="dai-src">${m.words ? m.words.toLocaleString() + ' words' : ''}</div>
          </div></div>`;
        }
        const srcs = (m.sources || []).length
          ? `<div class="dai-src">Sources: ${m.sources.slice(0, 6).map((s) => `<a href="#/drive-ai?tab=search&q=${encodeURIComponent(s.name)}" class="dai-chip">${fileIcon(s.name)} ${esc(s.name)}</a>`).join(' ')}</div>`
          : '';
        return `<div class="dai-msg ai"><div class="dai-av">🐞</div><div class="dai-bubble">
          <div class="dai-md">${md(m.text)}</div>${srcs}
          <div class="dai-meta">${m.mode === 'ai' ? 'answered by your AI provider' : 'local extract'}</div>
        </div></div>`;
      }).join('')
      : `<div class="dai-welcome">
          <div class="dai-orb">🐞</div>
          <h2>Ask your drive anything</h2>
          <p>I read the text inside your documents — PDFs, Word, Excel, text, CSV, JSON, HTML and RTF — then answer from what I find.</p>
          <div class="dai-sugs">${SUGGESTIONS.map((s) => `<button class="dai-sug" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        </div>`;

    return `<div class="card dai-chat">
      <div class="dai-log" id="daiLog">${msgs}</div>
      <form class="dai-compose" id="daiForm">
        <textarea id="daiQ" rows="1" maxlength="600" placeholder="e.g. What did the supplier invoice say about payment terms?" aria-label="Ask your drive"></textarea>
        <button class="btn btn-primary" id="daiSend" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Thinking…' : 'Ask'}</button>
      </form>
      <div class="dai-hint">Enter to send &middot; Shift+Enter for a new line &middot; answers cite the files they used</div>
    </div>`;
  }

  async function sendQuestion(text) {
    const q = String(text || '').trim();
    if (!q || S.busy) return;
    S.messages.push({ role: 'user', text: q });
    S.busy = true;
    paint();
    try {
      const r = await api('/api/drive-ai/ask', { method: 'POST', body: { question: q } });
      S.messages.push({ role: 'ai', text: r.answer, sources: r.sources, mode: r.mode });
      if (r.aiConfigured === false && S.status) S.status.aiConfigured = false;
    } catch (e) {
      S.messages.push({ role: 'ai', text: '**Something went wrong.** ' + e.message, mode: 'local' });
    }
    S.busy = false;
    paint();
    const log = el('daiLog');
    if (log) log.scrollTop = log.scrollHeight;
  }

  async function summarizeFile(rel) {
    if (!rel || S.busy) return;
    S.busy = true;
    S.messages.push({ role: 'user', text: 'Summarise **' + rel.split('/').pop() + '**' });
    paint();
    try {
      const r = await api('/api/drive-ai/summarize', { method: 'POST', body: { path: rel } });
      S.messages.push({ role: 'summary', name: r.name, text: r.summary, mode: r.mode, words: r.words });
    } catch (e) {
      S.messages.push({ role: 'ai', text: '**Could not summarise that file.** ' + e.message, mode: 'local' });
    }
    S.busy = false;
    paint();
    const log = el('daiLog');
    if (log) log.scrollTop = log.scrollHeight;
  }

  /* -------------------------------------------------------------- search */

  function searchBody() {
    const r = S.searchResults;
    let results = '';
    if (!r) {
      results = `<div class="dai-empty"><b>Search inside your files</b><span>Type a word, a name or a phrase. I look at file names and the text inside each document.</span></div>`;
    } else if (!r.results.length) {
      results = `<div class="dai-empty"><b>No matches for “${esc(r.query)}”</b><span>Try a shorter word, or check that the document is readable (scanned PDFs and images have no text).</span></div>`;
    } else {
      results = r.results.map((x) => `<div class="dai-result">
        <div class="dai-result-ic">${fileIcon(x.name)}</div>
        <div class="dai-result-main">
          <div class="dai-result-name">${esc(x.name)} <span class="chip">${esc(x.matchedIn)}</span></div>
          ${x.snippet ? `<div class="dai-result-snip">${esc(x.snippet)}</div>` : `<div class="dai-result-snip muted">Match on file name.</div>`}
          <div class="dai-result-meta">${esc(x.path)} &middot; ${x.size != null ? fmtBytes(x.size) : 'folder'} &middot; score ${x.score.toFixed ? x.score.toFixed(1) : x.score}</div>
        </div>
        <div class="dai-result-act">
          ${x.readable ? `<button class="btn btn-sm" data-sum="${esc(x.path)}">Summarise</button>` : ''}
          <button class="btn btn-sm btn-ghost" data-ask="${esc(x.name)}">Ask about it</button>
        </div>
      </div>`).join('');
    }

    return `<div class="card dai-search">
      <form class="dai-searchbar" id="daiSearchForm">
        <input id="daiSearchQ" type="search" placeholder="Search names and contents…" value="${r ? esc(r.query) : ''}" aria-label="Search your drive" />
        <button class="btn btn-primary" type="submit">Search</button>
      </form>
      ${r ? `<div class="dai-search-meta">${r.results.length} result${r.results.length === 1 ? '' : 's'} &middot; scanned ${r.scanned.files} files / ${r.scanned.chunks} passages${r.scanned.truncated ? ' (first 600 files)' : ''}</div>` : ''}
      <div class="dai-results">${results}</div>
    </div>`;
  }

  async function runSearch(q) {
    if (!q.trim()) return;
    S.tab = 'search';
    paint();
    const box = el('daiBody');
    if (box) box.innerHTML = '<div class="card"><div class="spin"></div></div>';
    try {
      S.searchResults = await api('/api/drive-ai/search?q=' + encodeURIComponent(q));
    } catch (e) {
      toast(e.message, 'err');
      S.searchResults = { query: q, results: [], scanned: { files: 0, chunks: 0 } };
    }
    paint();
  }

  /* ------------------------------------------------------------ organise */

  function organiseBody() {
    const p = S.plan;
    if (!p) return '<div class="card"><div class="spin"></div></div>';
    if (!p.moves.length) {
      return `<div class="card dai-empty"><b>Nothing to tidy</b><span>Every file is already in a sensible folder. ${p.totalFiles} file${p.totalFiles === 1 ? '' : 's'} checked.</span></div>`;
    }
    const rows = p.moves.map((m, i) => `<label class="dai-move">
      <input type="checkbox" data-move="${i}" checked />
      <span class="dai-move-ic">${fileIcon(m.from)}</span>
      <span class="dai-move-main"><b>${esc(m.from.split('/').pop())}</b><small>${esc(m.from)} → ${esc(m.to)}</small></span>
      <span class="chip">${esc(m.reason)}</span>
      <span class="dai-move-size">${m.size != null ? fmtBytes(m.size) : ''}</span>
    </label>`).join('');

    return `<div class="card dai-org">
      <div class="dai-org-head">
        <div><h2>Tidy ${p.moves.length} file${p.moves.length === 1 ? '' : 's'}</h2>
        <p class="muted">Grouped by type into ${p.folders.length} folder${p.folders.length === 1 ? '' : 's'}. Nothing is moved until you press Apply, and nothing is ever overwritten.</p></div>
        <button class="btn btn-primary" id="daiApply">Apply selected</button>
      </div>
      <div class="dai-moves">${rows}</div>
    </div>`;
  }

  async function loadPlan() {
    S.tab = 'organise';
    S.plan = null;
    paint();
    try {
      S.plan = await api('/api/drive-ai/organize' + (S.folder ? '?path=' + encodeURIComponent(S.folder) : ''));
    } catch (e) { toast(e.message, 'err'); S.plan = { moves: [], folders: [], totalFiles: 0 }; }
    paint();
  }

  async function applyPlan() {
    const boxes = Array.from(document.querySelectorAll('[data-move]'));
    const moves = boxes.filter((b) => b.checked).map((b) => S.plan.moves[Number(b.dataset.move)]);
    if (!moves.length) return toast('Select at least one file', 'err');
    const btn = el('daiApply');
    if (btn) { btn.disabled = true; btn.textContent = 'Moving…'; }
    try {
      const r = await api('/api/drive-ai/organize', { method: 'POST', body: { moves } });
      toast(`Moved ${r.moved} file${r.moved === 1 ? '' : 's'}${r.skipped.length ? `, skipped ${r.skipped.length}` : ''}`);
      if (r.skipped.length) console.warn('[drive-ai] skipped moves', r.skipped);
      await loadPlan();
    } catch (e) {
      toast(e.message, 'err');
      if (btn) { btn.disabled = false; btn.textContent = 'Apply selected'; }
    }
  }

  /* ------------------------------------------------------------ insights */

  function insightsBody() {
    const d = S.insights;
    if (!d) return '<div class="card"><div class="spin"></div></div>';
    const dup = d.duplicates.length
      ? d.duplicates.map((g) => `<div class="dai-dup">
          <div><b>${g.files.length} copies</b> &middot; ${fmtBytes(g.size)} each &middot; frees ${fmtBytes(g.wasted)}</div>
          ${g.files.map((f) => `<div class="dai-dup-file">${fileIcon(f)} ${esc(f)}</div>`).join('')}
        </div>`).join('')
      : '<div class="dai-empty sm"><b>No duplicates</b><span>Every file has a unique fingerprint.</span></div>';

    const big = d.largest.length
      ? d.largest.map((f) => `<div class="dai-line"><span>${fileIcon(f.path)} ${esc(f.path)}</span><b>${fmtBytes(f.size)}</b></div>`).join('')
      : '<div class="muted">No files yet.</div>';

    const stale = d.stale.length
      ? d.stale.map((f) => `<div class="dai-line"><span>${fileIcon(f.path)} ${esc(f.path)}</span><small>${new Date(f.modified).toLocaleDateString()}</small></div>`).join('')
      : '<div class="muted">Nothing has gone stale.</div>';

    return `<div class="dai-grid">
      <div class="card dai-insight">
        <h3>What to do next</h3>
        <ul class="dai-suggest">${d.suggestions.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
        <div class="dai-kpis">
          <div><b>${d.files}</b><span>files</span></div>
          <div><b>${fmtBytes(d.wastedBytes)}</b><span>recoverable</span></div>
          <div><b>${d.emptyFolders.length}</b><span>empty folders</span></div>
        </div>
      </div>
      <div class="card dai-insight">
        <h3>Duplicate sets</h3>
        <div class="dai-dup-list">${dup}</div>
      </div>
      <div class="card dai-insight">
        <h3>Largest files</h3>
        <div class="dai-lines">${big}</div>
      </div>
      <div class="card dai-insight">
        <h3>Not touched in 6 months</h3>
        <div class="dai-lines">${stale}</div>
      </div>
    </div>`;
  }

  async function loadInsights() {
    S.tab = 'insights';
    S.insights = null;
    paint();
    try { S.insights = await api('/api/drive-ai/insights'); }
    catch (e) { toast(e.message, 'err'); S.insights = { duplicates: [], largest: [], stale: [], emptyFolders: [], suggestions: ['Could not read your drive.'], files: 0, wastedBytes: 0 }; }
    paint();
  }

  /* ---------------------------------------------------------------- paint */

  function bodyFor(tab) {
    if (tab === 'ask') return askBody();
    if (tab === 'search') return searchBody();
    if (tab === 'organise') return organiseBody();
    return insightsBody();
  }

  function paint() {
    const view = el('view');
    if (!view) return;
    view.innerHTML = shell(bodyFor(S.tab));
    bind();
  }

  function bind() {
    document.querySelectorAll('.dai-tab').forEach((b) => {
      b.onclick = () => {
        const t = b.dataset.tab;
        if (t === 'organise' && !S.plan) return loadPlan();
        if (t === 'insights' && !S.insights) return loadInsights();
        S.tab = t;
        paint();
      };
    });

    const re = el('daiReindex');
    if (re) re.onclick = async () => {
      re.disabled = true; re.textContent = 'Indexing…';
      try {
        const r = await api('/api/drive-ai/reindex', { method: 'POST' });
        toast(`Indexed ${r.files} files, ${r.chunks} passages`);
        await loadStatus(true);
      } catch (e) { toast(e.message, 'err'); }
      paint();
    };

    // Ask
    const form = el('daiForm');
    if (form) {
      form.onsubmit = (e) => { e.preventDefault(); const q = el('daiQ'); sendQuestion(q ? q.value : ''); };
      const ta = el('daiQ');
      if (ta) {
        ta.onkeydown = (e) => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendQuestion(ta.value); }
        };
        ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; };
        ta.focus();
      }
      const log = el('daiLog');
      if (log) log.scrollTop = log.scrollHeight;
    }
    document.querySelectorAll('[data-sug]').forEach((b) => { b.onclick = () => sendQuestion(b.dataset.sug); });

    // Search
    const sf = el('daiSearchForm');
    if (sf) sf.onsubmit = (e) => { e.preventDefault(); runSearch(el('daiSearchQ').value); };
    document.querySelectorAll('[data-sum]').forEach((b) => {
      b.onclick = () => { S.tab = 'ask'; paint(); summarizeFile(b.dataset.sum); };
    });
    document.querySelectorAll('[data-ask]').forEach((b) => {
      b.onclick = () => { S.tab = 'ask'; paint(); sendQuestion('What does ' + b.dataset.ask + ' contain?'); };
    });

    // Organise
    const ap = el('daiApply');
    if (ap) ap.onclick = applyPlan;
  }

  /* --------------------------------------------------------------- render */

  async function render() {
    if (!state.user) { location.hash = '#/login'; return; }
    const view = el('view');
    view.innerHTML = '<div class="app"><div class="wrap"><div class="spin"></div></div></div>';
    const h = parseHash();
    S.folder = h.folder || '';
    if (h.tab) S.tab = h.tab;
    await loadStatus(false);
    paint();
    if (h.file) summarizeFile(h.file);
    if (h.tab === 'organise' && !S.plan) loadPlan();
    if (h.tab === 'insights' && !S.insights) loadInsights();
  }

  window.LBDRIVEAI = { render, state: S, sendQuestion, summarizeFile, runSearch };
})();
