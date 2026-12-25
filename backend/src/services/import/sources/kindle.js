// A Kindle's "My Clippings.txt" (documents folder on the device): every highlight, note and
// bookmark made on it, one entry after another, each closed by a line of ten "=". An entry is
//   Title (Author)
//   - Your Highlight on page 12 | Location 170-172 | Added on Monday, April 5, 2021 10:12:34 PM
//   (blank line)
//   the highlighted text
// The second line is in the device's language, so it's read by its parts rather than its
// wording: the kind from a word list, the page and location from their numbers, the date from
// the last part. The file only ever grows: editing a highlight adds a new entry next to the old.

import crypto from 'crypto';
import { textOf, fileError } from './_files.js';
import { cleanText } from '../model.js';

const SEPARATOR = /\r?\n={10}[ \t]*(?:\r?\n|$)/;

// Compared after folding, so accents and full-width or decomposed characters don't matter.
const fold = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const foldAll = (words) => words.map(fold);

const BOOKMARK_WORDS = foldAll(['bookmark', 'lesezeichen', 'signet', 'marcador', 'segnalibro', 'bladwijzer', 'zakładka', 'закладка', 'ブックマーク', '书签', '書籤', '북마크']);
const NOTE_WORDS = foldAll(['note', 'notiz', 'nota', 'notitie', 'notatka', 'заметка', 'メモ', '笔记', '筆記', '메모']);
const COLORS = ['yellow', 'orange', 'blue', 'pink'];

const LOCATION = new RegExp(`(?:location|loc\\.?|position|posicion|posizione|posicao|emplacement|locatie|pozycja|позиция|${fold('位置')}(?:\\s*no\\.?)?)\\s*#?\\s*(\\d+)(?:\\s*-\\s*(\\d+))?`);
const PAGE = [
  /(?:page|seite|pagina|stronie|strona|страница)\s*(\d+)/,
  new RegExp(`(\\d+)\\s*${fold('ページ')}`),
  /第\s*(\d+)\s*页/,
  /(\d+)\s*페이지/
];

const MONTHS = new Map();
[
  ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'],
  ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
  ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
].forEach((names) => names.forEach((name, i) => MONTHS.set(fold(name), i + 1)));
MONTHS.set('setiembre', 9);

// The date at the end of the second line, in whichever language the device wrote it. The
// device writes its own clock time with no zone, so the server's zone stands in for the
// person's. null when no day, month and year can be told apart.
export function clippingDate(segment) {
  let s = fold(segment);
  let hour = 0;
  let minute = 0;
  let second = 0;
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (time) {
    [hour, minute, second] = [Number(time[1]), Number(time[2]), Number(time[3] || 0)];
    const after = s.slice(time.index + time[0].length);
    const pm = /^\s*p\.?\s?m\b/.test(after) || /下午|午後|오후/.test(s);
    const am = /^\s*a\.?\s?m\b/.test(after) || /上午|午前|오전/.test(s);
    if (pm && hour < 12) hour += 12;
    if (am && hour === 12) hour = 0;
    s = s.slice(0, time.index) + s.slice(time.index + time[0].length);
  }
  let year;
  let month;
  let day;
  const cjk = /(\d{4})\s*(?:年|년)\s*(\d{1,2})\s*(?:月|월)\s*(\d{1,2})\s*(?:日|일)/.exec(s);
  const numeric = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (cjk || numeric) [, year, month, day] = (cjk || numeric).map(Number);
  else {
    for (const word of s.split(/[^\p{L}\p{N}]+/u)) {
      if (!month && MONTHS.has(word)) month = MONTHS.get(word);
      else if (!year && /^\d{4}$/.test(word)) year = Number(word);
      else if (!day && /^\d{1,2}(?:st|nd|rd|th|er|o)?$/.test(word)) day = parseInt(word, 10);
    }
  }
  if (!year || !month || !day || hour > 23 || minute > 59 || second > 59) return null;
  const at = new Date(year, month - 1, day, hour, minute, second);
  return at.getFullYear() === year && at.getMonth() === month - 1 && at.getDate() === day ? at.toISOString() : null;
}

