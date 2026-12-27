/**
 * TikTok Downloader - via Ladybug API
 */

const { ttdl } = require('ruhend-scraper');
const axios = require('axios');
const config = require('../../config');
const progress = require('../../utils/dlProgress');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const YT_API = config.mediaApiUrl;
const YT_API_KEY = config.mediaApiKey;

const processedMessages = new Set();

const TT_PATTERNS = [
  /https?:\/\/(?:www\.)?tiktok\.com\//i,
  /https?:\/\/(?:vm\.)?tiktok\.com\//i,
  /https?:\/\/(?:vt\.)?tiktok\.com\//i,
];

function extractUrl(text) {
  const match = String(text).match(/https?:\/\/[^\s]+/i);
  return match ? match[0] : '';
}

function isTikTokUrl(url) {
  return TT_PATTERNS.some((p) => p.test(url));
}

function pickUrl(result) {
  const url = result?.download || result?.dl_url || result?.dl;
  return url && /^https?:\/\//i.test(url) ? url : null;
}

async function ladybugTikTokDownload(url) {
  const { data } = await axios.get(`${YT_API}/api/download/tiktok`, {
    params: { apikey: YT_API_KEY, url },
    timeout: 180000,
    headers: { Accept: 'application/json', 'User-Agent': UA },
  });

  if (!data?.success) {
    throw new Error(data?.result?.error || 'Ladybug API failed');
  }

  const dl_url = pickUrl(data.result);
  if (!dl_url) throw new Error('Ladybug API returned no download URL');

  return {
    title: data.result?.title || 'TikTok Video',
    thumbnail: data.result?.thumbnail || null,
    dl_url,
  };
}

async function scraperTikTokDownload(url) {
  const downloadData = await ttdl(url);
  if (!downloadData?.data?.length) throw new Error('No media found');

  const video = downloadData.data.find((m) => {
    const mediaUrl = m.url || '';
    return m.type === 'video' || /\.(mp4|mov|webm)$/i.test(mediaUrl);
  }) || downloadData.data[0];

  if (!video?.url) throw new Error('No video URL found');

  return {
    title: 'TikTok Video',
    thumbnail: null,
    dl_url: video.url,
  };
}

async function resolveTikTok(url) {
  try {
    return await ladybugTikTokDownload(url);
  } catch (err) {
    console.error('[tiktok] Ladybug API failed, trying ttdl:', err?.message || err);
  }

  return scraperTikTokDownload(url);
}

async function sendVideo(sock, jid, msg, videoUrl, title, thumbnail) {
  const botName = config.botName.toUpperCase();
  const caption = title
    ? `*DOWNLOADED BY ${botName}*\n\n📝 ${title}`
    : `*DOWNLOADED BY ${botName}*`;

  if (thumbnail) {
    try {
      await sock.sendMessage(jid, {
        image: { url: thumbnail },
        caption,
      }, { quoted: msg });
    } catch {
      // thumbnail optional
    }
  }

  try {
    await sock.sendMessage(jid, {
      video: { url: videoUrl },
      mimetype: 'video/mp4',
      caption,
    }, { quoted: msg });
  } catch {
    const { data } = await axios.get(videoUrl, {
      responseType: 'arraybuffer',
      timeout: 120000,
      maxContentLength: 100 * 1024 * 1024,
      headers: {
        'User-Agent': UA,
        Accept: 'video/mp4,video/*,*/*',
        Referer: 'https://www.tiktok.com/',
      },
    });
    await sock.sendMessage(jid, {
      video: Buffer.from(data),
      mimetype: 'video/mp4',
      caption,
    }, { quoted: msg });
  }
}

module.exports = {
  name: 'tiktok',
  aliases: ['tt', 'ttdl', 'tiktokdl'],
  category: 'media',
  description: 'Download TikTok videos',
  usage: ',tiktok <TikTok URL>',

  async execute(sock, msg, args, extra) {
    let prog = progress.noop(); // live download notifications
    try {
      if (processedMessages.has(msg.key.id)) return;
      processedMessages.add(msg.key.id);
      setTimeout(() => processedMessages.delete(msg.key.id), 5 * 60 * 1000);

      const text = msg.message?.conversation
        || msg.message?.extendedTextMessage?.text
        || args.join(' ');

      const url = extractUrl(text);
      if (!url) {
        return extra.reply('Please provide a TikTok link.\nExample: `,tiktok https://vm.tiktok.com/...`');
      }

      if (!isTikTokUrl(url)) {
        return extra.reply('That is not a valid TikTok link. Please provide a valid TikTok video URL.');
      }

      prog = progress.start(sock, msg, { kind: 'video', query: 'TikTok video' });

      const dl = await resolveTikTok(url);
      if (!dl?.dl_url || !/^https?:\/\//i.test(dl.dl_url)) {
        throw new Error('Invalid download response');
      }

      prog.found({ title: dl.title && dl.title !== 'TikTok Video' ? dl.title : '' });
      prog.sending();
      await sendVideo(sock, extra.from, msg, dl.dl_url, dl.title, dl.thumbnail);
      await prog.done({});
    } catch (err) {
      console.error('[tiktok]', err?.message || err);
      if (prog.enabled) return prog.fail('Could not download that TikTok. Try a different link.');
      await extra.reply('❌ Failed to download TikTok video. Try again with a different link.');
    }
  },
};
