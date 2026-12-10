/* In-process smoke test for the Ladybug Agent routes.
   Binds the real Express app to an ephemeral port and talks to it over loopback,
   so nothing depends on the sandbox's port proxy. Run: node test/agent-smoke.js */
'use strict';
const path = require('path');
const os = require('os');
const fs = require('fs');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-agent-'));
process.env.DATA_DIR = DATA;
process.env.SESSION_SECRET = 'smoke-secret';
process.env.KEEP_ALIVE = 'false';
process.env.BOOT_RESUME_DELAY_SEC = '0';
process.env.AGENT_BOT_ID = 'db4ca5cb354a0d93ef';

// app.js binds its own listener on PORT, so the test drives it over loopback.
const PORT = Number(process.env.SMOKE_PORT || 45777);
process.env.PORT = String(PORT);
require('../app');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('  FAIL ' + name + (extra ? ' -> ' + extra : '')); }
}
function section(t) { console.log('\n' + t); }

setTimeout(async () => {
  const base = 'http://127.0.0.1:' + PORT;
  let cookie = '';

  const call = async (method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    return { status: res.status, json };
  };

  try {
    section('setup');
    const reg = await call('POST', '/api/auth/register', { username: 'smoke', password: 'secret123', acceptTerms: '1' });
    ok('register', reg.status === 200 && reg.json.ok, JSON.stringify(reg.json).slice(0, 160));

    // A bot that is NOT the linked one.
    const other = await call('POST', '/api/bots', { name: 'Other', sessionId: 'Ladybug!other-session' });
    ok('created a non-linked bot', other.status === 200, other.status);

    section('scope: the agent refuses any other bot');
    const denied = await call('GET', '/api/bots/' + other.json.bot.id + '/agent');
    ok('GET /agent on another bot is 404', denied.status === 404, denied.status);
    const deniedChat = await call('POST', '/api/bots/' + other.json.bot.id + '/agent/chat', { question: 'hi' });
    ok('chat on another bot is 404', deniedChat.status === 404, deniedChat.status);

    section('linked bot exists but no bot record yet');
    const meta = await call('GET', '/api/agent');
    ok('GET /api/agent answers', meta.status === 200 && meta.json.linkedBotId === 'db4ca5cb354a0d93ef', JSON.stringify(meta.json));
    ok('no linked bot yet -> exists false', meta.json.exists === false);

    section('offline answer without any AI provider');
    // Point the agent at a bot we own by creating one with the linked id directly.
    const db = require('../lib/store');
    const user = db.data.users.find((u) => u.username === 'smoke');
    db.addBot({ id: 'db4ca5cb354a0d93ef', userId: user.id, name: 'Linked Bot', sessionId: 'Ladybug!linked', autoRestart: true, createdAt: new Date().toISOString(), status: 'stopped' });
    db.save();

    const st = await call('GET', '/api/bots/db4ca5cb354a0d93ef/agent');
    ok('GET /agent on the linked bot is 200', st.status === 200, st.status);
    ok('status says linked', st.json.linked === true);
    ok('status says not configured', st.json.configured === false);
    ok('status offers suggestions', Array.isArray(st.json.suggestions) && st.json.suggestions.length >= 3);

    const ans = await call('POST', '/api/bots/db4ca5cb354a0d93ef/agent/chat', { question: 'How much does the Pro plan cost?' });
    ok('chat answers 200', ans.status === 200, ans.status);
    ok('mode is offline', ans.json.mode === 'offline', ans.json.mode);
    ok('answer mentions Pro and $8', /\$8/.test(ans.json.reply) && /Pro/i.test(ans.json.reply), ans.json.reply.slice(0, 200));
    ok('answer carries sources', Array.isArray(ans.json.sources) && ans.json.sources.length > 0);

    const ans2 = await call('POST', '/api/bots/db4ca5cb354a0d93ef/agent/chat', { question: 'turn on two factor authentication' });
    ok('2FA question finds the security page', /#\/security/.test(ans2.json.reply), ans2.json.reply.slice(0, 200));

    section('history');
    const h = await call('GET', '/api/bots/db4ca5cb354a0d93ef/agent');
    ok('history recorded two turns', h.json.history.length === 4, h.json.history.length);
    const cl = await call('DELETE', '/api/bots/db4ca5cb354a0d93ef/agent/history');
    ok('clear history', cl.status === 200);
    const h2 = await call('GET', '/api/bots/db4ca5cb354a0d93ef/agent');
    ok('history empty after clear', h2.json.history.length === 0, h2.json.history.length);

    section('empty question');
    const empty = await call('POST', '/api/bots/db4ca5cb354a0d93ef/agent/chat', { question: '   ' });
    ok('blank question is 400', empty.status === 400, empty.status);

    section('unauthenticated');
    const saved = cookie; cookie = '';
    const anon = await call('GET', '/api/bots/db4ca5cb354a0d93ef/agent');
    ok('anonymous is 401', anon.status === 401, anon.status);
    cookie = saved;

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    fs.rmSync(DATA, { recursive: true, force: true });
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('SMOKE ERROR', e);
    process.exit(1);
  }
}, 2500);
