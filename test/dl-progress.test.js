const assert = require('assert');
const progress = require('../bots/ladybug/utils/dlProgress');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function mockSock({ failEdit = false } = {}) {
  const log = [];
  return {
    log,
    async sendMessage(jid, content, opts) {
      log.push({ jid, content, opts });
      if (content.edit && failEdit) throw new Error('edit failed');
      return { key: { id: 'STATUS' + log.length, remoteJid: jid, fromMe: true } };
    },
    async sendPresenceUpdate(p) { log.push({ presence: p }); },
  };
}
const msg = { key: { remoteJid: 'a@s.whatsapp.net', id: 'USERMSG' } };

(async () => {
  // happy path: one status message, edited in place, reaction hourglass then check
  const sock = mockSock();
  const dl = progress.start(sock, msg, { kind: 'audio', query: 'Cousin by deejay' });
  assert.ok(dl.enabled);
  dl.found({ title: 'Cousin', duration: '6:22' });
  dl.downloading({ server: 1, of: 5 });
  dl.sending({ bytes: 16 * 1024 * 1024 });
  await dl.done({ title: 'Cousin', bytes: 16 * 1024 * 1024 });
  const texts = sock.log.filter((l) => l.content && l.content.text);
  assert.strictEqual(texts.filter((l) => !l.content.edit).length, 1, 'exactly ONE new status message');
  assert.ok(texts[0].opts && texts[0].opts.quoted === msg, 'status is a reply to the command');
  assert.ok(texts.slice(1).every((l) => l.content.edit && l.content.edit.id === 'STATUS' + (sock.log.indexOf(texts[0]) + 1)), 'every later update edits that message');
  assert.ok(texts.length <= progress.MAX_EDITS + 1, 'edit budget respected');
  const last = texts[texts.length - 1].content.text;
  assert.ok(/Done/.test(last) && /100%/.test(last) && /Cousin/.test(last) && /16\.0 MB/.test(last), 'final line: done, 100%, title, size');
  const reacts = sock.log.filter((l) => l.content && l.content.react).map((l) => l.content.react.text);
  assert.deepStrictEqual(reacts, ['\u23F3', '\u2705'], 'hourglass then check on the user message');
  assert.strictEqual(sock.log.find((l) => l.content && l.content.react).content.react.key, msg.key);
  assert.ok(sock.log.some((l) => l.presence === 'recording') && sock.log.some((l) => l.presence === 'paused'), 'recording presence, then paused');

  // speaks as Ladybug Micro: its title line opens the status, and can be switched off
  assert.ok(/LADYBUG|\u{1D400}|\u{1D5D4}/u.test(texts[0].content.text.split('\n')[0]) || texts[0].content.text.split('\n')[0].includes('\u2726'), 'first line is the Micro header');
  process.env.LADYBUG_DL_MICRO_HEADER = '0';
  const sH = mockSock(); const dH = progress.start(sH, msg, { kind: 'audio', query: 'q' }); await dH.done({});
  assert.ok(sH.log.find((l) => l.content && l.content.text).content.text.startsWith('*Searching'), 'header can be turned off');
  delete process.env.LADYBUG_DL_MICRO_HEADER;

  // failure: the status message becomes the error, cross reaction
  const s2 = mockSock();
  const d2 = progress.start(s2, msg, { kind: 'video', query: 'x' });
  await d2.fail('No results found on YouTube');
  const t2 = s2.log.filter((l) => l.content && l.content.text);
  assert.ok(t2[t2.length - 1].content.edit, 'error replaces the status message');
  assert.ok(/failed/i.test(t2[t2.length - 1].content.text) && /No results/.test(t2[t2.length - 1].content.text));
  assert.ok(s2.log.some((l) => l.content && l.content.react && l.content.react.text === '\u274C'));

  // notification problems never break the download
  const s3 = mockSock({ failEdit: true });
  s3.sendPresenceUpdate = async () => { throw new Error('no presence'); };
  const d3 = progress.start(s3, msg, { kind: 'audio', query: 'y' });
  d3.found({ title: 'T' });
  await d3.done({ title: 'T' }); // must not throw
  const broken = { sendMessage: async () => { throw new Error('socket closed'); } };
  const d4 = progress.start(broken, msg, { kind: 'audio', query: 'z' });
  await d4.done({}); await d4.fail('x');

  // text:false = reaction and presence only (the card is shown by the command itself)
  const s5 = mockSock();
  const d5 = progress.start(s5, msg, { kind: 'audio', query: 'q', text: false });
  d5.found({ title: 'T' });
  await d5.done({});
  assert.strictEqual(s5.log.filter((l) => l.content && l.content.text).length, 0, 'no status text in quiet mode');

  // several files in one post (Instagram carousel): "File 3 of 5", still one message, bar moves forward
  const s7 = mockSock();
  const d7 = progress.start(s7, msg, { kind: 'media', query: 'Instagram post' });
  d7.found({}); for (let i = 1; i <= 5; i += 1) d7.item(i, 5);
  await d7.done({});
  const t7 = s7.log.filter((l) => l.content && l.content.text);
  assert.strictEqual(t7.filter((l) => !l.content.edit).length, 1);
  assert.ok(t7.some((l) => /File \d of 5/.test(l.content.text)), 'shows file N of M');
  // error(): strips the cross and closes the status as a failure; the noop version hands back to the reply
  const s8 = mockSock();
  const d8 = progress.start(s8, msg, { kind: 'media', query: 'x' });
  await d8.error('\u274C No media found at the provided link.\nMore detail');
  const f8 = s8.log.filter((l) => l.content && l.content.text).pop().content.text;
  assert.ok(/No media found at the provided link\./.test(f8) && !/More detail/.test(f8));
  let handed = null;
  progress.noop().error('\u274C nope', (t) => { handed = t; });
  assert.strictEqual(handed, '\u274C nope');

  // kill switch and bad input
  process.env.LADYBUG_DL_PROGRESS = '0';
  assert.strictEqual(progress.start(mockSock(), msg, {}).enabled, false);
  delete process.env.LADYBUG_DL_PROGRESS;
  assert.strictEqual(progress.start(null, msg, {}).enabled, false);
  assert.strictEqual(progress.start(mockSock(), null, {}).enabled, false);

  // the bar only ever moves forward through the stages
  const s6 = mockSock();
  const d6 = progress.start(s6, msg, { kind: 'audio', query: 'q' });
  d6.found({ title: 'T' }); d6.downloading({ server: 2, of: 5 }); d6.sending({});
  await d6.done({});
  const pcts = s6.log.filter((l) => l.content && l.content.text).map((l) => Number(l.content.text.match(/(\d+)%/)[1]));
  assert.deepStrictEqual(pcts, [...pcts].sort((a, b) => a - b), 'progress never goes backwards');
  assert.ok(pcts[0] < 20 && pcts[pcts.length - 1] === 100, 'starts low, ends at 100');
  console.log('dl-progress ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