// "Title (Author)": the author is the last bracketed part, which may hold brackets itself.
function titleAndAuthor(line) {
  const s = line.replace(/\uFEFF/g, '').trim();
  if (s.endsWith(')')) {
    let depth = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === ')') depth++;
      else if (s[i] === '(' && --depth === 0) {
        const title = s.slice(0, i).trim();
        if (!title) break;
        return { title, author: s.slice(i + 1, -1).replace(/\s*;\s*/g, ', ').trim() || null };
      }
    }
  }
  return { title: s, author: null };
}

function locationOf(text) {
  const m = LOCATION.exec(text);
  if (!m) return { start: null, end: null };
  const start = Number(m[1]);
  let end = m[2] ? Number(m[2]) : start;
  // Older devices shorten the end to its last digits: "Loc. 1234-36" is 1234 to 1236.
  if (end < start) end = Number(m[1].slice(0, m[1].length - m[2].length) + m[2]);
  return { start, end: end >= start ? end : start };
}

function pageOf(text) {
  for (const re of PAGE) {
    const m = re.exec(text);
    if (m) return Number(m[1]);
  }
  return null;
}

function entry(chunk) {
  const lines = chunk.split(/\r?\n/);
  while (lines.length && !lines[0].replace(/\uFEFF/g, '').trim()) lines.shift();
  if (lines.length < 2 || !/^\s*-/.test(lines[1])) return null;
  const { title, author } = titleAndAuthor(lines[0]);
  if (!title) return null;
  const parts = lines[1].replace(/^\s*-\s*/, '').split('|');
  const date = parts.length > 1 ? parts.pop() : null;
  const where = fold(parts.join('|'));
  const type = BOOKMARK_WORDS.some((w) => where.includes(w)) ? 'bookmark' : NOTE_WORDS.some((w) => where.includes(w)) ? 'note' : 'highlight';
  return {
    title: cleanText(title),
    author: cleanText(author, 300),
    type,
    color: COLORS.find((c) => new RegExp(`\\b${c}\\b`).test(where)) || null,
    page: pageOf(where),
    ...locationOf(where),
    text: cleanText(lines.slice(2).join('\n'), 10000),
    createdAt: date ? clippingDate(date) : null
  };
}

export function readFile(name, buffer, { maxRows = Infinity } = {}) {
  const text = textOf(buffer);
  if (!SEPARATOR.test(text)) throw fileError('P511', name);
  const rows = [];
  for (const chunk of text.split(SEPARATOR)) {
    const row = entry(chunk);
    if (!row) continue;
    if (rows.length >= maxRows) throw fileError('P512', name);
    rows.push(row);
  }
  if (!rows.length) throw fileError('P511', name);
  return { kind: 'highlights', rows };
}

// Some publishers cap how much may be clipped; past that the device writes this in place of
// the text.
const CLIPPING_LIMIT = /^<[^<>]+>$/;

const sameText = (a) => fold(a || '').replace(/\s+/g, ' ').trim();
const overlaps = (a, b) => (a.start !== null && b.start !== null
  ? a.start <= b.end && b.start <= a.end
  : a.start === null && b.start === null && a.page !== null && a.page === b.page);

// Highlights are found by place through buckets of locations (or by page, in a book without
// locations), so merging a book's entries doesn't compare each one with every other. A
// highlight is listed under each bucket its range touches, up to MAX_SPAN of them.
const BUCKET = 32;
const MAX_SPAN = 8;
// How many of the latest highlights at a place an entry is compared with. An edit sits next
// to the version it replaces; the cap keeps a crafted file with thousands of entries on one
// spot from taking quadratic time.
const NEARBY = 32;

