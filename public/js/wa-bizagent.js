/* Ladybug Cloud - Business AI Agent ($7 / 30 days, one bot).
 *
 * The owner fills in the basics once - what the business is called, what it does, its hours,
 * where it is, how to reach it, a few prices and FAQs - and gives the agent a name. Saving that
 * form switches the agent on ("auto kick"): from then on it answers customers on this bot by
 * itself, from those facts, with no AI key required.
 *
 * This panel is the whole product: the pitch when the pass is missing, the setup form, a live
 * "test it" box that answers exactly as a customer would be answered, and a transcript of what
 * it really said.
 * Loaded before app.js; app.js calls WABIZAGENT.init(ctx).
 */
(function () {
  'use strict';

  let C = null;
  let state = null; // the GET /bizagent payload

  // The console context's `base` is `/api/bots/<id>/web` (the WhatsApp Web routes). The Business
  // AI Agent lives on the bot itself, so build its root from the bot id - same as wa-agent.js.
  const root = () => '/api/bots/' + encodeURIComponent(C.bot.id);

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M12 2a2 2 0 0 1 2 2v1h3a3 3 0 0 1 3 3v3h1a2 2 0 1 1 0 4h-1v3a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-3H3a2 2 0 1 1 0-4h1V8a3 3 0 0 1 3-3h3V4a2 2 0 0 1 2-2Zm-3 9a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"/></svg>';

  const ago = (ts) => {
    const m = Math.max(0, Math.round((Date.now() - Number(ts || 0)) / 60000));
    if (!ts) return 'never';
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    return Math.round(h / 24) + ' days ago';
  };

  async function load() {
    state = await C.api(root() + '/bizagent');
    return state;
  }

  /* ---------------------------------------------------------------- the pitch */

  function pitch(box, d) {
    const p = state.pass || {};
    box.innerHTML = `
      <div class="wa-gal-head"><h3>Business AI Agent</h3><button class="wa-icon-btn" data-x title="Close">&#10005;</button></div>
      <div class="wa-biz-pitch">
        <div class="wa-biz-pitch-top"><span class="wa-biz-ava">${ICON}</span>
          <div><b>An assistant that answers your customers</b>
          <p>Fill in your business details once, give the agent a name, and it starts replying on this bot by itself &mdash; prices, hours, where you are, how to reach you, and any questions you write down.</p></div>
        </div>
        <ul class="wa-biz-list">
          <li>Answers <b>without any AI key</b> &mdash; it uses the facts you type.</li>
          <li>Knows when you are <b>open or closed</b> and says when you open again.</li>
          <li>Hands over to a person the moment someone asks.</li>
          <li>You can read every answer it gave, and test it before it goes live.</li>
        </ul>
        <div class="wa-biz-price"><b>$${esc(p.priceUsd || 7)}</b><span>per ${esc(p.days || 30)} days, one bot</span></div>
        <a class="wa-btn wa-biz-buy" href="#/pay?buy=bizagent" data-buy>Get the pass</a>
      </div>`;
    box.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => d.remove(); });
    const buy = box.querySelector('[data-buy]');
    if (buy) buy.onclick = () => d.remove();
  }

  /* ---------------------------------------------------------------- the setup form */

  function serviceRow(s) {
    s = s || {};
    return `<div class="wa-biz-row" data-service>
      <input class="wa-biz-in" data-k="name" maxlength="80" placeholder="Service, e.g. Fridge repair" value="${esc(s.name || '')}" />
      <input class="wa-biz-in wa-biz-price-in" data-k="price" maxlength="40" placeholder="Price, e.g. $25" value="${esc(s.price || '')}" />
      <button class="wa-icon-btn" data-del title="Remove">&#10005;</button>
    </div>`;
  }

  function faqRow(f) {
    f = f || {};
    return `<div class="wa-biz-row wa-biz-faq" data-faq>
      <input class="wa-biz-in" data-k="q" maxlength="160" placeholder="Question, e.g. Do you offer a guarantee?" value="${esc(f.q || '')}" />
      <input class="wa-biz-in" data-k="a" maxlength="600" placeholder="Your answer" value="${esc(f.a || '')}" />
      <button class="wa-icon-btn" data-del title="Remove">&#10005;</button>
    </div>`;
  }

  function form(box, d) {
    const cfg = (state.agent && state.agent.cfg) || {};
    const days = state.days || ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const on = Array.isArray(cfg.days) && cfg.days.length ? cfg.days : [1, 2, 3, 4, 5];
    const svc = (cfg.services && cfg.services.length ? cfg.services : [{}]);
    const faq = (cfg.faqs && cfg.faqs.length ? cfg.faqs : [{}]);
    const tone = cfg.tone || 'friendly';
    const editing = !!state.agent;

    box.innerHTML = `
      <div class="wa-gal-head"><h3>${editing ? 'Edit your agent' : 'Set up your agent'}</h3><button class="wa-icon-btn" data-x title="Close">&#10005;</button></div>
      <div class="wa-biz-form">
        <p class="wa-note">Fill in what you can. Saving switches the agent on &mdash; it starts answering from that moment.</p>

        <div class="wa-biz-two">
          <label class="wa-biz-field"><span>Agent's name</span>
            <input class="wa-biz-in" id="bzName" maxlength="40" placeholder="e.g. Lara" value="${esc(cfg.agentName || '')}" /></label>
          <label class="wa-biz-field"><span>Business name</span>
            <input class="wa-biz-in" id="bzBiz" maxlength="80" placeholder="e.g. Acme Repairs" value="${esc(cfg.businessName || '')}" /></label>
        </div>

        <label class="wa-biz-field"><span>What you do (one or two sentences)</span>
          <textarea class="wa-biz-in" id="bzWhat" rows="2" maxlength="800" placeholder="We repair household appliances across Harare, usually the same day.">${esc(cfg.whatWeDo || '')}</textarea></label>

        <div class="wa-biz-two">
          <label class="wa-biz-field"><span>Opens</span>
            <input class="wa-biz-in" id="bzOpen" maxlength="8" placeholder="08:00" value="${esc(cfg.open || '08:00')}" /></label>
          <label class="wa-biz-field"><span>Closes</span>
            <input class="wa-biz-in" id="bzClose" maxlength="8" placeholder="17:00" value="${esc(cfg.close || '17:00')}" /></label>
        </div>

        <div class="wa-biz-field"><span>Open on</span>
          <div class="wa-biz-days">${days.map((n, i) => `
            <label class="wa-biz-day"><input type="checkbox" data-day="${i}" ${on.includes(i) ? 'checked' : ''} /><i>${esc(n.slice(0, 3))}</i></label>`).join('')}
          </div>
        </div>

        <div class="wa-biz-two">
          <label class="wa-biz-field"><span>Where you are</span>
            <input class="wa-biz-in" id="bzLoc" maxlength="200" placeholder="12 Samora Machel Ave, Harare" value="${esc(cfg.location || '')}" /></label>
          <label class="wa-biz-field"><span>Phone</span>
            <input class="wa-biz-in" id="bzPhone" maxlength="40" placeholder="+263 77 000 0000" value="${esc(cfg.phone || '')}" /></label>
        </div>

        <div class="wa-biz-two">
          <label class="wa-biz-field"><span>Email (optional)</span>
            <input class="wa-biz-in" id="bzEmail" maxlength="120" placeholder="help@acme.co.zw" value="${esc(cfg.email || '')}" /></label>
          <label class="wa-biz-field"><span>Hand over to (optional)</span>
            <input class="wa-biz-in" id="bzEsc" maxlength="40" placeholder="A number for a real person" value="${esc(cfg.escalateTo || '')}" /></label>
        </div>

        <div class="wa-biz-field"><span>Services and prices</span>
          <div id="bzSvc">${svc.map(serviceRow).join('')}</div>
          <button class="wa-biz-add" id="bzAddSvc" type="button">+ Add a service</button>
        </div>

        <div class="wa-biz-field"><span>Questions you already know the answer to</span>
          <div id="bzFaq">${faq.map(faqRow).join('')}</div>
          <button class="wa-biz-add" id="bzAddFaq" type="button">+ Add a question</button>
        </div>

        <label class="wa-biz-field"><span>How it should sound</span>
          <select class="wa-biz-in" id="bzTone">
            <option value="friendly" ${tone === 'friendly' ? 'selected' : ''}>Friendly</option>
            <option value="professional" ${tone === 'professional' ? 'selected' : ''}>Professional</option>
            <option value="brief" ${tone === 'brief' ? 'selected' : ''}>Short and to the point</option>
          </select></label>

        <div class="wa-dialog-act">
          <button class="wa-btn ghost" data-x>Cancel</button>
          <button class="wa-btn" id="bzSave">${editing ? 'Save changes' : 'Switch my agent on'}</button>
        </div>
        <div id="bzOut" class="wa-biz-out"></div>
      </div>`;

    box.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => d.remove(); });
    const wireDel = (scope) => scope.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => b.closest('.wa-biz-row').remove(); });
    wireDel(box);

    box.querySelector('#bzAddSvc').onclick = () => {
      const wrap = box.querySelector('#bzSvc');
      wrap.insertAdjacentHTML('beforeend', serviceRow());
      wireDel(wrap);
    };
    box.querySelector('#bzAddFaq').onclick = () => {
      const wrap = box.querySelector('#bzFaq');
      wrap.insertAdjacentHTML('beforeend', faqRow());
      wireDel(wrap);
    };

    box.querySelector('#bzSave').onclick = async () => {
      const btn = box.querySelector('#bzSave');
      const out = box.querySelector('#bzOut');
      const val = (id) => { const el = box.querySelector('#' + id); return el ? el.value.trim() : ''; };
      const collect = (sel, keys) => [...box.querySelectorAll(sel)].map((row) => {
        const o = {};
        keys.forEach((k) => { const el = row.querySelector(`[data-k="${k}"]`); o[k] = el ? el.value.trim() : ''; });
        return o;
      }).filter((o) => keys.every((k) => o[k]) || o[keys[0]]);

      const settings = {
        agentName: val('bzName') || 'Assistant',
        businessName: val('bzBiz'),
        whatWeDo: val('bzWhat'),
        open: val('bzOpen') || '08:00',
        close: val('bzClose') || '17:00',
        days: [...box.querySelectorAll('[data-day]')].filter((c) => c.checked).map((c) => Number(c.dataset.day)),
        location: val('bzLoc'),
        phone: val('bzPhone'),
        email: val('bzEmail'),
        escalateTo: val('bzEsc'),
        tone: box.querySelector('#bzTone').value,
        services: collect('[data-service]', ['name', 'price']),
        faqs: collect('[data-faq]', ['q', 'a']),
      };

      if (!settings.businessName) { out.className = 'wa-biz-out bad'; out.textContent = 'Enter your business name so the agent knows who it works for.'; return; }
      if (!settings.days.length) { out.className = 'wa-biz-out bad'; out.textContent = 'Tick at least one day you are open.'; return; }

      btn.disabled = true;
      out.className = 'wa-biz-out';
      out.textContent = editing ? 'Saving…' : 'Switching your agent on…';
      try {
        await C.api(root() + '/bizagent', { method: editing ? 'PATCH' : 'POST', body: { settings } });
        await load();
        C.toast(editing ? 'Agent updated' : 'Your agent is on', 'ok');
        draw(box, d);
      } catch (e) {
        out.className = 'wa-biz-out bad';
        out.textContent = e.message;
        btn.disabled = false;
      }
    };
  }

  /* ---------------------------------------------------------------- the live panel */

  function panel(box, d) {
    const a = state.agent;
    const st = a.stats || {};
    const cfg = a.cfg || {};
    const tr = state.transcript || [];

    box.innerHTML = `
      <div class="wa-gal-head"><h3>${esc(cfg.agentName)} &middot; Business AI Agent</h3><button class="wa-icon-btn" data-x title="Close">&#10005;</button></div>

      <div class="wa-biz-status ${a.enabled ? 'on' : 'off'}">
        <span class="wa-biz-dot"></span>
        <div>
          <b>${a.enabled ? 'Answering customers' : 'Paused'}</b>
          <small>${esc(cfg.businessName)} &middot; ${a.open ? 'open now' : 'closed now'}${a.nextOpen ? ' &middot; opens ' + esc(a.nextOpen) : ''}</small>
        </div>
        <button class="wa-btn ghost wa-biz-toggle" data-toggle>${a.enabled ? 'Pause' : 'Resume'}</button>
      </div>

      <div class="wa-biz-stats">
        <div><b>${st.replies || 0}</b><span>replies</span></div>
        <div><b>${st.handoffs || 0}</b><span>handed over</span></div>
        <div><b>${st.today || 0}</b><span>today</span></div>
        <div><b>${esc(ago(st.lastAt))}</b><span>last reply</span></div>
      </div>

      <section class="wa-auto-sec">
        <h4>Test it</h4>
        <p class="wa-note">Ask what a customer would ask. Nothing is sent to anyone.</p>
        <div class="wa-biz-test">
          <input class="wa-biz-in" id="bzQ" maxlength="500" placeholder="e.g. How much is a fridge repair?" />
          <button class="wa-btn" id="bzAsk">Ask</button>
        </div>
        <div id="bzA" class="wa-biz-answer"></div>
      </section>

      <section class="wa-auto-sec">
        <h4>What it has said <span class="wap-count">${tr.length}</span></h4>
        ${tr.length ? tr.map((t) => `
          <div class="wa-biz-tr">
            <p class="q">${esc(t.q)}</p>
            <p class="a">${esc(t.a)}</p>
            <small>${esc(ago(t.at))} &middot; ${esc(t.intent)}${t.escalate ? ' &middot; handed to a person' : ''}</small>
          </div>`).join('') : '<div class="chat-empty" style="padding:10px 0">Nothing yet. It will show here as soon as it answers someone.</div>'}
      </section>

      <div class="wa-dialog-act">
        <button class="wa-btn ghost" data-clear>Clear history</button>
        <button class="wa-btn" data-edit>Edit details</button>
        <button class="wa-btn ghost" data-x>Done</button>
      </div>`;

    box.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => d.remove(); });
    box.querySelector('[data-edit]').onclick = () => form(box, d);
    box.querySelector('[data-clear]').onclick = async () => {
      try { await C.api(root() + '/bizagent/transcript', { method: 'DELETE' }); await load(); draw(box, d); }
      catch (e) { C.toast(e.message, 'err'); }
    };
    box.querySelector('[data-toggle]').onclick = async (ev) => {
      ev.target.disabled = true;
      try {
        await C.api(root() + '/bizagent/enabled', { method: 'POST', body: { enabled: !a.enabled } });
        await load(); draw(box, d);
      } catch (e) { C.toast(e.message, 'err'); ev.target.disabled = false; }
    };

    const ask = async () => {
      const q = box.querySelector('#bzQ').value.trim();
      const out = box.querySelector('#bzA');
      if (!q) return;
      out.className = 'wa-biz-answer';
      out.innerHTML = '<span class="wa-biz-typing">Thinking…</span>';
      try {
        const r = await C.api(root() + '/bizagent/test', { method: 'POST', body: { text: q } });
        out.innerHTML = `<div class="wa-biz-bub">${esc(r.text)}</div>
          <small class="wa-biz-meta">${r.mode === 'ai' ? 'answered by the AI' : 'answered from your facts'}${r.escalate ? ' &middot; would hand over to a person' : ''}</small>`;
      } catch (e) {
        out.className = 'wa-biz-answer bad';
        out.textContent = e.message;
      }
    };
    box.querySelector('#bzAsk').onclick = ask;
    box.querySelector('#bzQ').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ask(); } };
  }

  /* ---------------------------------------------------------------- draw + open */

  function draw(box, d) {
    if (!state) return;
    if (state.needPass) return pitch(box, d);
    if (!state.agent) return form(box, d);
    return panel(box, d);
  }

  async function open() {
    document.querySelectorAll('#waApp > .wa-dialog-back').forEach((n) => n.remove());
    const d = C.dialog('<h3>Business AI Agent</h3><div class="chat-empty">Loading…</div>');
    const box = d.querySelector('.wa-dialog');
    box.classList.add('wa-biz-dialog');
    try { await load(); draw(box, d); }
    catch (e) {
      box.innerHTML = `<div class="wa-gal-head"><h3>Business AI Agent</h3><button class="wa-icon-btn" data-x>&#10005;</button></div>
        <div class="chat-empty">${esc(e.message)}</div>`;
      box.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => d.remove(); });
    }
  }

  function init(ctx) {
    C = ctx;
    const rail = document.querySelector('.wa-rail');
    if (rail && !document.getElementById('waBizBtn')) {
      const b = document.createElement('button');
      b.className = 'wa-rail-btn';
      b.id = 'waBizBtn';
      b.title = 'Business AI Agent';
      b.innerHTML = ICON;
      b.onclick = open;
      rail.insertBefore(b, rail.querySelector('.wa-rail-grow'));
    }
  }

  window.WABIZAGENT = { init, open };
})();
