/**
 * Anime lookups from the Ladybug API.
 *
 * The reaction pack (commands/anime/reactions.js) covers the fun side of
 * /v1/anime/react. This file covers the reference side:
 *
 *   GET /v1/anime/quote                 -> { quote, anime, character }
 *   GET /v1/anime/top                   -> { by, results: [ anime ] }
 *   GET /v1/anime/search?q=             -> { query, count, results: [ anime ] }
 *   GET /v1/anime/info?id=              -> { anime }
 *   GET /v1/anime/character?q=          -> { character }
 *   GET /v1/anime/birthdays             -> { count, characters: [ character ] }
 *   GET /v1/anime/schedule?id=|q=       -> { id, title, status, episodes, next_episode, upcoming }
 *
 * Everything is read-only and cheap, so each command is a thin fetch plus a
 * card. Errors are reported in the same voice as the rest of the bot instead of
 * dumping a stack trace into the chat.
 */

const config = require('../../config');
const theme = require('../../utils/ladybugTheme');

const API_URL = String(
  process.env.LB_API_URL || config.lbApiUrl || 'https://lbapi.ntando.bbroot.com'
).replace(/\/$/, '');

const API_KEY = String(
  process.env.LB_API_KEY || config.lbApiKey || ''
).trim();

const TIMEOUT_MS = 20000;

async function get(pathname) {
  if (!API_KEY) {
    const err = new Error('missing-key');
    err.missingKey = true;
    throw err;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}${pathname}`, {
      headers: { 'X-API-Key': API_KEY, accept: 'application/json' },
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!res.ok) {
      const err = new Error(`api ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data || {};
  } finally {
    clearTimeout(timer);
  }
}

/** One friendly line for any failure this file can produce. */
function failure(error) {
  if (error?.missingKey) {
    return `${theme.ICON.warn} Anime lookups need *LB_API_KEY* in the bot's environment.`;
  }
  if (error?.name === 'AbortError') {
    return `${theme.ICON.cross} The anime API took too long to answer. Try again in a moment.`;
  }
  if (error?.status === 404) return `${theme.ICON.cross} Nothing found for that.`;
  if (error?.status === 429) return `${theme.ICON.cross} Too many lookups right now \u2014 give it a few seconds.`;
  return `${theme.ICON.cross} The anime API is not answering properly right now.`;
}

