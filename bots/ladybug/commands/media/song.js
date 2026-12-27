/**
 * Song Downloader - Download audio from YouTube
 * Optimized for Ladybug API (https://lbapi.ntando.bbroot.com)
 * Fixed for Ladybug-Mini WhatsApp Bot
 */

const yts = require('yt-search');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const APIs = require('../../utils/api');
const { toAudio, toPTT } = require('../../utils/converter');
const { ytdlpAudio } = require('../../utils/ytdlp');
const config = require('../../config');
const guard = require('../../utils/dlGuard');
const theme = require('../../utils/ladybugTheme');
const progress = require('../../utils/dlProgress');

// Buttons removed: all prompts are plain text.

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const YT_API = String(config.mediaApiUrl || config.ladybugApiUrl || 'https://lbapi.ntando.bbroot.com').replace(/\/$/, '');
const YT_API_KEY = config.mediaApiKey || config.ladybugApiKey || 'nzN64y+bq1bd/QwnMLOxxQDgG5AL78ul82qg4tPI1lk=';
const PRINCE_API = String(config.princeApiUrl || 'https://api.princetechn.com').replace(/\/$/, '');
const PRINCE_API_KEY = config.princeApiKey || 'prince';
const HECTOR_API = 'https://yt-dl.officialhectormanuel.workers.dev';
const LB_API = String(process.env.LB_API_URL || config.lbApiUrl || 'https://lbapi.ntando.bbroot.com').replace(/\/$/, '');
const LB_KEY = String(process.env.LB_API_KEY || config.lbApiKey || '').trim();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function pickUrl(result) {
  if (!result) return null;
  const url =
    result.download ||
    result.dl_url ||
    result.dl ||
    result.audio ||
    result.download_url ||
    result.downloadUrl ||
    result.file?.download_url ||
    result.result?.download ||
    result.result?.dl_url;
  return url && /^https?:\/\//i.test(url) ? url : null;
}

function isIpLockedCdn(url) {
  return /googlevideo\.com|youtube\.com\/videoplayback/i.test(String(url || ''));
}

