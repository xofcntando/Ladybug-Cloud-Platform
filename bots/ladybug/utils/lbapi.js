/**
 * Ladybug API client (https://lbapi.ntando.bbroot.com)
 *
 * One small zero-dependency client for the owner's API site:
 *   - API key from config.ladybugApiKey (or env LADYBUG_API_KEY)
 *   - 5 minute response cache + in-flight dedupe for GET requests
 *   - hard timeout so a slow endpoint never hangs a command
 */
const http = require('http');
const https = require('https');
const config = require('../config');

const BASE = String(config.ladybugApiUrl || process.env.LADYBUG_API_URL || 'https://lbapi.ntando.bbroot.com').replace(/\/+$/, '');
const KEY = String(process.env.LADYBUG_API_KEY || config.ladybugApiKey || '').trim();

const CACHE_TTL = 5 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map();
const inflight = new Map();
const stats = { hits: 0, misses: 0, dedupes: 0, errors: 0 };

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) { cache.delete(key); return null; }
  cache.delete(key); cache.set(key, hit);
  return hit.value;
}
function cacheSet(key, value) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { value, exp: Date.now() + CACHE_TTL });
}

function request(urlStr, { method = 'GET', headers = {}, body = null, timeoutMs = 20000, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch (e) { return reject(new Error('bad url')); }
    const lib = u.protocol === 'https:' ? https : http;
    const payload = body == null ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const req = lib.request(u, {
      method,
      headers: {
        'accept': 'application/json',
        'user-agent': 'LadybugMini/1.1 (+lbapi)',
        ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
      const parts = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 6 * 1024 * 1024) { req.destroy(new Error('response too large')); } else parts.push(c); });
      res.on('end', () => {
        const buf = Buffer.concat(parts);
        resolve({ status: res.statusCode, headers: res.headers, buffer: buf, text: binary ? '' : buf.toString('utf8') });
      });
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('request timed out')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function parseBody(text) {
  try { return JSON.parse(text); } catch (_) { return null; }
}

function friendlyError(status, text) {
  if (status === 401 || status === 403) return 'API key rejected — check LADYBUG_API_KEY in config.';
  if (status === 429) return 'Rate limit reached on the Ladybug API — try again shortly.';
  if (status === 502 || status === 503 || status === 504) return 'Ladybug API is restarting (HTTP ' + status + ') — try again in a moment.';
  const data = parseBody(text);
  const detail = data && (data.detail || data.error || data.message);
  return 'Ladybug API error (HTTP ' + status + ')' + (detail ? ': ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 160) : '');
}

async function call(path, { method = 'GET', params = {}, body = null, timeoutMs = 20000, cache: useCache = method === 'GET' } = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    qs.set(k, String(v));
  }
  const url = BASE + path + (qs.toString() ? '?' + qs.toString() : '');
  const cacheKey = method === 'GET' ? url : null;
  if (useCache && cacheKey) {
    const hit = cacheGet(cacheKey);
    if (hit) { stats.hits++; return hit; }
    const running = inflight.get(cacheKey);
    if (running) { stats.dedupes++; return running; }
  }
  stats.misses++;
  const headers = {};
  if (KEY) headers['X-API-Key'] = KEY;
  const job = (async () => {
    const res = await request(url, { method, headers, body, timeoutMs });
    if (res.status < 200 || res.status >= 300) {
      stats.errors++;
      const err = new Error(friendlyError(res.status, res.text));
      err.status = res.status;
      throw err;
    }
    const data = parseBody(res.text);
    if (data === null) throw new Error('Ladybug API returned a non-JSON response');
    if (useCache && cacheKey) cacheSet(cacheKey, data);
    return data;
  })();
  if (useCache && cacheKey) {
    inflight.set(cacheKey, job);
    job.finally(() => inflight.delete(cacheKey)).catch(() => {});
  }
  return job;
}

/** Request a binary endpoint (audio/image) and return { buffer, contentType } or throw. */
async function callBinary(path, { method = 'POST', params = {}, body = null, timeoutMs = 45000 } = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) { if (v !== undefined && v !== null && v !== '') qs.set(k, String(v)); }
  const url = BASE + path + (qs.toString() ? '?' + qs.toString() : '');
  const headers = {};
  if (KEY) headers['X-API-Key'] = KEY;
  const res = await request(url, { method, headers, body, timeoutMs, binary: true });
  const ct = String(res.headers['content-type'] || '');
  if (res.status < 200 || res.status >= 300) { stats.errors++; throw new Error(friendlyError(res.status, res.buffer.toString('utf8'))); }
  if (/json/i.test(ct)) {
    let data = null;
    try { data = JSON.parse(res.buffer.toString('utf8')); } catch (_) {}
    return { json: data, contentType: ct, buffer: null };
  }
  return { json: null, contentType: ct || 'application/octet-stream', buffer: res.buffer };
}

/** Recursively find the first usable media URL in any API response shape. */
function findUrl(obj, prefer = []) {
  const found = [];
  const seen = new Set();
  const walk = (v, key, depth) => {
    if (depth > 6 || v == null) return;
    if (typeof v === 'string') {
      if (/^https?:\/\//i.test(v) && !/\.(jpe?g|png|webp|gif)(\?|$)/i.test(v)) found.push({ key: String(key || ''), url: v });
      return;
    }
    if (Array.isArray(v)) { for (const x of v.slice(0, 20)) walk(x, key, depth + 1); return; }
    if (typeof v === 'object') {
      if (seen.has(v)) return; seen.add(v);
      for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
    }
  };
  walk(obj, '', 0);
  if (!found.length) return null;
  for (const p of prefer) {
    const hit = found.find((f) => p.test(f.key) || p.test(f.url));
    if (hit) return hit.url;
  }
  return found[0].url;
}

function pickText(obj, keys) {
  for (const k of keys) {
    const v = k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), obj);
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

const api = {
  BASE, KEY: KEY ? 'set' : 'missing', stats,
  call, findUrl, pickText, request,
  health: () => call('/health', { timeoutMs: 8000, cache: false }),
  status: () => call('/v1/account/usage', { timeoutMs: 10000, cache: false }).catch(() => null),
  search: (query, limit = 5) => call('/v1/yt/search', { params: { query, limit }, timeoutMs: 15000 }),
  transcript: (url) => call('/v1/yt/transcript', { params: { url, format: 'text' }, timeoutMs: 25000 }),
  play: (query, type = 'audio', quality = 360) => call('/v1/yt/play', { params: { query, type, quality }, timeoutMs: 30000 }),
  universalDownload: async (url, type = 'auto') => {
    // The media pipeline is busy sometimes (503 "Download queue is full") or slow on a
    // cold yt-dlp run. Retry with backoff and fall back to the v1 media endpoint, which
    // reports the same queue and takes explicit audio/video types.
    const audio = /^(mp3|audio|m4a)$/i.test(String(type));
    const attempts = [
      { path: '/api/download', params: { url, type }, timeoutMs: 60000 },
      { path: '/api/download', params: { url, type }, timeoutMs: 90000 },
      { path: '/v1/media/download', params: { url, type: audio ? 'audio' : 'video', quality: audio ? 192 : 720 }, timeoutMs: 120000 },
    ];
    let lastErr = null;
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i];
      try {
        return await call(a.path, { params: a.params, timeoutMs: a.timeoutMs, cache: false });
      } catch (e) {
        lastErr = e;
        const busy = e && (e.status === 503 || e.status === 429 || /queue is full|timed out/i.test(e.message || ''));
        if (!busy && e && e.status && e.status >= 400 && e.status < 500) throw e;
        if (i < attempts.length - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
      }
    }
    throw lastErr || new Error('Ladybug API download failed');
  },
  ytAudio: (query) => call('/api/download/ytaudio', { params: { query }, timeoutMs: 30000 }),
  ytVideo: (query, format = '720') => call('/api/download/ytmp4', { params: { query, format }, timeoutMs: 30000 }),
  ask: (q, system) => call('/v1/ai/ask', { params: { q, system }, timeoutMs: 30000, cache: false }),
  image: (prompt, size) => call('/v1/ai/image', { method: 'POST', body: { prompt, ...(size ? { size } : {}) }, timeoutMs: 45000, cache: false }),
  tts: (text, voice) => call('/v1/ai/tts', { method: 'POST', body: { text, ...(voice ? { voice } : {}) }, timeoutMs: 30000, cache: false }),
  ttsBinary: (text, voice) => callBinary('/v1/ai/tts', { method: 'POST', body: { text, ...(voice ? { voice } : {}) }, timeoutMs: 45000 }),
  imageBinary: (prompt, size) => callBinary('/v1/ai/image', { method: 'POST', body: { prompt, ...(size ? { size } : {}) }, timeoutMs: 60000 }),
  callBinary,
  lyrics: (query) => call('/v1/lyrics', { params: { query }, timeoutMs: 20000 }),
};

module.exports = api;
