/**
 * Bible — read verses, chapters, search scripture.
 * Made under Ntandomods
 *
 *   {p}bible                     a random verse
 *   {p}bible john 3:16           one verse
 *   {p}bible ps 23               a whole chapter
 *   {p}bible 1 cor 13:4-7        a range
 *   {p}bible daily               today's passage
 *   {p}bible search love         full-text search
 *   {p}bible books               the 66 books
 *
 * Everything comes from our own Ladybug API (/v1/bible/*), so the key never
 * leaves the bot's environment. The chapter endpoint returns NIV with a
 * per-verse `items` array, which is why it is used for single verses too:
 * one code path, consistent translation.
 */

const config = require('../../config');
const theme = require('../../utils/ladybugTheme');
const { ladybugGet, replyText } = require('../../utils/ladybugApi');

const MAX_CHAPTER_VERSES = 30; // keep the message readable; WhatsApp caps ~65k but nobody reads that

function px() {
  return config.prefix;
}

/**
 * Parse "1 cor 13:4-7", "john 3:16", "ps 23", "genesis 1:1".
 * Returns { book, chapter, from, to } or null.
 */
function parseReference(input) {
  const raw = String(input || '').trim().replace(/\s+/g, ' ');
  if (!raw) return null;

  // book = optional leading 1-3, letters/spaces/dots, then chapter[:verse[-verse]]
  const m = raw.match(/^([1-3]?\s*[a-z][a-z\s.]*?)\s*(\d+)(?:\s*[:.]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?$/i);
  if (!m) return null;

  const book = m[1].trim();
  const chapter = Number(m[2]);
  const from = m[3] ? Number(m[3]) : null;
  const to = m[4] ? Number(m[4]) : from;

  if (!book || !Number.isInteger(chapter) || chapter < 1) return null;
  if (from !== null && (!Number.isInteger(from) || from < 1)) return null;
  if (to !== null && (!Number.isInteger(to) || to < from)) return null;

  return { book, chapter, from, to };
}

/** Render a chapter/verse payload into a themed box. */
function renderPassage(data) {
  const items = Array.isArray(data.items) ? data.items : [];
  const lines = [theme.header(data.reference || 'Bible')];

  if (!items.length) {
    lines.push(theme.line(data.text || '_no text_'));
  } else {
    const shown = items.slice(0, MAX_CHAPTER_VERSES);
    for (const v of shown) {
      lines.push(theme.line(`*${v.verse}* ${v.text}`));
    }
    if (items.length > shown.length) {
      lines.push(theme.divider());
      lines.push(theme.line(`_${items.length - shown.length} more verse(s) not shown - narrow the range to see them._`));
    }
  }

  lines.push(theme.divider());
  lines.push(theme.row(theme.ICON.tag, 'Version', data.version || 'NIV'));
  lines.push(theme.footer());
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* commands                                                            */
/* ------------------------------------------------------------------ */

const bible = {
  name: 'bible',
  aliases: ['verse', 'scripture', 'bibleverse'],
  category: 'info',
  description: 'Read Bible verses, chapters or a random verse',
  get usage() {
    const p = px();
    return `${p}bible <ref> | ${p}bible john 3:16 | ${p}bible ps 23 | ${p}bible daily | ${p}bible search <word> | ${p}bible books`;
  },

  async execute(sock, msg, args, extra) {
    const p = px();
    const first = String(args[0] || '').toLowerCase();

    /* ---------- random ---------- */
    if (!args.length || first === 'random') {
      try {
        const d = await ladybugGet('/v1/bible/random');
        const text = [
          theme.header('Random Verse'),
          theme.line(`*${d.reference}*`),
          theme.blank(),
          theme.line(d.text),
          theme.divider(),
          theme.row(theme.ICON.tag, 'Version', d.version || 'NIV'),
          theme.footer(),
        ].join('\n');
        return replyText(sock, msg, text);
      } catch (err) {
        return replyText(sock, msg, `❌ ${err.message}`);
      }
    }

    /* ---------- daily ---------- */
    if (first === 'daily' || first === 'today') {
      try {
        const d = await ladybugGet('/v1/studybible/daily');
        const passage = (d.passages || [])[0] || {};
        const verses = passage.verses || [];
        const lines = [theme.header('Daily Passage')];
        if (passage.note) {
          lines.push(theme.line(`_${passage.note}_`));
          lines.push(theme.divider());
        }
        for (const v of verses.slice(0, MAX_CHAPTER_VERSES)) {
          lines.push(theme.line(`*${v.verse}* ${v.text}`));
        }
        if (!verses.length && passage.text) lines.push(theme.line(passage.text));
        lines.push(theme.divider());
        lines.push(theme.row(theme.ICON.tag, 'Version', d.translation || 'KJV'));
        lines.push(theme.footer());
        return replyText(sock, msg, lines.join('\n'));
      } catch (err) {
        return replyText(sock, msg, `❌ ${err.message}`);
      }
    }

    /* ---------- books ---------- */
    if (first === 'books' || first === 'list') {
      try {
        const d = await ladybugGet('/v1/bible/books');
        const books = d.books || [];
        // two columns to stay compact
        const half = Math.ceil(books.length / 2);
        const rows = [];
        for (let i = 0; i < half; i += 1) {
          const a = books[i];
          const b = books[i + half];
          const left = `${String(a.number).padStart(2, ' ')}. ${a.name} (${a.chapters})`.padEnd(28, ' ');
          rows.push(theme.line(b ? `${left}${b.number}. ${b.name} (${b.chapters})` : left.trimEnd()));
        }
        return replyText(
          sock,
          msg,
          [theme.header('The 66 Books'), ...rows, theme.divider(), theme.line(`Use \`${p}bible <book> <chapter>\``), theme.footer()].join('\n')
        );
      } catch (err) {
        return replyText(sock, msg, `❌ ${err.message}`);
      }
    }

    /* ---------- search ---------- */
    if (first === 'search' || first === 'find') {
      const q = args.slice(1).join(' ').trim();
      if (!q) return replyText(sock, msg, `❌ Usage: ${p}bible search <word or phrase>`);
      try {
        const d = await ladybugGet('/v1/studybible/search', { q });
        const results = d.results || [];
        if (!results.length) return replyText(sock, msg, `❌ Nothing found for "${q}".`);
        const lines = [theme.header(`Search: ${q}`), theme.line(`${d.count} match(es), showing ${Math.min(results.length, 6)}`), theme.divider()];
        for (const r of results.slice(0, 6)) {
          lines.push(theme.line(`*${r.reference}*`));
          lines.push(theme.line(`_${r.text.length > 220 ? `${r.text.slice(0, 220)}…` : r.text}_`));
          lines.push(theme.blank());
        }
        lines.push(theme.row(theme.ICON.tag, 'Version', d.translation || 'KJV'));
        lines.push(theme.footer());
        return replyText(sock, msg, lines.join('\n'));
      } catch (err) {
        return replyText(sock, msg, `❌ ${err.message}`);
      }
    }

    /* ---------- a reference ---------- */
    const ref = parseReference(args.join(' '));
    if (!ref) {
      return replyText(
        sock,
        msg,
        [
          theme.header('Bible'),
          theme.line('I could not read that reference.'),
          theme.divider(),
          theme.line(`\`${p}bible john 3:16\``),
          theme.line(`\`${p}bible ps 23\``),
          theme.line(`\`${p}bible 1 cor 13:4-7\``),
          theme.line(`\`${p}bible daily\``),
          theme.line(`\`${p}bible search love\``),
          theme.line(`\`${p}bible books\``),
          theme.footer(),
        ].join('\n')
      );
    }

    try {
      const params = { book: ref.book, chapter: ref.chapter };
      if (ref.from !== null) {
        params.from = ref.from;
        params.to = ref.to;
      }
      const d = await ladybugGet('/v1/bible/chapter', params);
      return replyText(sock, msg, renderPassage(d));
    } catch (err) {
      return replyText(sock, msg, `❌ ${err.message}`);
    }
  },
};

module.exports = [bible];
