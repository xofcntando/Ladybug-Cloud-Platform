/**
 * Tests for the owner-only `.restart` command.
 *
 * Covers authorization, confirmation, hosted (IPC) restart, standalone exit,
 * and the guarantee that no shell command like `pm2 restart all` is used.
 *
 * Run: node test/restart-command.test.js
 */
const os = require('os');
const path = require('path');
const fs = require('fs');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ladybug-restart-test-'));
process.env.BOT_DATA_DIR = DATA;

const cmd = require('../bots/ladybug/commands/owner/restart');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  \x1b[32m✓\x1b[0m ' + name); }
  else { fail++; console.log('  \x1b[31m✗\x1b[0m ' + name + (extra ? '  → ' + extra : '')); }
}
function eq(name, got, want) {
  ok(name, JSON.stringify(got) === JSON.stringify(want), 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
}
function section(t) { console.log('\n' + t); }

function harness(overrides = {}) {
  const replies = [];
  const extra = {
    from: '263771000001@s.whatsapp.net',
    sender: '263771000001@s.whatsapp.net',
    isOwner: true,
    reply: async (text) => { replies.push(text); return { key: { id: 'r' + replies.length } }; },
    ...overrides,
  };
  return { extra, replies };
}

const MSG = { key: { remoteJid: '263771000001@s.whatsapp.net', id: 'r1', participant: '263771000001@s.whatsapp.net' }, message: { conversation: '.restart' } };

(async () => {
  section('command metadata');
  eq('name is restart', cmd.name, 'restart');
  ok('alias reboot', cmd.aliases.includes('reboot'));
  ok('alias restartserver', cmd.aliases.includes('restartserver'));
  ok('alias restartbot', cmd.aliases.includes('restartbot'));
  ok('does not steal the .reload alias', !cmd.aliases.includes('reload'));
  eq('category is owner', cmd.category, 'owner');
  eq('owner only', cmd.ownerOnly, true);
  ok('has a usage line', !!cmd.usage);
  const src = fs.readFileSync(require.resolve('../bots/ladybug/commands/owner/restart'), 'utf8');
  ok('does not spawn shell commands or use child_process', !/child_process|\.exec\(|execSync|spawn\(/.test(src));
  ok('no pm2 restart call in code', !/pm2\s+restart/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));

  section('authorization');
  {
    const h = harness({ isOwner: false });
    let called = 0;
    const orig = cmd.runRestart;
    cmd.runRestart = () => { called++; return { ok: true }; };
    await cmd.execute({}, MSG, ['confirm'], h.extra);
    cmd.runRestart = orig;
    eq('non-owner never triggers restart', called, 0);
    ok('non-owner is refused', /only for the bot owner/i.test(h.replies[0]));
  }

  section('confirmation is required');
  {
    const h = harness();
    let called = 0;
    const orig = cmd.runRestart;
    cmd.runRestart = () => { called++; return { ok: true }; };
    await cmd.execute({}, MSG, [], h.extra);
    await cmd.execute({}, MSG, ['please'], h.extra);
    cmd.runRestart = orig;
    eq('bare .restart does not restart', called, 0);
    ok('shows confirmation instructions', h.replies[0].includes('.restart confirm'));
    ok('says nothing was restarted yet', h.replies[0].includes('Nothing has been restarted yet'));
    ok('warns that it is owner only', h.replies[0].includes('bot owner only'));
  }

  section('.restart confirm asks runRestart once');
  {
    const h = harness();
    let called = 0;
    let seen = null;
    const orig = cmd.runRestart;
    cmd.runRestart = async (opts) => { called++; seen = opts; return { ok: true, mode: 'hosted' }; };
    await cmd.execute({}, MSG, ['confirm'], h.extra);
    cmd.runRestart = orig;
    eq('restart requested once', called, 1);
    ok('passes the message context', !!seen && seen.msg === MSG);
    ok('reply confirms the restart', /Restart confirmed/i.test(h.replies[0]));
    ok('reply tells the owner how to recover', /panel/i.test(h.replies[0]));
  }

  section('hosted restart notifies the parent over IPC');
  {
    cmd.resetRestartState();
    const sent = [];
    const scheduled = [];
    const exits = [];
    const result = cmd.runRestart({
      extra: { sender: '263779622401@s.whatsapp.net', from: '123@g.us' },
      msg: MSG,
      hosted: true,
      send: (m) => sent.push(m),
      schedule: (fn, ms) => { scheduled.push({ fn, ms }); return { unref() {} }; },
      exit: (code) => exits.push(code),
    });
    eq('reports hosted mode', result.mode, 'hosted');
    eq('one IPC message sent', sent.length, 1);
    eq('IPC type is wa', sent[0].type, 'wa');
    eq('IPC event is restart', sent[0].event, 'restart');
    eq('actor is recorded as digits only', sent[0].by, '263779622401');
    ok('no secret/token fields in the IPC payload', !JSON.stringify(sent[0]).match(/key|token|secret|session/i));
    eq('fallback exit scheduled', scheduled.length, 1);
    ok('fallback delay is a few seconds', scheduled[0].ms >= 1000 && scheduled[0].ms <= 15000);
    scheduled[0].fn();
    eq('graceful exit code 0', exits, [0]);
  }

  section('a second request while restarting is refused');
  {
    // state is still "restarting" from the previous call
    const sent = [];
    const result = cmd.runRestart({ hosted: true, send: (m) => sent.push(m), schedule: () => ({ unref() {} }), exit: () => {} });
    eq('busy result', result.reason, 'busy');
    eq('no second IPC message', sent.length, 0);
  }

  section('standalone restart exits cleanly for the supervisor');
  {
    cmd.resetRestartState();
    const scheduled = [];
    const exits = [];
    const sent = [];
    const result = cmd.runRestart({
      extra: { sender: '263779622401@s.whatsapp.net' },
      msg: MSG,
      hosted: false,
      send: (m) => sent.push(m),
      schedule: (fn, ms) => { scheduled.push({ fn, ms }); return { unref() {} }; },
      exit: (code) => exits.push(code),
    });
    eq('reports standalone mode', result.mode, 'standalone');
    eq('no IPC message sent standalone', sent.length, 0);
    eq('one exit scheduled', scheduled.length, 1);
    ok('short delay before exit', scheduled[0].ms > 0 && scheduled[0].ms <= 5000);
    scheduled[0].fn();
    eq('exits with code 0', exits, [0]);
  }

  section('hosted detection');
  eq('LADYBUG_WEB=1 with send is hosted', cmd.isHosted({ LADYBUG_WEB: '1' }, () => {}), true);
  eq('LADYBUG_BOT_ID with send is hosted', cmd.isHosted({ LADYBUG_BOT_ID: 'b1' }, () => {}), true);
  eq('no send is never hosted', cmd.isHosted({ LADYBUG_WEB: '1' }, null), false);
  eq('plain standalone env is not hosted', cmd.isHosted({}, () => {}), false);

  fs.rmSync(DATA, { recursive: true, force: true });
  console.log('\n' + (fail ? '\x1b[31m' : '\x1b[32m') + pass + ' passed, ' + fail + ' failed\x1b[0m');
  process.exit(fail ? 1 : 0);
})();