function placesOf({ start, end, page }) {
  if (start === null) return page !== null ? [`p${page}`] : [];
  const first = Math.floor(start / BUCKET);
  const last = Math.min(Math.floor(end / BUCKET), first + MAX_SPAN - 1);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

function nearby(byPlace, places) {
  const found = new Set();
  for (const place of places) {
    const listed = byPlace.get(place) || [];
    for (let i = listed.length - 1; i >= 0 && found.size < NEARBY; i--) found.add(listed[i]);
  }
  return found;
}

// One book's entries → its highlights (the latest version of each) with their notes, and
// its bookmarks. A note sits at the end of the highlight it belongs to; a note on no highlight
// becomes a bookmark with that note.
function bookParts(rows) {
  const highlights = [];
  const byText = new Map();
  const byPlace = new Map();
  const notes = [];
  const bookmarks = [];
  for (const row of rows) {
    if (row.type === 'note') { if (row.text) notes.push(row); continue; }
    if (row.type === 'bookmark') { bookmarks.push({ page: row.page, location: row.start, note: null, createdAt: row.createdAt }); continue; }
    if (!row.text) continue;
    const folded = sameText(row.text);
    // Editing a highlight on the device adds the new version; it replaces the old one, the
    // earliest that has the same text or overlaps it and holds or is held by it.
    let at = byText.get(folded) ?? -1;
    for (const i of nearby(byPlace, placesOf(row))) {
      const h = highlights[i];
      if ((at < 0 || i < at) && overlaps(h, row) && (h.folded.includes(folded) || folded.includes(h.folded))) at = i;
    }
    if (at >= 0) {
      if (byText.get(highlights[at].folded) === at) byText.delete(highlights[at].folded);
    } else at = highlights.length;
    highlights[at] = { ...row, folded, notes: new Set() };
    byText.set(folded, Math.min(byText.get(folded) ?? at, at));
    // A highlight that moved stays listed where it was; overlaps() rules it out there.
    for (const place of placesOf(row)) {
      if (!byPlace.has(place)) byPlace.set(place, []);
      const listed = byPlace.get(place);
      if (listed.at(-1) !== at) listed.push(at);
    }
  }
  for (const note of notes) {
    let target = null;
    if (note.start !== null) {
      const around = [...nearby(byPlace, placesOf({ start: note.start, end: note.start }))]
        .filter((i) => highlights[i].start !== null && highlights[i].start <= note.start && note.start <= highlights[i].end)
        .sort((a, b) => a - b)
        .map((i) => highlights[i]);
      target = around.findLast((h) => h.end === note.start) || around.at(-1) || null;
    } else if (note.page !== null) {
      const onPage = [...nearby(byPlace, placesOf({ start: null, page: note.page }))]
        .filter((i) => highlights[i].start === null && highlights[i].page === note.page);
      if (onPage.length === 1) target = highlights[onPage[0]];
    }
    // A set: the same note from a second Kindle's file is already there.
    if (target) target.notes.add(note.text);
    else bookmarks.push({ page: note.page, location: note.start, note: note.text, createdAt: note.createdAt });
  }
  const seen = new Set();
  return {
    highlights: highlights.map((h) => ({ text: h.text, note: [...h.notes].join('\n\n') || null, color: h.color || 'yellow', createdAt: h.createdAt })),
    bookmarks: bookmarks
      .filter((b) => {
        const at = `${b.page}|${b.location}|${b.note || ''}`;
        if (seen.has(at)) return false;
        seen.add(at);
        return true;
      })
      .map(({ page, note, createdAt }) => ({ ...(page !== null ? { page } : {}), note, createdAt }))
  };
}

const yieldTurn = () => new Promise((resolve) => setImmediate(resolve));

export default {
  id: 'kindle',
  group: 'reading',
  ns: 'importReading',
  input: 'files',
  accept: ['.txt'],
  maxFileBytes: 32 * 1024 * 1024,
  readFile,
  // Files from more than one Kindle join per book, by title and author as the device wrote
  // them (letters of any script, so two Japanese titles stay two books).
  async toBundle(files) {
    const books = new Map();
    const warnings = [];
    for (const file of files) {
      let limited = false;
      for (const row of file.rows) {
        if (row.text && CLIPPING_LIMIT.test(row.text)) { limited = true; continue; }
        const key = crypto.createHash('sha1').update(`${sameText(row.title)}|${sameText(row.author)}`).digest('hex').slice(0, 24);
        if (!books.has(key)) books.set(key, { title: row.title, author: row.author, rows: [] });
        books.get(key).rows.push(row);
      }
      if (limited) warnings.push({ code: 'clippingLimit', file: file.name });
    }
    const titles = [];
    for (const [key, book] of books) {
      titles.push({ key: `kindle:${key}`, title: book.title, author: book.author, mediaType: 'book', ...bookParts(book.rows) });
      // Each book is merged in its own turn, so a large file doesn't hold up other requests.
      await yieldTurn();
    }
    return { warnings, libraries: [], titles };
  }
};