function extractYouTubeId(input) {
  const text = String(input || '').trim();
  const patterns = [
    /(?:youtube\.com\/(?:watch\\?.*?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i,
    /^([a-zA-Z0-9_-]{11})$/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

function toYouTubeWatchUrl(input) {
  const id = extractYouTubeId(input);
  return id ? `https://youtu.be/${id}` : String(input || '').trim();
}

/**
 * Search YouTube using yt-search with fallback to Ladybug API ytsearch
 * (Prevents 429 IP bans on Render/hosting servers)
 */
async function resolveVideoInfo(text) {
  const isDirectUrl = text.includes('youtube.com') || text.includes('youtu.be');
  if (isDirectUrl) {
    const videoId = extractYouTubeId(text);
    if (videoId) {
      try {
        const info = await yts({ videoId });
        if (info?.videoId || info?.url) {
          return {
            url: info.url || `https://www.youtube.com/watch?v=${videoId}`,
            title: info.title || 'YouTube Audio',
            thumbnail: info.thumbnail || info.image || null,
            timestamp: info.timestamp || info.duration?.timestamp || '—',
          };
        }
      } catch (err) {
        console.log('[song] yts videoId lookup failed:', err?.message || err);
      }
    }
    return {
      url: text.trim(),
      title: 'YouTube Audio',
      thumbnail: null,
      timestamp: '—',
    };
  }

  // 1. Try local yt-search
  try {
    const search = await yts(text);
    if (search?.videos?.length) {
      return search.videos[0];
    }
  } catch (err) {
    console.log('[song] local yt-search failed, trying Ladybug API search...', err.message);
  }

  // 2. Fallback to Ladybug API /api/download/ytsearch (Server-side search)
  try {
    const res = await axios.get(`${YT_API}/api/download/ytsearch`, {
      params: { query: text, limit: 5 },
      headers: {
        'X-API-Key': YT_API_KEY,
        'User-Agent': UA,
        Accept: 'application/json',
      },
      timeout: 30000,
      validateStatus: () => true,
    });
    const results = res.data?.result?.results || res.data?.results || [];
    if (results.length > 0) {
      const top = results[0];
      return {
        url: top.url,
        title: top.title,
        thumbnail: top.thumbnail || null,
        timestamp: top.duration || '—',
      };
    }
  } catch (apiSearchErr) {
    console.log('[song] Ladybug API search failed:', apiSearchErr.message);
  }

  return null;
}

/**
 * Primary Downloader: Ladybug API (Supports /api/ytmp3, /api/download/ytaudio, /v1/media/ytmp3)
 * CRITICAL FIX: Sends 'X-API-Key' in headers so '+' in base64 key is NEVER decoded into spaces!
 */
async function ladybugSongDownload(url, title = '', attempts = 3) {
  let lastError;
  let sawBusy = false;
  let busyRes = null;
  const cacheKey = `audio:${toYouTubeWatchUrl(url)}`;
  const cached = guard.cacheGet(cacheKey);
  if (cached) return cached;
  const headers = {
    'X-API-Key': YT_API_KEY,
    'User-Agent': UA,
    Accept: 'application/json, text/plain, */*',
  };

  const endpoints = [
    // Our own Ladybug API first: one call, one file, no third-party mirror.
    {
      base: LB_API,
      key: LB_KEY,
      path: '/v1/media/download',
      params: { url, type: 'audio', audio_format: 'mp3', quality: 720 },
      extract: (data) => ({
        download: data?.file?.download_url || data?.download || data?.url,
        title: data?.title,
        thumbnail: data?.thumbnail,
      }),
    },
    {
      path: '/api/ytmp3',
      params: { url },
      extract: (data) => data,
    },
    {
      path: '/api/download/ytaudio',
      params: { url, format: '128kbps' },
      extract: (data) => data.result || data,
    },
    {
      path: '/v1/media/ytmp3',
      params: { url, kbps: 128 },
      extract: (data) => ({
        download: data?.file?.download_url || (data?.file?.id ? `${YT_API}/dl/${data.file.id}` : null),
        title: data?.title,
        thumbnail: data?.thumbnail,
      }),
    },
  ];

  for (let attempt = 1; attempt <= attempts; attempt++) {
    sawBusy = false;
    for (const ep of endpoints) {
      try {
        console.log(`[song] Requesting Ladybug endpoint ${ep.path} (attempt ${attempt})...`);
        const base = ep.base || YT_API;
        const key = ep.key || YT_API_KEY;
        const res = await axios.get(`${base}${ep.path}`, {
          params: { ...ep.params, apikey: encodeURIComponent(key) },
          timeout: 120000,
          validateStatus: () => true,
          headers: { ...headers, 'X-API-Key': key },
        });
        const { data, status } = res;

        if (status === 503) {
          sawBusy = true;
          busyRes = res;
          console.log(`[song] ${ep.path} queue busy (503)`);
          break; // same server queue for every endpoint: wait and retry instead

        }

        if (status >= 400 || (data && data.success === false)) {
          const msg = data?.detail || data?.error || data?.message || `HTTP ${status}`;
          console.log(`[song] ${ep.path} returned status ${status}: ${msg}`);
          continue;
        }

        const extracted = ep.extract(data);
        const download = pickUrl(extracted) || pickUrl(data);
        if (download) {
          console.log(`[song] Successfully received download URL from ${ep.path}`);
          const out = {
            download,
            title: extracted?.title || data?.title || title,
            thumbnail: extracted?.thumbnail || data?.thumbnail || null,
          };
          guard.cacheSet(cacheKey, out);
          return out;
        }
      } catch (err) {
        lastError = err;
        console.log(`[song] ${ep.path} attempt error:`, err.message);
      }
    }
    if (attempt < attempts) await sleep(sawBusy ? guard.retryDelayMs(busyRes) : 1200 * attempt);
  }
  if (sawBusy) {
    const e = new Error('busy');
    e.busy = true;
    throw e;
  }
  throw lastError || new Error('Ladybug API audio endpoints failed');
}

/**
 * Fallback Downloader: Prince API
 */
async function princeSongDownload(url, attempts = 2) {
  const watchUrl = toYouTubeWatchUrl(url);
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const endpoint = new URL('/api/download/ytmp3', PRINCE_API);
      endpoint.searchParams.set('apikey', PRINCE_API_KEY);
      endpoint.searchParams.set('url', watchUrl);
      const { data, status } = await axios.get(endpoint.toString(), {
        timeout: 60000,
        validateStatus: () => true,
        headers: { Accept: 'application/json', 'User-Agent': UA },
      });
      if (status >= 400 || data?.success === false) {
        throw new Error(data?.message || data?.error || `Prince API HTTP ${status}`);
      }
      const result = data?.result || data;
      const download = result?.downloadUrl || pickUrl(result);
      if (!download) throw new Error('Prince API returned no download URL');
      return {
        download,
        title: result?.title,
        thumbnail: result?.thumbnail || null,
      };
    } catch (err) {
      lastError = err;
      if (attempt < attempts) await sleep(1200 * attempt);
    }
  }
  throw lastError || new Error('Prince API failed');
}

/**
 * Fallback Downloader: Hector API
 */
async function hectorSongDownload(url, attempts = 2) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const { data, status } = await axios.get(HECTOR_API, {
        params: { url },
        timeout: 60000,
        validateStatus: () => true,
        headers: { Accept: 'application/json', 'User-Agent': UA },
      });
      if (status >= 400 || data?.status === false) {
        throw new Error(data?.message || data?.error || `Hector API HTTP ${status}`);
      }
      const download = data?.audio;
      if (!download || !/^https?:\/\//i.test(download)) {
        throw new Error('Hector API returned no audio URL');
      }
      return {
        download,
        title: data?.title,
        thumbnail: data?.thumbnail || null,
      };
    } catch (err) {
      lastError = err;
      if (attempt < attempts) await sleep(1200 * attempt);
    }
  }
  throw lastError || new Error('Hector API failed');
}

