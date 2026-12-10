/* Ladybug Cloud - Ladybug Agent (console support assistant).
 *
 * A small chat panel that answers questions about the platform itself: plans,
 * coins, sessions, the console, the Brain, flows, the API, security, billing.
 * It is bound to one bot on the server (AGENT_BOT_ID), and this file only shows
 * the button when the console is open on that bot - so it can never appear on an
 * account it was not linked to.
 *
 * Everything it knows comes from lib/ladybug-agent.js. When the owner has not
 * configured an AI provider the server answers from the documentation instead of
 * failing, and the panel says so rather than pretending to be clever.
 *
 * Loaded before app.js; app.js calls WAAGENT.init(ctx) once the console is up.
 */
(function () {
  'use strict';

  let C = null;
  let meta = null; // { linked, botId, botName, configured, suggestions, history }
  let busy = false;
  let panel = null;
  let messages = [];

  const BUG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">'
    + '<path fill="currentColor" d="M12 3c-2.2 0-4 1.8-4 4v1h8V7c0-2.2-1.8-4-4-4zm-1.6-1.4a1 1 0 0 1 1.4 0l.9.9.9-.9a1 1 0 1 1 1.4 1.4l-.9.9.4.4A6 6 0 0 1 18 8v.5h1.5a1 1 0 1 1 0 2H18v1.2l1.9 1.1a1 1 0 1 1-1 1.7L18 13.9A6 6 0 0 1 13 19v1.5a1 1 0 1 1-2 0V19a6 6 0 0 1-5-5.1l-.9.6a1 1 0 1 1-1-1.7L6 11.7V10.5H4.5a1 1 0 1 1 0-2H6V8a6 6 0 0 1 1.9-4.4l.4-.4-.9-.9A1 1 0 0 1 8.8.9l.9.9zM10 8.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM9.5 13a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2z"/>'
    + '</svg>';

  const esc = (s) => (C && C.esc ? C.esc(s) : String(s == null ? '' : s)
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  /**
   * Tiny renderer for the assistant's answers: paragraphs, bullet lists, `code`,
   * **bold**, and in-app routes (#/plans) turned into real links. Deliberately not
   * a markdown library - the answers are short and this keeps the bundle small.
   */
  function rich(text) {
    const lines = String(text || '').split('\n');
    const out = [];
    let list = null;
    const inline = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])(#\/[a-z0-9?=&/_-]*)/gi, (m, pre, route) => pre + '<a href="' + route + '" data-route="' + route + '">' + route + '</a>');
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      const bullet = /^\s*(?:[-*\u2022]|\d+\.)\s+(.*)$/.exec(line);
      if (bullet) {
        if (!list) { list = []; out.push(null); }
        list.push('<li>' + inline(bullet[1]) + '</li>');
        out[out.length - 1] = '<ul>' + list.join('') + '</ul>';
        continue;
      }
      list = null;
      if (!line.trim()) { out.push('<div class="wa-agent-gap"></div>'); continue; }
      out.push('<p>' + inline(line) + '</p>');
    }
    return out.join('');
  }

  function scrollDown() {
    const box = panel && panel.querySelector('#waAgentLog');
    if (box) box.scrollTop = box.scrollHeight;
  }

  function bubble(m) {
    const mine = m.role === 'user';
    return '<div class="wa-agent-msg' + (mine ? ' me' : '') + '">'
      + '<div class="wa-agent-bub">' + (mine ? esc(m.text).replace(/\n/g, '<br>') : rich(m.text)) + '</div>'
      + (m.mode && !mine ? '<div class="wa-agent-tag">' + (m.mode === 'ai' ? 'AI answer' : 'From the documentation') + '</div>' : '')
      + '</div>';
  }

  function paintLog() {
    const log = panel && panel.querySelector('#waAgentLog');
    if (!log) return;
    log.innerHTML = messages.length
      ? messages.map(bubble).join('')
      : '<div class="wa-agent-hello">'
        + '<div class="wa-agent-hi">' + BUG + '</div>'
        + '<h4>Hi - I\'m the Ladybug assistant</h4>'
        + '<p>Ask me anything about the platform: plans, coins, sessions, the console, the Brain, flows, the API, '
        + 'security or billing. I can see this bot\'s name, status, plan and usage - not your customers\' messages.</p>'
        + '</div>';
    log.querySelectorAll('[data-route]').forEach((a) => {
      a.onclick = (e) => {
        e.preventDefault();
        const route = a.dataset.route;
        close();
        location.hash = route;
      };
    });
    scrollDown();
  }

  function paintSuggestions() {
    const box = panel && panel.querySelector('#waAgentChips');
    if (!box) return;
    const list = (meta && meta.suggestions) || [];
    box.innerHTML = list.map((s) => '<button class="wa-agent-chip" type="button">' + esc(s) + '</button>').join('');
    box.querySelectorAll('.wa-agent-chip').forEach((b) => {
      b.onclick = () => send(b.textContent);
    });
  }

  function setNote(text, kind) {
    const n = panel && panel.querySelector('#waAgentNote');
    if (!n) return;
    n.textContent = text || '';
    n.className = 'wa-agent-note' + (kind ? ' ' + kind : '');
    n.hidden = !text;
  }

  async function send(text) {
    const q = String(text || '').trim();
    if (!q || busy || !C) return;
    const input = panel.querySelector('#waAgentInput');
    const btn = panel.querySelector('#waAgentSend');
    busy = true;
    btn.disabled = true;
    input.value = '';
    input.style.height = '';
    setNote('');
    messages.push({ role: 'user', text: q });
    paintLog();

    // A typing bubble, so a slow provider never looks like a dead panel.
    const log = panel.querySelector('#waAgentLog');
    const wait = document.createElement('div');
    wait.className = 'wa-agent-msg';
    wait.innerHTML = '<div class="wa-agent-bub wa-agent-typing"><i></i><i></i><i></i></div>';
    log.appendChild(wait);
    scrollDown();

    try {
      const r = await C.api('/api/bots/' + encodeURIComponent(C.bot.id) + '/agent/chat', {
        method: 'POST',
        body: { question: q },
      });
      wait.remove();
      messages.push({ role: 'assistant', text: r.reply, mode: r.mode });
      paintLog();
      if (r.warning) setNote(r.warning, 'warn');
      else if (r.mode === 'offline') setNote('Documentation answer. Add an AI provider key in the AI panel for a conversational reply.', '');
    } catch (e) {
      wait.remove();
      messages.push({ role: 'assistant', text: 'Sorry - ' + (e.message || 'that did not go through') + '. Try again, or ask the admin on #/support.' });
      paintLog();
    } finally {
      busy = false;
      btn.disabled = false;
      if (input) input.focus();
    }
  }

  function close() {
    if (panel) { panel.remove(); panel = null; }
    document.querySelectorAll('#waApp > .wa-agent-back').forEach((n) => n.remove());
    document.body.classList.remove('lb-agent-open');
    const railBtn = document.getElementById('waAgentBtn');
    if (railBtn) railBtn.classList.remove('on');
  }

  function open() {
    if (!C) return;
    close();
    panel = document.createElement('div');
    panel.className = 'wa-agent-back';
    panel.innerHTML = `
      <div class="wa-agent" role="dialog" aria-label="Ladybug assistant">
        <header class="wa-agent-head">
          <div class="wa-agent-ava">${BUG}</div>
          <div class="wa-agent-titles">
            <b>Ladybug assistant</b>
            <small>${meta && meta.botName ? 'Linked to ' + esc(meta.botName) : 'Platform help'}</small>
          </div>
          <button class="wa-agent-x" id="waAgentClear" title="Clear this conversation">Clear</button>
          <button class="wa-agent-x" id="waAgentClose" title="Close">&#10005;</button>
        </header>
        <div class="wa-agent-log" id="waAgentLog"></div>
        <div class="wa-agent-chips" id="waAgentChips"></div>
        <div class="wa-agent-note" id="waAgentNote" hidden></div>
        <form class="wa-agent-form" id="waAgentForm">
          <textarea id="waAgentInput" rows="1" maxlength="800" placeholder="Ask about plans, sessions, the Brain, security..." autocomplete="off"></textarea>
          <button class="wa-agent-send" id="waAgentSend" type="submit" title="Send">
            <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M1.1 21.8 23 12.4 1.1 3l-.1 7.3 15.6 2.1L1 14.5z"/></svg>
          </button>
        </form>
      </div>`;
    document.getElementById('waApp').appendChild(panel);
    document.body.classList.add('lb-agent-open');
    const railBtn = document.getElementById('waAgentBtn');
    if (railBtn) railBtn.classList.add('on');
    panel.onclick = (e) => { if (e.target === panel) close(); };

    panel.querySelector('#waAgentClose').onclick = close;
    panel.querySelector('#waAgentClear').onclick = async () => {
      try { await C.api('/api/bots/' + encodeURIComponent(C.bot.id) + '/agent/history', { method: 'DELETE' }); } catch (e) { /* ignore */ }
      messages = [];
      paintLog();
      setNote('');
      C.toast('Conversation cleared');
    };

    const input = panel.querySelector('#waAgentInput');
    const form = panel.querySelector('#waAgentForm');
    form.onsubmit = (e) => { e.preventDefault(); send(input.value); };
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); }
    };
    input.oninput = () => {
      input.style.height = 'auto';
      input.style.height = Math.min(120, input.scrollHeight) + 'px';
    };

    paintLog();
    paintSuggestions();
    if (meta && meta.configured === false) {
      setNote('No AI provider is configured, so answers come straight from the Ladybug documentation.', '');
    }
    input.focus();
  }

  function addRailButton() {
    const rail = document.querySelector('.wa-rail');
    if (!rail || document.getElementById('waAgentBtn')) return;
    const b = document.createElement('button');
    b.className = 'wa-rail-btn';
    b.id = 'waAgentBtn';
    b.title = 'Ladybug assistant - help with the platform';
    b.innerHTML = BUG;
    b.onclick = open;
    const grow = rail.querySelector('.wa-rail-grow');
    rail.insertBefore(b, grow || null);
  }

  function removeRailButton() {
    const b = document.getElementById('waAgentBtn');
    if (b) b.remove();
  }

  async function init(ctx) {
    C = ctx;
    if (!C || !C.bot) return;
    try {
      const r = await C.api('/api/bots/' + encodeURIComponent(C.bot.id) + '/agent');
      meta = r;
      messages = (r.history || []).map((m) => ({ role: m.role, text: m.text, mode: m.mode }));
      if (r.linked) addRailButton();
      else removeRailButton();
    } catch (e) {
      // Not the linked bot (404) or the request failed: no button, no noise.
      meta = null;
      removeRailButton();
    }
  }

  window.WAAGENT = { init, open, close, send, isLinked: () => !!(meta && meta.linked) };
})();
