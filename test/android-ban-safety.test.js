/**
 * Android compatibility + ban-safety verification harness.
 * Run: node test/android-ban-safety.test.js
 * Uses throwaway data dirs; no network, no Baileys.
 */
const os = require('os');
const path = require('path');
const fs = require('fs');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ladybug-android-'));
process.env.BOT_DATA_DIR = DATA;
process.env.MICRO_DATA_DIR = DATA;
delete process.env.LADYBUG_BRAND;

const parse = require('../bots/ladybug/utils/messageParse');
const safeSend = require('../bots/ladybug/utils/safeSend');
const brand = require('../bots/ladybug/utils/brandReply');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  \u2713 ' + name); }
  else { fail++; console.log('  \u2717 ' + name + (extra ? ' -> ' + extra : '')); }
}
function eq(name, got, want) {
  ok(name, JSON.stringify(got) === JSON.stringify(want), 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
}
function section(t) { console.log('\n' + t); }

(async () => {
  section('Android message parsing + LID sender resolution');
  const lidSender = '123456789012345@lid';
  const pnSender = '263771111111@s.whatsapp.net';
  const androidMsg = {
    key: {
      remoteJid: '120363000000000001@g.us',
      participant: lidSender,
      participantAlt: pnSender,
      id: 'ANDROID1',
    },
    message: {
      extendedTextMessage: { text: '.ping', contextInfo: {} },
    },
  };
  const content = parse.unwrapMessage(androidMsg.message);
  eq('extendedTextMessage body', parse.extractBody(content), '.ping');
  ok('prefix recognised on Android body', parse.extractBody(content).startsWith('.'));
  eq('LID sender resolves via participantAlt', await parse.resolveSenderJid({}, androidMsg), pnSender);

  const lidOnly = {
    key: { remoteJid: '120363000000000001@g.us', participant: '999888777666555@lid', id: 'ANDROID2' },
    message: { conversation: '.menu' },
  };
  const fakeSock = {
    signalRepository: { lidMapping: { getPNForLID: async () => '263772222222@s.whatsapp.net' } },
  };
  eq('LID sender resolves via signalRepository', await parse.resolveSenderJid(fakeSock, lidOnly), '263772222222@s.whatsapp.net');

  const pnMsg = {
    key: { remoteJid: pnSender, id: 'PN1' },
    message: { conversation: '.ping' },
  };
  eq('PN conversation sender kept', await parse.resolveSenderJid({}, pnMsg), pnSender);
  eq('PN conversation body', parse.extractBody(parse.unwrapMessage(pnMsg.message)), '.ping');

  const wrapped = {
    ephemeralMessage: { message: { viewOnceMessageV2: { message: { documentWithCaptionMessage: { message: { extendedTextMessage: { text: '.ai hi' } } } } } } },
  };
  eq('nested wrappers unwrap', parse.extractBody(parse.unwrapMessage(wrapped)), '.ai hi');
  eq('editedMessage unwraps', parse.extractBody(parse.unwrapMessage({ editedMessage: { message: { conversation: '.help' } } })), '.help');
  eq('deviceSentMessage unwraps', parse.extractBody(parse.unwrapMessage({ deviceSentMessage: { message: { conversation: '.ping' } } })), '.ping');
  eq('image caption body', parse.extractBody({ imageMessage: { caption: '.sticker' } }), '.sticker');
  eq('buttons response body', parse.extractBody({ buttonsResponseMessage: { selectedButtonId: 'menu_home' } }), 'menu_home');
  eq('template reply body', parse.extractBody({ templateButtonReplyMessage: { selectedDisplayText: 'Yes' } }), 'Yes');
  eq('list response body', parse.extractBody({ listResponseMessage: { title: 'Section 1' } }), 'Section 1');
  ok('system jid detection', parse.isSystemJid('status@broadcast') && parse.isSystemJid('123@newsletter') && !parse.isSystemJid(pnSender) && !parse.isSystemJid(lidSender));
  eq('Long timestamp normalised', parse.timestampMs({ toNumber: () => 1700000000 }), 1700000000000);

  section('plain reply payload is exactly { text }');
  const plain = brand.brandedPayload('hello');
  eq('brandedPayload default', plain, { text: 'hello' });
  ok('no contextInfo by default', !('contextInfo' in plain));

  const core = require('../bots/ladybug/utils/humanize-core');
  core._reset();
  const cfg = core.load();
  eq('micro watermark off by default', cfg.watermark, '');
  eq('micro mark style is text', cfg.markStyle, 'text');
  eq('applyWatermark leaves plain text untouched', core.applyWatermark({ text: 'hello' }, cfg), { text: 'hello' });
  const h = require('../bots/ladybug/utils/humanize');
  const sent = [];
  const fake = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return { key: { id: 's' + sent.length } }; } };
  const wrappedSock = h.humanizeSocket(h.markSocket(fake));
  await wrappedSock.sendMessage(pnSender, { text: 'hello' });
  eq('full humanize chain sends plain { text }', sent[0].payload, { text: 'hello' });
  ok('no externalAdReply in payload', !sent[0].payload.contextInfo);

  const pm = require('../bots/ladybug/utils/premiummark');
  eq('premium mark off by default', pm.cfgOf(core.load()).pmEnabled, false);
  eq('premium apply no-op when off', pm.apply({ text: 'hi' }, core.load()), { text: 'hi' });

  section('safeSend sanitises payloads');
  eq('strips __noSplit', safeSend.sanitizePayload({ text: 'hi', __noSplit: true }), { text: 'hi' });
  eq('strips caption without media', safeSend.sanitizePayload({ text: 'hi', caption: 'x' }), { text: 'hi' });
  eq('strips footer on plain text', safeSend.sanitizePayload({ text: 'hi', footer: 'f' }), { text: 'hi' });
  eq('strips unapproved ad card', safeSend.sanitizePayload({ text: 'hi', contextInfo: { externalAdReply: { title: 'x' } } }), { text: 'hi' });
  const carded = safeSend.sanitizePayload({ text: 'hi', contextInfo: { externalAdReply: { title: 'x' } }, __allowCard: true });
  ok('keeps approved premium card', carded.contextInfo && carded.contextInfo.externalAdReply && !('__allowCard' in carded));
  ok('blocks broadcast jids', safeSend.isBlockedJid('status@broadcast') && safeSend.isBlockedJid('123@newsletter') && !safeSend.isBlockedJid(pnSender));

  section('safeSend pacing, dedupe and blocking');
  const out = [];
  const mockSock = {
    sendMessage: async (jid, payload) => { out.push({ jid, payload }); return { key: { id: 'm' + out.length } }; },
  };
  safeSend.install(mockSock, { minGapMs: 0, maxGapMs: 0, chatPerMinute: 0, globalPerMinute: 0, duplicateWindowMs: 60000 });
  const r1 = await mockSock.sendMessage(pnSender, { text: 'same', __noSplit: true });
  const r2 = await mockSock.sendMessage(pnSender, { text: 'same' });
  eq('first send goes out', out.length, 1);
  eq('duplicate suppressed', out.length, 1);
  ok('duplicate returns a synthetic key', String(r2.key.id).startsWith('dup-') && !!r1.key.id);
  eq('internal flag stripped at socket', out[0].payload, { text: 'same' });
  const blocked = await mockSock.sendMessage('status@broadcast', { text: 'nope' });
  ok('broadcast send blocked', String(blocked.key.id).startsWith('blocked-') && out.length === 1);

  const pacedOut = [];
  const pacedSock = { sendMessage: async (jid, payload) => { pacedOut.push(Date.now()); return { key: { id: 'p' + pacedOut.length } }; } };
  safeSend.install(pacedSock, { minGapMs: 60, maxGapMs: 60, chatPerMinute: 0, globalPerMinute: 0, duplicateWindowMs: 0 });
  const start = Date.now();
  await Promise.all([
    pacedSock.sendMessage(pnSender, { text: 'one' }),
    pacedSock.sendMessage(pnSender, { text: 'two' }),
  ]);
  ok('per-chat gap enforced', pacedOut.length === 2 && pacedOut[1] - pacedOut[0] >= 55, 'gap ' + (pacedOut[1] - pacedOut[0]));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  fs.rmSync(DATA, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
