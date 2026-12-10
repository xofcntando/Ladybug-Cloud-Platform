/* NK-Brands Drive AI — by NtandoKelly-Mods
   ---------------------------------------------------------------------------
   An intelligence layer on top of Ladybug Drive (lib/storage.js). The drive
   already stores files; this module makes them *useful*: you can ask questions
   in plain English, search inside documents, summarise a contract, tidy a messy
   folder and find the duplicates eating your quota.

   Two rules, same as the rest of the platform.

   1. THE FILES NEVER LEAVE THE SERVER. Retrieval happens here, on the user's
      own disk. Only the handful of excerpts that actually answer the question
      are sent to the model — never the whole drive, never a file listing.

   2. IT WORKS WITHOUT A KEY. Every feature has a deterministic, local fallback
      (keyword search, extractive answers, rule-based tidy-up). If the user has
      not connected an AI provider, the page still does something useful and
      says plainly that it is running in local mode. Nothing 409s.

   Extraction support: txt, md, markdown, csv, tsv, json, log, yml/yaml, html,
   xml, pdf (pdftotext), docx/xlsx/pptx (adm-zip + XML strip), doc (antiword /
   catdoc), rtf (unrtf). Anything else is indexed by name and size only.

   Everything below is scoped to one user id and resolved through
   storage.resolveIn(), so a path such as "../../db.json" is rejected before a
   single byte is read.
*/
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const db = require('./store');
const storage = require('./storage');
const waAi = require('./wa-ai');

const execFileP = promisify(execFile);

/* ------------------------------------------------------------------- brand */

const BRAND = {
  product: 'NK-Brands Drive AI',
  vendor: 'NtandoKelly-Mods',
  house: 'NK-Brands',
  tagline: 'Make life easy — ask your drive anything.',
  version: '1.0.0',
};

/* ------------------------------------------------------------------ limits */

const MAX_FILES = 600;             // files walked per index pass
const MAX_FILE_BYTES = 40 * 1024 * 1024; // never parse anything bigger
const MAX_TEXT_CHARS = 300_000;    // text kept per file
const CHUNK_CHARS = 1200;
const CHUNK_OVERLAP = 200;
const MAX_CHUNKS_PER_FILE = 60;
const MAX_CHUNKS = 4000;
const MAX_QUESTION = 600;
const MAX_RESULTS = 25;
const MAX_SNIPPET = 320;
const MAX_CONTEXT_CHUNKS = 6;
const MAX_CONTEXT_CHARS = 9000;
const INDEX_TTL_MS = 60_000;
const EXTRACT_TIMEOUT_MS = 20_000;

const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'yml', 'yaml',
  'html', 'htm', 'xml', 'ini', 'conf', 'env', 'sql', 'js', 'ts', 'css', 'py',
]);

const FOLDER_FOR = {
  images: 'Images',
  video: 'Video',
  audio: 'Audio',
  documents: 'Documents',
  archives: 'Archives',
  other: 'Other',
};

const STOP = new Set(('a an and are as at be but by for from has have how i if in into is it its ' +
  'of on or that the their there these they this to was were what when where which who why will ' +
  'with you your me my we our do does did can could should would about any all just so than then ' +
  'them he she his her not no yes please tell show find give').split(' '));

/* ------------------------------------------------------------------- utils */

function bad(message, status) {
  const e = new Error(message);
  e.status = status || 400;
  return e;
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && w.length < 40 && !STOP.has(w));
}

function humanBytes(n) {
  const b = Number(n) || 0;
  if (b < 1024) return b + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return (v >= 10 ? Math.round(v) : v.toFixed(1)) + ' ' + units[i];
}

function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function stripHtml(s) {
  return decodeEntities(String(s)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' '));
}