/**
 * Buffer fetcher with stream/decompress support
 */
async function fetchAudioBuffer(audioUrl, headers, attempts = 2) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const audioResponse = await axios.get(audioUrl, {
        responseType: 'arraybuffer',
        timeout: 30000,
        signal: AbortSignal.timeout(70000), // hard cap: a trickling download can no longer hang forever
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        decompress: true,
        validateStatus: (s) => s >= 200 && s < 400,
        headers,
      });
      const buf = Buffer.from(audioResponse.data);
      if (buf.length > 0) return buf;
      throw new Error('Empty audio buffer');
    } catch (err) {
      lastError = err;
      const status = err.response?.status;
      if (status === 403 || status === 451) throw err;
      console.log(`[song] file fetch attempt ${attempt}/${attempts}:`, status || err.code || err.message);
      if (attempt < attempts) await sleep(1200 * attempt);
    }
  }
  throw lastError || new Error('Failed to fetch audio file');
}

function detectAudioFormat(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.toString('ascii', 4, 8) === 'ftyp') return { name: 'M4A/MP4', ext: 'm4a' };
  if (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
    return { name: 'MP3', ext: 'mp3' };
  }
  if (buf.toString('ascii', 0, 4) === 'OggS') return { name: 'OGG/Opus', ext: 'ogg' };
  if (buf.toString('ascii', 0, 4) === 'RIFF') return { name: 'WAV', ext: 'wav' };
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return { name: 'WebM', ext: 'webm' };
  return null;
}

async function sendSuggestions(sock, chatId, msg, video) {
  try {
    const title = String(video?.title || '').trim();
    if (!title || /^YouTube Audio$/i.test(title)) return;
    const search = await Promise.race([
      yts(title),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
    ]);
    const currentId = extractYouTubeId(video.url || '') || video.videoId;
    const picks = (search?.videos || [])
      .filter((v) => v.videoId !== currentId && v.title && v.title !== title)
      .slice(0, 3);
    if (!picks.length) return;
    const lines = picks.map((v, i) => `${i + 1}. ${v.title}${v.timestamp ? ` (${v.timestamp})` : ''}\n   .song ${v.title.slice(0, 60)}`);
    await sock.sendMessage(chatId, { text: [theme.header('More Like This'), ...lines.map((l) => theme.line(l)), theme.footer()].join('\n') }, { quoted: msg });
  } catch (e) {
    console.log('[song] suggestions skipped:', e.message);
  }
}

const pendingPicks = new Map(); // "chat:sender" -> { video, at }
const PICK_TTL_MS = 10 * 60 * 1000;