function trim(value, max = 320) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}\u2026` : text;
}

/** Shared renderer for an anime record (search / top / info all return these). */
function animeCard(item) {
  let out = `${theme.header(item.title || 'Anime')}\n`;
  if (item.title_romaji && item.title_romaji !== item.title) {
    out += `${theme.row(theme.ICON.net, 'Romaji', trim(item.title_romaji, 60))}\n`;
  }
  const facts = [];
  if (item.format) facts.push(item.format);
  if (item.episodes) facts.push(`${item.episodes} eps`);
  if (item.duration_min) facts.push(`${item.duration_min} min`);
  if (item.year || item.season) facts.push([item.season, item.year].filter(Boolean).join(' '));
  if (facts.length) out += `${theme.row(theme.ICON.bolt, 'Format', facts.join(' \u00b7 '))}\n`;
  if (item.score) out += `${theme.row(theme.ICON.ok, 'Score', `${item.score}/100`)}\n`;
  if (item.studio) out += `${theme.row(theme.ICON.net, 'Studio', trim(item.studio, 48))}\n`;
  if (Array.isArray(item.genres) && item.genres.length) {
    out += `${theme.row(theme.ICON.tag || theme.ICON.net, 'Genres', item.genres.slice(0, 5).join(', '))}\n`;
  }
  if (item.status) out += `${theme.row(theme.ICON.info || theme.ICON.net, 'Status', item.status)}\n`;
  if (item.description) {
    out += `${theme.divider()}\n${trim(item.description, 420)}\n`;
  }
  if (item.url) out += `${theme.row(theme.ICON.net, 'Link', item.url)}\n`;
  out += theme.footer();
  return out;
}

const quote = {
  name: 'quote',
  aliases: ['animequote', 'aq'],
  category: 'anime',
  description: 'A random anime quote with the character and show',
  usage: '.quote',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((t) => sock.sendMessage(extra.from, { text: t }, { quoted: msg }));
    try {
      const d = await get('/v1/anime/quote');
      if (!d.quote) return reply(`${theme.ICON.cross} No quote came back. Try again.`);
      let out = `${theme.header('Anime Quote')}\n`;
      out += `_${trim(d.quote, 400)}_\n`;
      out += `${theme.divider()}\n`;
      if (d.character) out += `${theme.row(theme.ICON.crown, 'Character', trim(d.character, 48))}\n`;
      if (d.anime) out += `${theme.row(theme.ICON.net, 'Anime', trim(d.anime, 48))}\n`;
      out += theme.footer();
      return reply(out);
    } catch (error) {
      return reply(failure(error));
    }
  },
};

const top = {
  name: 'top',
  aliases: ['topanime', 'toplist'],
  category: 'anime',
  description: 'Top rated anime right now',
  usage: '.top [count]',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((t) => sock.sendMessage(extra.from, { text: t }, { quoted: msg }));
    const want = Math.min(Math.max(parseInt(args[0], 10) || 5, 1), 10);
    try {
      const d = await get('/v1/anime/top');
      const list = Array.isArray(d.results) ? d.results.slice(0, want) : [];
      if (!list.length) return reply(`${theme.ICON.cross} The top list came back empty.`);
      let out = `${theme.header(`Top ${list.length} Anime`)}\n`;
      list.forEach((item, i) => {
        const bits = [item.format, item.year, item.episodes ? `${item.episodes} eps` : null]
          .filter(Boolean).join(' \u00b7 ');
        out += `${theme.row(String(i + 1), trim(item.title, 46), `${item.score ? `${item.score}/100` : ''}${bits ? ` \u00b7 ${bits}` : ''}`)}\n`;
      });
      out += theme.footer(`Ranked by ${d.by || 'score'}`);
      return reply(out);
    } catch (error) {
      return reply(failure(error));
    }
  },
};

const search = {
  name: 'animesearch',
  aliases: ['asearch', 'findanime'],
  category: 'anime',
  description: 'Search the anime database by title',
  usage: '.animesearch <title>',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((t) => sock.sendMessage(extra.from, { text: t }, { quoted: msg }));
    const term = args.join(' ').trim();
    if (!term) return reply(`${theme.ICON.warn} Give me a title \u2014 e.g. \`.animesearch frieren\``);
    try {
      const d = await get(`/v1/anime/search?q=${encodeURIComponent(term)}`);
      const list = Array.isArray(d.results) ? d.results : [];
      if (!list.length) return reply(`${theme.ICON.cross} Nothing matched *${term}*.`);
      let out = `${theme.header(`Search: ${trim(term, 32)}`)}\n`;
      list.slice(0, 6).forEach((item, i) => {
        const bits = [item.format, item.year].filter(Boolean).join(' \u00b7 ');
        out += `${theme.row(String(i + 1), trim(item.title, 44), `${item.score ? `${item.score}/100` : ''}${bits ? ` \u00b7 ${bits}` : ''}`)}\n`;
      });
      out += `${theme.divider()}\n`;
      out += `Get the full card with \`.anime ${list[0].id}\`\n`;
      out += theme.footer(`${d.count ?? list.length} result(s)`);
      return reply(out);
    } catch (error) {
      return reply(failure(error));
    }
  },
};

const info = {
  name: 'anime',
  aliases: ['animeinfo', 'mal'],
  category: 'anime',
  description: 'Full details for one anime by id or title',
  usage: '.anime <id|title>',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((t) => sock.sendMessage(extra.from, { text: t }, { quoted: msg }));
    const term = args.join(' ').trim();
    if (!term) return reply(`${theme.ICON.warn} Give me an id or a title \u2014 e.g. \`.anime 1\` or \`.anime cowboy bebop\``);
    try {
      let d;
      if (/^\d+$/.test(term)) {
        d = await get(`/v1/anime/info?id=${term}`);
      } else {
        const found = await get(`/v1/anime/search?q=${encodeURIComponent(term)}`);
        const first = Array.isArray(found.results) ? found.results[0] : null;
        if (!first) return reply(`${theme.ICON.cross} Nothing matched *${term}*.`);
        d = await get(`/v1/anime/info?id=${first.id}`);
      }
      if (!d || !d.title) return reply(`${theme.ICON.cross} No details came back for that.`);
      const card = animeCard(d);
      if (d.cover || d.image) {
        return await sock.sendMessage(extra.from, { image: { url: d.cover || d.image }, caption: card }, { quoted: msg })
          .catch(() => reply(card));
      }
      return reply(card);
    } catch (error) {
      return reply(failure(error));
    }
  },
};