function cleanText(s) {
  return String(s || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function looksBinary(buf) {
  const n = Math.min(buf.length, 4096);
  for (let i = 0; i < n; i += 1) if (buf[i] === 0) return true;
  return false;
}

/* -------------------------------------------------------------- extraction */

async function runTool(cmd, args) {
  try {
    const { stdout } = await execFileP(cmd, args, {
      timeout: EXTRACT_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'buffer',
    });
    return stdout ? stdout.toString('utf8') : '';
  } catch (e) {
    return '';
  }
}

function unzipText(full, entries) {
  let AdmZip;
  try { AdmZip = require('adm-zip'); } catch (e) { return ''; }
  let zip;
  try { zip = new AdmZip(full); } catch (e) { return ''; }
  const parts = [];
  for (const entry of entries) {
    let names = [];
    try {
      names = zip.getEntries().map((z) => z.entryName);
    } catch (e) { return ''; }
    for (const name of names) {
      if (!entry.test(name)) continue;
      try {
        const xml = zip.readAsText(name);
        if (!xml) continue;
        if (/\.xml$/i.test(name)) {
          // Word/Excel/PPT store text in <w:t>, <a:t>, <t> and friends.
          const pieces = xml.match(/<(?:w|a|m)?:?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:w|a|m)?:?t>/g);
          if (pieces && pieces.length) {
            parts.push(pieces.map((p) => decodeEntities(p.replace(/<[^>]+>/g, ''))).join(' '));
          } else {
            parts.push(stripHtml(xml));
          }
        } else {
          parts.push(xml);
        }
      } catch (e) { /* skip entry */ }
    }
  }
  return parts.join('\n');
}

/**
 * Extract readable text from one file. Never throws: an unreadable file simply
 * comes back with an empty string and is indexed by metadata alone.
 */
async function extractText(full, ext) {
  let st;
  try { st = fs.statSync(full); } catch (e) { return ''; }
  if (!st.isFile() || st.size === 0) return '';
  if (st.size > MAX_FILE_BYTES) return '';

  const e = String(ext || '').toLowerCase();

  if (TEXT_EXT.has(e)) {
    let buf;
    try { buf = fs.readFileSync(full); } catch (err) { return ''; }
    if (looksBinary(buf)) return '';
    let text = buf.toString('utf8');
    if (e === 'html' || e === 'htm' || e === 'xml') text = stripHtml(text);
    return cleanText(text).slice(0, MAX_TEXT_CHARS);
  }

  if (e === 'pdf') {
    const text = await runTool('pdftotext', ['-layout', '-nopgbrk', full, '-']);
    return cleanText(text).slice(0, MAX_TEXT_CHARS);
  }

  if (e === 'docx') {
    return cleanText(unzipText(full, [/^word\/document\.xml$/i])).slice(0, MAX_TEXT_CHARS);
  }

  if (e === 'xlsx') {
    const shared = unzipText(full, [/^xl\/sharedStrings\.xml$/i]);
    const sheets = unzipText(full, [/^xl\/worksheets\/sheet\d+\.xml$/i]);
    return cleanText([shared, sheets].join('\n')).slice(0, MAX_TEXT_CHARS);
  }

  if (e === 'pptx') {
    return cleanText(unzipText(full, [/^ppt\/slides\/slide\d+\.xml$/i])).slice(0, MAX_TEXT_CHARS);
  }

  if (e === 'doc') {
    let text = await runTool('antiword', [full]);
    if (!cleanText(text)) text = await runTool('catdoc', [full]);
    return cleanText(text).slice(0, MAX_TEXT_CHARS);
  }

  if (e === 'rtf') {
    const text = await runTool('unrtf', ['--text', full]);
    return cleanText(text).slice(0, MAX_TEXT_CHARS);
  }

  return '';
}

/* ------------------------------------------------------------------- walk */

/**
 * Every file under `rel` (the user's root when omitted). Symlinks are skipped
 * so a link planted inside a drive cannot reach the rest of the host.
 */
function walk(userId, rel) {
  const { full: base, rel: clean } = storage.resolveIn(userId, rel || '');
  const out = [];
  const seen = new Set();
  let truncated = false;

  (function visit(dir, prefix) {
    if (out.length >= MAX_FILES) { truncated = true; return; }
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const ent of entries) {
      if (out.length >= MAX_FILES) { truncated = true; return; }
      if (ent.name.startsWith('.')) continue;
      const abs = path.join(dir, ent.name);
      const relPath = prefix ? prefix + '/' + ent.name : ent.name;
      let st;
      try { st = fs.lstatSync(abs); } catch (e) { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { visit(abs, relPath); continue; }
      if (!st.isFile()) continue;
      if (seen.has(relPath)) continue;
      seen.add(relPath);
      out.push({
        rel: relPath,
        name: ent.name,
        ext: path.extname(ent.name).slice(1).toLowerCase(),
        size: st.size,
        modified: st.mtimeMs,
        folder: prefix || '',
        category: storage.categoryOf(ent.name),
      });
    }
  })(base, clean);

  return { files: out, truncated };
}

/* ------------------------------------------------------------------ chunks */

function chunkText(text) {
  const chunks = [];
  const t = String(text || '');
  if (!t) return chunks;
  let start = 0;
  while (start < t.length && chunks.length < MAX_CHUNKS_PER_FILE) {
    let end = Math.min(t.length, start + CHUNK_CHARS);
    if (end < t.length) {
      // Prefer a paragraph or sentence boundary near the end of the window.
      const window = t.slice(start, end);
      const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '));
      if (cut > CHUNK_CHARS * 0.5) end = start + cut + 1;
    }
    const body = t.slice(start, end).trim();
    if (body) chunks.push({ text: body, offset: start });
    if (end >= t.length) break;
    start = Math.max(end - CHUNK_OVERLAP, start + 1);
  }
  return chunks;
}

/* ------------------------------------------------------------------- index */

const INDEX = new Map(); // userId -> { at, files, chunks, truncated, errors }

function fingerprint(userId) {
  try {
    const root = storage.resolveIn(userId, '').full;
    const st = fs.statSync(root);
    return `${st.mtimeMs}:${st.size}`;
  } catch (e) {
    return 'missing';
  }
}

async function buildIndex(userId, opts) {
  const o = opts || {};
  const { files, truncated } = walk(userId, o.path || '');
  const chunks = [];
  const errors = [];
  const indexed = [];

  for (const f of files) {
    let text = '';
    try {
      text = await extractText(storage.resolveIn(userId, f.rel).full, f.ext);
    } catch (e) {
      errors.push({ path: f.rel, error: e.message });
    }
    const meta = {
      ...f,
      chars: text.length,
      readable: !!text,
      tokens: tokenize(f.name + ' ' + (f.folder || '')).slice(0, 20),
    };
    indexed.push(meta);
    if (!text) continue;
    for (const c of chunkText(text)) {
      if (chunks.length >= MAX_CHUNKS) break;
      chunks.push({ path: f.rel, name: f.name, offset: c.offset, text: c.text });
    }
    if (chunks.length >= MAX_CHUNKS) break;
  }

  // Document frequency per term, used to weight rare words higher.
  const df = new Map();
  for (const c of chunks) {
    const seen = new Set(tokenize(c.text));
    for (const w of seen) df.set(w, (df.get(w) || 0) + 1);
  }

  const idx = {
    at: Date.now(),
    files: indexed,
    chunks,
    df,
    truncated,
    errors,
    fingerprint: fingerprint(userId),
  };
  INDEX.set(String(userId), idx);
  return idx;
}

async function getIndex(userId, opts) {
  const o = opts || {};
  const key = String(userId);
  const hit = INDEX.get(key);
  if (hit && !o.force && Date.now() - hit.at < INDEX_TTL_MS && hit.fingerprint === fingerprint(userId)) {
    return hit;
  }
  return buildIndex(userId, o);
}

function idf(df, total, term) {
  const n = df.get(term) || 0;
  return Math.log(1 + (total - n + 0.5) / (n + 0.5));
}

/* ------------------------------------------------------------------ search */

function makeSnippet(text, terms, max) {
  const limit = max || MAX_SNIPPET;
  const lower = text.toLowerCase();
  let at = -1;
  for (const t of terms) {
    const i = lower.indexOf(t);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) at = 0;
  const start = Math.max(0, at - Math.floor(limit / 3));
  let body = text.slice(start, start + limit).replace(/\s+/g, ' ').trim();
  if (start > 0) body = '… ' + body;
  if (start + limit < text.length) body += ' …';
  return body;
}

function scoreChunk(chunk, terms, idx) {
  const tokens = tokenize(chunk.text);
  if (!tokens.length) return 0;
  const counts = new Map();
  for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);
  let score = 0;
  for (const term of terms) {
    const tf = counts.get(term) || 0;
    if (tf) score += (1 + Math.log(tf)) * idf(idx.df, idx.chunks.length, term);
  }
  // Normalise by length so a long appendix does not always win.
  return score / Math.sqrt(tokens.length / 80 + 1);
}