async function sendPickButtons(sock, chatId, msg, caption, thumbnail) {
  // Plain text only: no buttons. The user replies with .song audio|doc|voice <name>.
  const text = `${caption}\n\n*Choose how to receive it:*\n1. 🎵 Audio — \`.song audio <name>\`\n2. 📄 Document — \`.song doc <name>\`\n3. 🎤 Voice note — \`.song voice <name>\``;
  try {
    if (thumbnail && /^https?:\/\//i.test(thumbnail)) await sock.sendMessage(chatId, { image: { url: thumbnail }, caption: text }, { quoted: msg });
    else await sock.sendMessage(chatId, { text }, { quoted: msg });
    return true;
  } catch (e) {
    console.log('[song] pick text failed:', e.message);
    return false;
  }
}

/** Send the audio, falling back to a document if WhatsApp rejects the audio payload. */
async function sendAudioSafe(sock, chatId, msg, buffer, mimetype, fileName) {
  const attempts = [
    { audio: buffer, mimetype, fileName, ptt: false },
    { document: buffer, mimetype, fileName },
  ];
  let lastErr;
  for (const payload of attempts) {
    try {
      return await sock.sendMessage(chatId, payload, { quoted: msg });
    } catch (e) {
      lastErr = e;
      console.log('[song] send failed, retrying as document:', e.message);
    }
  }
  throw lastErr;
}

module.exports = {
  name: 'song',
  aliases: ['music', 'yta', 'mp3', 'songdl'],
  category: 'media',
  description: 'Download audio from YouTube',
  usage: '.song <name or link>  |  .song doc <name>  |  .song voice <name>',

  async execute(sock, msg, args, extra = {}) {
    const chatId = msg.key.remoteJid;
    const lockKey = `song:${chatId}:${extra.sender || msg.key.participant || chatId}`;
    if (!guard.acquire(lockKey)) {
      return sock.sendMessage(chatId, { text: '⏳ You already have a download running. Please wait for it to finish.' }, { quoted: msg });
    }
    try {
      return await this.run(sock, msg, args, extra);
    } finally {
      guard.release(lockKey);
    }
  },

  async run(sock, msg, args, extra = {}) {
    let dl = progress.noop(); // live download notifications (status message, reaction, presence)
    try {
      const chatId = msg.key.remoteJid;
      const pickKey = `${chatId}:${extra.sender || msg.key.participant || chatId}`;
      const MODES = { audio: 'audio', doc: 'document', document: 'document', file: 'document', voice: 'voice', ptt: 'voice', vn: 'voice' };

      let mode = null;
      let video = null;
      let rest = [...args];

      // `.mp3 <name>` means "give me the file", so it defaults to a document.
      try {
        const body = (msg.message?.conversation || msg.message?.extendedTextMessage?.text || '').trim();
        const invoked = body.replace(/^[^\w]+/, '').split(/\s+/)[0].toLowerCase();
        if (invoked === 'mp3') mode = 'document';
      } catch (_) {}

      if (rest[0] === '__pick') {
        // Button tap: .song __pick <audio|document|voice>
        mode = MODES[String(rest[1] || '').toLowerCase()] || 'audio';
        const pending = pendingPicks.get(pickKey);
        if (!pending || Date.now() - pending.at > PICK_TTL_MS) {
          return await sock.sendMessage(chatId, { text: 'That song request expired. Send .song <name> again.' }, { quoted: msg });
        }
        pendingPicks.delete(pickKey);
        video = pending.video;
        dl = progress.start(sock, msg, { kind: 'audio', query: video.title });
        dl.found({ title: video.title, duration: video.timestamp });
      } else {
        if (MODES[String(rest[0] || '').toLowerCase()] && rest.length > 1) {
          mode = MODES[String(rest.shift()).toLowerCase()];
        }
        const text = rest.join(' ').trim();

        if (!text) {
          return await sock.sendMessage(
            chatId,
            { text: 'Usage: .song <song name or YouTube link>\nOptional: .song doc <name> or .song voice <name>' },
            { quoted: msg }
          );
        }

        // Step 1: Resolve song information (the user sees a live status message from here on)
        dl = progress.start(sock, msg, { kind: 'audio', query: text });
        video = await resolveVideoInfo(text);
        if (!video?.url) {
          if (dl.enabled) { await dl.fail('No results found on YouTube'); return; }
          return await sock.sendMessage(chatId, { text: '❌ No results found on YouTube.' }, { quoted: msg });
        }
        dl.found({ title: video.title, duration: video.timestamp });

        const caption = [
          theme.header('Song Found'),
          theme.line('\u{1F3B5} *' + (video.title || 'YouTube Audio') + '*'),
          theme.divider(),
          theme.row(theme.ICON.clock, 'Duration', video.timestamp || '-'),
          theme.row(theme.ICON.tag, 'Mode', mode === 'document' ? 'MP3 file' : mode === 'voice' ? 'Voice note' : 'Audio'),
          theme.footer(),
        ].join('\n');
        const hasThumb = video.thumbnail && /^https?:\/\//i.test(video.thumbnail);

        if (!mode) {
          // Default: download immediately as audio. Never block the download on an
          // interactive button tap (WhatsApp clients drop quick_reply taps often
          // enough that the bot looked like it "never downloads songs").
          mode = 'audio';
          if (extra.simple) {
            // .play: no preview card, just deliver the audio.
          } else if (hasThumb) {
            await sock.sendMessage(chatId, { image: { url: video.thumbnail }, caption }, { quoted: msg });
          } else {
            await sock.sendMessage(chatId, { text: caption }, { quoted: msg });
          }
        } else if (hasThumb) {
          await sock.sendMessage(chatId, { image: { url: video.thumbnail }, caption }, { quoted: msg });
        } else {
          await sock.sendMessage(chatId, { text: caption }, { quoted: msg });
        }
      }

      mode = mode || 'audio';

      let audioData;
      let audioBuffer;
      let downloadSuccess = false;

      // Prioritize working Ladybug API routes first!
      const apiMethods = [
        { name: 'Ladybug API', method: () => ladybugSongDownload(video.url, video.title) },
        { name: 'EliteProTech (Ladybug)', method: () => APIs.getEliteProTechDownloadByUrl(video.url) },
        { name: 'Yupra (Ladybug)', method: () => APIs.getYupraDownloadByUrl(video.url) },
        { name: 'Prince API', method: () => princeSongDownload(video.url) },
        { name: 'Hector API', method: () => hectorSongDownload(video.url) },
      ];

      let serverBusy = false;
      for (let apiIndex = 0; apiIndex < apiMethods.length; apiIndex += 1) {
        const apiMethod = apiMethods[apiIndex];
        if (serverBusy && apiMethod.name.includes('(Ladybug)')) continue; // same busy server
        dl.downloading({ server: apiIndex + 1, of: apiMethods.length });
        try {
          audioData = await apiMethod.method();
          const audioUrl = pickUrl(audioData);
          if (!audioUrl) {
            console.log(`${apiMethod.name} returned no download URL, trying next...`);
            continue;
          }

          if (isIpLockedCdn(audioUrl)) {
            console.log(`${apiMethod.name} gave IP-locked CDN URL, trying next...`);
            continue;
          }

          const downloadHeaders = {
            'User-Agent': UA,
            Accept: '*/*',
            'Accept-Encoding': 'identity',
          };
          if (audioData.referer) downloadHeaders.Referer = audioData.referer;

          try {
            audioBuffer = await fetchAudioBuffer(audioUrl, downloadHeaders);
            if (audioBuffer?.length) {
              const detected = detectAudioFormat(audioBuffer);
              if (!detected) {
                const head = audioBuffer.slice(0, 60).toString('utf8').replace(/\s+/g, ' ');
                console.log(`${apiMethod.name} returned non-audio (${audioBuffer.length} bytes): ${head}`);
                audioBuffer = null;
                continue;
              }
              downloadSuccess = true;
              console.log(`[song] OK via ${apiMethod.name} (${audioBuffer.length} bytes, format: ${detected.name})`);
              break;
            }
          } catch (downloadErr) {
            console.log(`Download failed from ${apiMethod.name}:`, downloadErr.message);
            continue;
          }
        } catch (apiErr) {
          if (apiErr.busy) serverBusy = true;
          console.log(`${apiMethod.name} API error:`, apiErr.message);
          continue;
        }
      }

      // Local yt-dlp fallback if configured
      if (!downloadSuccess || !audioBuffer) {
        try {
          console.log('[song] HTTP APIs failed, trying local yt-dlp...');
          const local = await ytdlpAudio(video.url);
          if (local?.buffer?.length) {
            audioBuffer = local.buffer;
            downloadSuccess = true;
          }
        } catch (ytdlpErr) {
          console.log('[song] yt-dlp fallback failed:', ytdlpErr.message);
        }
      }

      if (!downloadSuccess || !audioBuffer) {
        const e = new Error(serverBusy ? 'busy' : 'All download sources failed. Please check connection to Ladybug API.');
        e.busy = serverBusy;
        throw e;
      }

      const formatInfo = detectAudioFormat(audioBuffer) || { name: 'MP3', ext: 'mp3' };
      let finalBuffer = audioBuffer;
      let finalMimetype = 'audio/mpeg';
      let finalExtension = 'mp3';

      if (formatInfo.ext !== 'mp3') {
        dl.converting();
        try {
          finalBuffer = await toAudio(audioBuffer, formatInfo.ext);
          if (!finalBuffer || finalBuffer.length === 0) {
            finalBuffer = audioBuffer; // Fallback to raw buffer
          }
        } catch (convErr) {
          console.log('[song] Audio conversion skipped, sending original format:', convErr.message);
          finalBuffer = audioBuffer;
          finalMimetype = formatInfo.ext === 'm4a' ? 'audio/mp4' : 'audio/mpeg';
          finalExtension = formatInfo.ext;
        }
      }

      const safeTitle = (audioData?.title || video?.title || 'song').replace(/[^\w\s-]/g, '').trim() || 'song';

      dl.sending({ bytes: finalBuffer.length });

      // Send in the format the user picked
      if (mode === 'document') {
        await sock.sendMessage(
          chatId,
          {
            document: finalBuffer,
            mimetype: finalMimetype,
            fileName: `${safeTitle}.${finalExtension}`,
            caption: [
              theme.header('Song Ready'),
              theme.line('\u{1F3B5} *' + safeTitle + '*'),
              theme.divider(),
              theme.row(theme.ICON.disk, 'File', `${safeTitle}.${finalExtension}`),
              theme.row(theme.ICON.tag, 'Type', 'MP3 document'),
              theme.row(theme.ICON.bug, 'Source', 'Ladybug API'),
              theme.footer(),
            ].join('\n'),
          },
          { quoted: msg }
        );
      } else if (mode === 'voice') {
        let voiceBuffer;
        try {
          voiceBuffer = await toPTT(audioBuffer, formatInfo.ext);
        } catch (e) {
          console.log('[song] voice conversion failed, sending as audio:', e.message);
        }
        if (voiceBuffer?.length) {
          await sock.sendMessage(chatId, { audio: voiceBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: msg });
        } else {
          await sendAudioSafe(sock, chatId, msg, finalBuffer, finalMimetype, `${safeTitle}.${finalExtension}`);
        }
      } else {
        await sendAudioSafe(sock, chatId, msg, finalBuffer, finalMimetype, `${safeTitle}.${finalExtension}`);
      }

      await dl.done({ title: safeTitle, bytes: finalBuffer.length });

      if (!extra.simple) sendSuggestions(sock, chatId, msg, video); // fire and forget

      // Clean temp folder asynchronously
      try {
        const tempDir = path.join(__dirname, '../../temp');
        if (fs.existsSync(tempDir)) {
          const files = fs.readdirSync(tempDir);
          const now = Date.now();
          files.forEach((file) => {
            const filePath = path.join(tempDir, file);
            try {
              const stats = fs.statSync(filePath);
              if (now - stats.mtimeMs > 60000) {
                fs.unlinkSync(filePath);
              }
            } catch (e) {}
          });
        }
      } catch (cleanupErr) {}
    } catch (err) {
      console.error('Song command error:', err);
      if (dl.enabled) {
        // the live status message turns into the error (one message, not two)
        return await dl.fail(err.busy ? 'The download server is busy right now. Please try again in a minute.' : `Could not download the song: ${err.message || 'Unknown error'}`);
      }
      await sock.sendMessage(
        msg.key.remoteJid,
        { text: err.busy ? guard.BUSY_MESSAGE : `❌ Failed to download song: ${err.message || 'Unknown error'}` },
        { quoted: msg }
      );
    }
  },
};