const character = {
  name: 'character',
  aliases: ['anichar', 'char'],
  category: 'anime',
  description: 'Look up an anime character',
  usage: '.character <name>',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((t) => sock.sendMessage(extra.from, { text: t }, { quoted: msg }));
    const term = args.join(' ').trim();
    if (!term) return reply(`${theme.ICON.warn} Give me a name \u2014 e.g. \`.character gojo\``);
    try {
      const d = await get(`/v1/anime/character?q=${encodeURIComponent(term)}`);
      if (!d || !d.name) return reply(`${theme.ICON.cross} I could not find *${term}*.`);
      let out = `${theme.header(d.name)}\n`;
      if (d.native) out += `${theme.row(theme.ICON.net, 'Native', trim(d.native, 40))}\n`;
      if (d.favourites) out += `${theme.row(theme.ICON.crown, 'Favourites', String(d.favourites))}\n`;
      if (d.from) out += `${theme.row(theme.ICON.info || theme.ICON.net, 'From', trim(d.from, 48))}\n`;
      if (d.description) out += `${theme.divider()}\n${trim(d.description, 420)}\n`;
      if (d.url) out += `${theme.row(theme.ICON.net, 'Link', d.url)}\n`;
      out += theme.footer();
      if (d.image) {
        return await sock.sendMessage(extra.from, { image: { url: d.image }, caption: out }, { quoted: msg })
          .catch(() => reply(out));
      }
      return reply(out);
    } catch (error) {
      return reply(failure(error));
    }
  },
};

const birthdays = {
  name: 'birthdays',
  aliases: ['animebirthdays', 'bdays'],
  category: 'anime',
  description: 'Anime characters born today',
  usage: '.birthdays',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((t) => sock.sendMessage(extra.from, { text: t }, { quoted: msg }));
    try {
      const d = await get('/v1/anime/birthdays');
      const list = Array.isArray(d.characters) ? d.characters.slice(0, 8) : [];
      if (!list.length) return reply(`${theme.ICON.cross} Nobody has a birthday today, apparently.`);
      let out = `${theme.header('Birthdays Today')}\n`;
      list.forEach((c) => {
        out += `${theme.row(theme.ICON.crown, trim(c.name, 34), trim(c.from || '', 30))}\n`;
      });
      out += theme.footer(`${d.count ?? list.length} character(s)`);
      return reply(out);
    } catch (error) {
      return reply(failure(error));
    }
  },
};

const schedule = {
  name: 'schedule',
  aliases: ['airing', 'nextair'],
  category: 'anime',
  description: 'Airing status and the next episode for an anime',
  usage: '.schedule <id|title>',
  async execute(sock, msg, args, extra) {
    const reply = extra?.reply || ((t) => sock.sendMessage(extra.from, { text: t }, { quoted: msg }));
    const term = args.join(' ').trim();
    if (!term) return reply(`${theme.ICON.warn} Give me an id or a title \u2014 e.g. \`.schedule one piece\``);
    try {
      const qs = /^\d+$/.test(term) ? `id=${term}` : `q=${encodeURIComponent(term)}`;
      const d = await get(`/v1/anime/schedule?${qs}`);
      if (!d || !d.title) return reply(`${theme.ICON.cross} Nothing matched *${term}*.`);
      let out = `${theme.header(d.title)}\n`;
      if (d.status) out += `${theme.row(theme.ICON.info || theme.ICON.net, 'Status', d.status)}\n`;
      if (d.episodes) out += `${theme.row(theme.ICON.bolt, 'Episodes', String(d.episodes))}\n`;
      const next = d.next_episode;
      if (next) {
        const when = next.airing_at ? new Date(Number(next.airing_at) * 1000).toUTCString() : 'unknown';
        out += `${theme.row(theme.ICON.clock || theme.ICON.bolt, 'Next ep', `${next.episode ?? '?'} \u00b7 ${when}`)}\n`;
      } else {
        out += `${theme.row(theme.ICON.ok, 'Next ep', 'nothing scheduled')}\n`;
      }
      if (Array.isArray(d.upcoming) && d.upcoming.length) {
        out += `${theme.divider()}\n`;
        d.upcoming.slice(0, 4).forEach((ep) => {
          const when = ep.airing_at ? new Date(Number(ep.airing_at) * 1000).toUTCString() : 'TBA';
          out += `${theme.row(String(ep.episode ?? '?'), when, '')}\n`;
        });
      }
      out += theme.footer();
      return reply(out);
    } catch (error) {
      return reply(failure(error));
    }
  },
};

module.exports = [quote, top, search, info, character, birthdays, schedule];