/**
 * Keyword/semantic-lite search over names and contents. Always available.
 * Returns matches grouped by file, best first.
 */
async function search(userId, query, opts) {
  const o = opts || {};
  const q = String(query || '').trim().slice(0, MAX_QUESTION);
  if (!q) throw bad('Type something to search for');
  const idx = await getIndex(userId, { force: o.force });
  const terms = tokenize(q);
  const phrase = q.toLowerCase();

  const byPath = new Map();
  for (const f of idx.files) {
    const nameLower = f.name.toLowerCase();
    let nameScore = 0;
    for (const t of terms) if (nameLower.includes(t)) nameScore += 6;
    if (nameLower.includes(phrase)) nameScore += 10;
    if (nameScore) {
      byPath.set(f.rel, {
        path: f.rel, name: f.name, size: f.size, modified: f.modified,
        category: f.category, readable: f.readable,
        score: nameScore, snippet: '', matchedIn: 'name',
      });
    }
  }

  for (const c of idx.chunks) {
    const s = scoreChunk(c, terms, idx);
    if (s <= 0) continue;
    const prev = byPath.get(c.path);
    if (!prev) {
      byPath.set(c.path, {
        path: c.path, name: c.name, size: (idx.files.find((f) => f.rel === c.path) || {}).size || null,
        modified: (idx.files.find((f) => f.rel === c.path) || {}).modified || null,
        category: storage.categoryOf(c.name), readable: true,
        score: s, snippet: makeSnippet(c.text, terms), matchedIn: 'content',
      });
    } else {
      prev.score += s;
      if (!prev.snippet) { prev.snippet = makeSnippet(c.text, terms); prev.matchedIn = 'name+content'; }
    }
  }

  const results = Array.from(byPath.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(o.limit || 15, MAX_RESULTS));

  bump(userId, 'searches');
  return {
    query: q,
    mode: 'local',
    terms,
    results,
    scanned: { files: idx.files.length, chunks: idx.chunks.length, truncated: idx.truncated },
  };
}

/* --------------------------------------------------------------------- ask */

function retrieve(idx, question, limit) {
  const terms = tokenize(question);
  if (!terms.length) return { terms, picked: [] };
  const scored = idx.chunks
    .map((c) => ({ c, s: scoreChunk(c, terms, idx) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);

  const picked = [];
  const perFile = new Map();
  let chars = 0;
  for (const { c, s } of scored) {
    const used = perFile.get(c.path) || 0;
    if (used >= 3) continue; // keep the context diverse
    if (chars + c.text.length > MAX_CONTEXT_CHARS) break;
    picked.push({ ...c, score: s });
    perFile.set(c.path, used + 1);
    chars += c.text.length;
    if (picked.length >= (limit || MAX_CONTEXT_CHUNKS)) break;
  }
  return { terms, picked };
}

function extractiveAnswer(question, picked) {
  if (!picked.length) {
    return {
      answer: `I could not find anything in your drive about “${question}”.\n\n` +
        'Try a different wording, upload the document first, or connect an AI provider for ' +
        'a more conversational answer.',
      mode: 'local',
    };
  }
  const lines = picked.slice(0, 4).map((c) => `• **${c.name}** — ${makeSnippet(c.text, tokenize(question), 240)}`);
  return {
    answer: `Here is what your drive says about “${question}”:\n\n${lines.join('\n')}\n\n` +
      '_(Local mode: this is a direct extract from your files. Connect an AI provider in the ' +
      'WhatsApp console to get a written answer that reasons across documents.)_',
    mode: 'local',
  };
}

/**
 * Ask a question in plain English. Retrieval is always local; the model only
 * ever sees the excerpts that were selected here.
 */
async function ask(userId, question, opts) {
  const o = opts || {};
  const q = String(question || '').trim().slice(0, MAX_QUESTION);
  if (!q) throw bad('Ask a question first');
  const idx = await getIndex(userId, { force: o.force });
  const { picked } = retrieve(idx, q);

  const sources = picked.map((c) => ({ path: c.path, name: c.name, score: Math.round(c.score * 100) / 100 }));

  if (!waAi.isConfigured(userId)) {
    const local = extractiveAnswer(q, picked);
    bump(userId, 'asks');
    return { ...local, question: q, sources, aiConfigured: false, brand: BRAND.product };
  }

  if (!picked.length) {
    bump(userId, 'asks');
    return {
      answer: 'I searched every readable file in your drive and found nothing relevant to that. ' +
        'Try naming the document, or upload it first.',
      mode: 'ai', question: q, sources: [], aiConfigured: true, brand: BRAND.product,
    };
  }

  const context = picked
    .map((c, i) => `[${i + 1}] ${c.path}\n${c.text}`)
    .join('\n\n---\n\n');

  const messages = [
    {
      role: 'system',
      content: 'You are NK-Brands Drive AI, a careful file assistant built by NtandoKelly-Mods. ' +
        'Answer ONLY from the numbered excerpts from the user\'s own drive. ' +
        'Cite the files you used inline like [1] or [report.pdf]. ' +
        'If the excerpts do not contain the answer, say so plainly and suggest what to upload. ' +
        'Never invent numbers, names, dates or clauses. Be concise and practical. ' +
        'Use short paragraphs or a few bullets; no preamble.',
    },
    { role: 'user', content: `Question: ${q}\n\nExcerpts from my drive:\n\n${context}` },
  ];

  const r = await waAi.chat(userId, messages, { temperature: 0.2, maxTokens: 900 });
  bump(userId, 'asks');
  return {
    answer: r.text,
    mode: 'ai',
    model: r.model,
    question: q,
    sources,
    aiConfigured: true,
    brand: BRAND.product,
  };
}

/* --------------------------------------------------------------- summarize */

function extractiveSummary(text, meta) {
  const sentences = cleanText(text).split(/(?<=[.!?])\s+/).filter((s) => s.length > 30);
  const words = tokenize(text).length;
  const head = sentences.slice(0, 5).join(' ');
  return {
    summary: (head || cleanText(text).slice(0, 600)) +
      `\n\n_(${words.toLocaleString()} words${meta ? `, ${humanBytes(meta.size)}` : ''} — local extract. ` +
      'Connect an AI provider for a written summary.)_',
    mode: 'local',
  };
}

async function summarize(userId, rel, opts) {
  const o = opts || {};
  const target = String(rel || '').trim();
  if (!target) throw bad('Choose a file to summarise');
  const { full } = storage.resolveIn(userId, target);
  let st;
  try { st = fs.statSync(full); } catch (e) { throw bad('File not found', 404); }
  if (!st.isFile()) throw bad('That is a folder — open it and pick a file');

  const ext = path.extname(full).slice(1).toLowerCase();
  const text = await extractText(full, ext);
  const name = path.basename(full);

  if (!text) {
    return {
      path: target, name, mode: 'none', words: 0,
      summary: `**${name}** is a ${ext ? ext.toUpperCase() + ' ' : ''}file of ${humanBytes(st.size)}. ` +
        'There is no readable text inside it (it may be an image, audio, archive or a scanned PDF). ' +
        'Download it to open it, or upload a text version.',
      sources: [{ path: target, name }],
    };
  }

  const words = tokenize(text).length;
  if (!waAi.isConfigured(userId)) {
    bump(userId, 'summaries');
    return { path: target, name, words, ...extractiveSummary(text, st), sources: [{ path: target, name }] };
  }

  const body = text.slice(0, 60_000);
  const messages = [
    {
      role: 'system',
      content: 'You are NK-Brands Drive AI (by NtandoKelly-Mods). Summarise the document for its owner. ' +
        'Return: a one-line TL;DR, then 3-6 key points as bullets, then any action items, dates, ' +
        'amounts or names that matter. Use only what is in the text. If a section is missing, omit it. ' +
        'Markdown, no preamble.',
    },
    { role: 'user', content: `File: ${name}\n\n${body}` },
  ];
  const r = await waAi.chat(userId, messages, { temperature: 0.2, maxTokens: 800 });
  bump(userId, 'summaries');
  return {
    path: target, name, words, summary: r.text, mode: 'ai', model: r.model,
    sources: [{ path: target, name }],
  };
}

/* ---------------------------------------------------------------- organise */

function organizePlan(userId, opts) {
  const o = opts || {};
  const { files } = walk(userId, o.path || '');
  const moves = [];
  const folders = new Set();

  for (const f of files) {
    const targetFolder = FOLDER_FOR[f.category] || FOLDER_FOR.other;
    // Already in a folder named for its type (at any depth)? Leave it alone.
    const parts = f.rel.split('/');
    const parent = parts.slice(0, -1).join('/');
    const parentName = parts.length > 1 ? parts[parts.length - 2] : '';
    if (parentName && parentName.toLowerCase() === targetFolder.toLowerCase()) continue;
    if (f.category === 'other' && parent) continue; // don't churn unknown files already filed

    const to = (parent ? parent + '/' : '') + targetFolder + '/' + f.name;
    if (to === f.rel) continue;
    folders.add((parent ? parent + '/' : '') + targetFolder);
    moves.push({
      from: f.rel,
      to,
      folder: (parent ? parent + '/' : '') + targetFolder,
      reason: `${f.category} file`,
      size: f.size,
    });
  }

  return {
    moves,
    folders: Array.from(folders),
    totalFiles: files.length,
    totalBytes: moves.reduce((n, m) => n + (m.size || 0), 0),
    mode: 'rules',
  };
}

function applyPlan(userId, moves) {
  const list = Array.isArray(moves) ? moves : [];
  if (!list.length) throw bad('Nothing to organise');
  if (list.length > 300) throw bad('Too many moves in one go (300 max)');

  const done = [];
  const skipped = [];
  for (const m of list) {
    try {
      const from = String(m && m.from || '');
      const to = String(m && m.to || '');
      if (!from || !to) throw bad('A move is missing its source or destination');
      const src = storage.resolveIn(userId, from);
      if (src.full === src.base) throw bad('Cannot move your root folder');
      const dst = storage.resolveIn(userId, to);
      if (dst.full === dst.base) throw bad('Cannot move onto your root folder');
      if (!fs.existsSync(src.full)) throw bad('Source no longer exists');
      if (dst.full.startsWith(src.full + path.sep)) throw bad('Cannot move a folder inside itself');
      if (fs.existsSync(dst.full)) throw bad('A file with that name already exists there');
      fs.mkdirSync(path.dirname(dst.full), { recursive: true });
      fs.renameSync(src.full, dst.full);
      done.push({ from, to });
    } catch (e) {
      skipped.push({ from: m && m.from, to: m && m.to, error: e.message });
    }
  }

  INDEX.delete(String(userId));
  bump(userId, 'organizes');
  return { ok: true, moved: done.length, done, skipped };
}

/* ---------------------------------------------------------------- insights */

function sha1File(full) {
  return new Promise((resolve) => {
    try {
      const h = crypto.createHash('sha1');
      const s = fs.createReadStream(full);
      s.on('data', (d) => h.update(d));
      s.on('end', () => resolve(h.digest('hex')));
      s.on('error', () => resolve(null));
    } catch (e) { resolve(null); }
  });
}

async function insights(userId) {
  const { files, truncated } = walk(userId, '');
  const now = Date.now();
  const STALE = 180 * 86400000;

  // Duplicates: hash files up to 50 MB, grouped by size first to save work.
  const bySize = new Map();
  for (const f of files) {
    if (!f.size || f.size > 50 * 1024 * 1024) continue;
    if (!bySize.has(f.size)) bySize.set(f.size, []);
    bySize.get(f.size).push(f);
  }
  const duplicates = [];
  for (const group of bySize.values()) {
    if (group.length < 2) continue;
    const hashes = new Map();
    for (const f of group) {
      const h = await sha1File(storage.resolveIn(userId, f.rel).full);
      if (!h) continue;
      if (!hashes.has(h)) hashes.set(h, []);
      hashes.get(h).push(f);
    }
    for (const same of hashes.values()) {
      if (same.length > 1) {
        duplicates.push({
          hash: same[0].rel,
          size: same[0].size,
          files: same.map((f) => f.rel),
          wasted: same[0].size * (same.length - 1),
        });
      }
    }
  }
  duplicates.sort((a, b) => b.wasted - a.wasted);

  const largest = files.slice().sort((a, b) => b.size - a.size).slice(0, 10)
    .map((f) => ({ path: f.rel, size: f.size, modified: f.modified }));

  const stale = files.filter((f) => now - f.modified > STALE)
    .sort((a, b) => a.modified - b.modified).slice(0, 10)
    .map((f) => ({ path: f.rel, size: f.size, modified: f.modified }));

  const emptyFolders = [];
  (function visit(dir, prefix) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
      const abs = path.join(dir, ent.name);
      const rel = prefix ? prefix + '/' + ent.name : ent.name;
      let kids = [];
      try { kids = fs.readdirSync(abs); } catch (e) { kids = []; }
      if (!kids.length) emptyFolders.push(rel);
      else visit(abs, rel);
    }
  })(storage.resolveIn(userId, '').full, '');

  const wasted = duplicates.reduce((n, d) => n + d.wasted, 0);
  const suggestions = [];
  if (duplicates.length) suggestions.push(`Delete ${duplicates.length} duplicate set${duplicates.length > 1 ? 's' : ''} to free ${humanBytes(wasted)}.`);
  if (emptyFolders.length) suggestions.push(`Remove ${emptyFolders.length} empty folder${emptyFolders.length > 1 ? 's' : ''}.`);
  if (stale.length) suggestions.push(`${stale.length} file${stale.length > 1 ? 's have' : ' has'} not been touched in 6 months — archive or delete them.`);
  if (!suggestions.length) suggestions.push('Your drive looks tidy. Nothing urgent to clean up.');

  return {
    files: files.length,
    truncated,
    duplicates,
    largest,
    stale,
    emptyFolders: emptyFolders.slice(0, 20),
    wastedBytes: wasted,
    suggestions,
    brand: BRAND.product,
  };
}

/* ------------------------------------------------------------------ status */

function usageStore(create) {
  const d = db.data;
  if (!d.driveAi || typeof d.driveAi !== 'object') {
    if (!create) return {};
    d.driveAi = {};
  }
  return d.driveAi;
}

function bump(userId, field) {
  try {
    const s = usageStore(true);
    const key = String(userId);
    if (!s[key]) s[key] = { asks: 0, searches: 0, summaries: 0, organizes: 0 };
    s[key][field] = (s[key][field] || 0) + 1;
    s[key].lastAt = Date.now();
    db.save();
  } catch (e) { /* usage is best-effort */ }
}

async function status(userId, opts) {
  const idx = await getIndex(userId, opts);
  const s = usageStore(false)[String(userId)] || {};
  const readable = idx.files.filter((f) => f.readable).length;
  return {
    brand: BRAND,
    aiConfigured: waAi.isConfigured(userId),
    indexed: {
      files: idx.files.length,
      readable,
      chunks: idx.chunks.length,
      truncated: idx.truncated,
      at: idx.at,
      errors: idx.errors.length,
    },
    usage: { asks: s.asks || 0, searches: s.searches || 0, summaries: s.summaries || 0, organizes: s.organizes || 0 },
    limits: { maxFiles: MAX_FILES, maxChunkChars: CHUNK_CHARS, maxQuestion: MAX_QUESTION },
    capabilities: [
      'Ask questions across every readable file',
      'Search inside documents, not just names',
      'Summarise a file in one click',
      'Tidy loose files into folders',
      'Find duplicates, stale files and wasted space',
    ],
  };
}

async function reindex(userId) {
  const idx = await buildIndex(userId, {});
  return { ok: true, files: idx.files.length, chunks: idx.chunks.length, at: idx.at };
}

module.exports = {
  BRAND,
  status, reindex,
  search, ask, summarize,
  organizePlan, applyPlan, insights,
  extractText, walk, chunkText, tokenize,
  humanBytes, MAX_QUESTION,
};
