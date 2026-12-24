// BookOrbit's downloadable exports: highlights (Annotations page or a book's Highlights tab,
// as JSON, CSV or Markdown, plus the older per-book JSON), book details with reading status
// (table view → Export Metadata, with personal data included) and the reading history
// (one row per read, CSV or JSON). Collections have no export of their own, but Export
// Metadata run from a collection page says so in its header, and becomes a library.

import { parseCsv, importKey } from '../../readingImport.js';
import { normalizeIsbn } from '../../bookMetadata.js';
import { PlinthioError } from '../../../errors.js';
import { mediaTypeForFormat, titleAuthorKey } from '../model.js';

// BookOrbit's palette, KOReader's own hexes and Kobo's firmware colours, by name.
const NAMED = {
  yellow: ['#FACC15', '#FFFF33', '#F6F3B3', '#84CC16', '#88FF77', '#9CA3AF', '#808080'],
  green: ['#4ADE80', '#00AA66', '#C6E09E'],
  blue: ['#38BDF8', '#22D3EE', '#0066FF', '#00FFEE', '#B2E1E8'],
  pink: ['#F472B6', '#C084FC', '#F87171', '#EE00FF', '#FF3300', '#E8AFCF'],
  orange: ['#FB923C', '#FF8800']
};
const BY_HEX = new Map(Object.entries(NAMED).flatMap(([name, hexes]) => hexes.map((h) => [h, name])));
const NAME_ALIASES = { olive: 'yellow', gray: 'yellow', grey: 'yellow', cyan: 'blue', purple: 'pink', red: 'pink' };
// Anything else goes to the nearest of the reader's five colours.
const PALETTE = { yellow: [250, 204, 21], green: [74, 222, 128], blue: [56, 189, 248], pink: [244, 114, 182], orange: [251, 146, 60] };

export function highlightColor(value) {
  const v = String(value || '').trim();
  const lower = v.toLowerCase();
  if (PALETTE[lower]) return lower;
  if (NAME_ALIASES[lower]) return NAME_ALIASES[lower];
  const hex = /^#?([0-9a-f]{6})$/i.exec(v);
  if (!hex) return 'yellow';
  const known = BY_HEX.get(`#${hex[1].toUpperCase()}`);
  if (known) return known;
  const rgb = [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16));
  let best = 'yellow';
  let bestDistance = Infinity;
  for (const [name, p] of Object.entries(PALETTE)) {
    const d = p.reduce((sum, c, i) => sum + (c - rgb[i]) ** 2, 0);
    if (d < bestDistance) { best = name; bestDistance = d; }
  }
  return best;
}

const str = (v, max = 500) => {
  if (v === null || v === undefined) return null;
  const s = String(Array.isArray(v) ? v.join(', ') : v).trim();
  return s ? s.slice(0, max) : null;
};
// A real calendar day: 2024-13-01 or 2024-02-30 is skipped like a missing date.
const isoDate = (v) => {
  const d = String(v || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const at = Date.parse(`${d}T12:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === d ? d : null;
};
const isoTime = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const bookIdOf = (v) => (v === null || v === undefined || v === '' ? null : String(v).slice(0, 64));

// Header names, lower case without spaces or punctuation, so "Book Title" is "booktitle".
const headerKey = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');

// What one upload may hold. The row budget is shared by all files of an import (index.js);
// a file over it, or with more columns than any export has, stops before its rows are built.
const MAX_COLUMNS = 500;
function tooLarge() {
  return new PlinthioError('P512');
}

function csvRecords(text, maxRows) {
  // Export Metadata starts with a line holding only a byte-order mark, then # comment lines.
  const lines = text.split('\n');
  const meta = {};
  let skip = 0;
  while (skip < lines.length && (/^\s*$/.test(lines[skip].replace(/^﻿/, '')) || lines[skip].startsWith('#'))) {
    const m = /^#\s*(\w+)=(.*)$/.exec(lines[skip].trim());
    if (m) meta[m[1]] = m[2].trim();
    skip++;
  }
  const rows = parseCsv(lines.slice(skip).join('\n'));
  if (!rows.length) return null;
  if (rows[0].length > MAX_COLUMNS || rows.length - 1 > maxRows) throw tooLarge();
  const header = rows[0].map(headerKey);
  // Only the columns some row reader looks at.
  const used = header.map((h, i) => [h, i]).filter(([h]) => USED_COLUMNS.has(h));
  const records = rows.slice(1).map((r) => Object.fromEntries(used.map(([h, i]) => [h, r[i] ?? ''])));
  return { header: new Set(header), records, meta };
}

const pick = (record, names) => {
  for (const n of names) if (record[n] !== undefined && record[n] !== null && record[n] !== '') return record[n];
  return null;
};

// ── Highlights ────────────────────────────────────────────────────────────────────────

// BookOrbit's own import takes these names too, so other apps' files in its format work.
const HIGHLIGHT_FIELDS = {
  title: ['book', 'booktitle', 'title'],
  author: ['author', 'authors'],
  isbn: ['isbn', 'isbn13', 'isbn10'],
  chapter: ['chapter', 'chaptertitle'],
  text: ['text', 'quote', 'highlight'],
  note: ['note', 'notes', 'annotation'],
  color: ['color', 'colour'],
  cfi: ['cfi'],
  xpointer: ['xpointer'],
  highlightedAt: ['highlightedat'],
  createdAt: ['createdat']
};

function highlightRow(record, extra = {}) {
  const get = (field) => pick(record, HIGHLIGHT_FIELDS[field]);
  return {
    bookId: bookIdOf(record.bookid),
    title: str(get('title')),
    author: str(get('author'), 300),
    isbn: normalizeIsbn(String(get('isbn') || '')) || null,
    chapter: str(get('chapter')),
    text: str(get('text'), 10000),
    note: str(get('note'), 5000),
    color: highlightColor(get('color')),
    cfi: str(get('cfi'), 2000),
    xpointer: str(get('xpointer'), 2000),
    createdAt: isoTime(get('highlightedAt')) || isoTime(get('createdAt')),
    ...extra
  };
}

const lowerKeys = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [headerKey(k), v]));

// The Markdown export, for people who only kept that one: no positions or ISBNs, so these
// are placed by their text alone.
function markdownHighlights(text, maxRows) {
  const rows = [];
  const unescape = (s) => s.replace(/\\([\\`*_{}[\]()#+\-.!|>~<])/g, '$1');
  let title = null;
  let author = null;
  let chapter = null;
  let quote = [];
  let note = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    let m;
    if ((m = /^## (.+)$/.exec(line))) {
      title = unescape(m[1].trim());
      if (title === 'Unknown book') title = null;
      author = null;
      chapter = null;
    } else if ((m = /^\*by (.+)\*$/.exec(line))) author = unescape(m[1]);
    else if ((m = /^### (.+)$/.exec(line))) chapter = unescape(m[1].trim());
    else if (line.startsWith('>')) quote.push(line.replace(/^>\s?/, ''));
    else if ((m = /^Note: (.*)$/.exec(line))) note = m[1];
    else if ((m = /^<sub>(.*)<\/sub>$/.exec(line))) {
      const [, color, , date] = m[1].split(',').map((s) => s.trim());
      const passage = quote.join('\n').replace(/\n{2,}/g, '\n').trim();
      if (rows.length >= maxRows) throw tooLarge();
      rows.push(highlightRow({ book: title, author, chapter, text: passage, note, color, createdat: date ? `${date}T12:00:00.000Z` : null }));
      quote = [];
      note = null;
    } else if (note !== null && line) note += `\n\n${line}`;
  }
  return rows;
}

// ── Book details and reading history ──────────────────────────────────────────────────

const STATUS = { read: 'read', skimmed: 'read', reading: 'reading', rereading: 'reading', on_hold: 'reading', want_to_read: 'want' };

function bookRow(record) {
  const r = lowerKeys(record);
  const rating = num(r.rating);
  return {
    bookId: bookIdOf(r.bookid),
    title: str(r.title),
    author: str(r.authors, 300)?.replace(/;\s*/g, ', ') || null,
    isbn: normalizeIsbn(String(r.isbn13 || '')) || null,
    format: str(r.primaryformat, 16)?.toLowerCase() || null,
    status: STATUS[String(r.readstatus || '').toLowerCase()] || null,
    rating: rating && rating > 0 ? rating : null,
    progress: num(r.readprogress),
    finishedAt: isoTime(r.readfinishedat),
    updatedAt: isoTime(r.readupdatedat) || isoTime(r.readfinishedat) || isoTime(r.readstartedat)
  };
}

function historyRow(record, { json = false } = {}) {
  const r = lowerKeys(record);
  return {
    bookId: bookIdOf(r.bookid),
    title: str(r.title),
    author: str(json ? r.authors : String(r.authors || '').replace(/;\s*/g, ', '), 300),
    format: str(r.format, 16)?.toLowerCase() || null,
    outcome: String(r.outcome || '').toLowerCase(),
    finishedOn: isoDate(json ? r.endedon : r.finishedon),
    rating: num(json ? (r.ratingexact ?? r.rating) : r.rating)
  };
}

// Every column name the readers above use (as headerKey gives it).
const USED_COLUMNS = new Set([
  ...Object.values(HIGHLIGHT_FIELDS).flat(), 'bookid', 'title', 'authors', 'isbn13', 'primaryformat', 'readstatus', 'rating',
  'readprogress', 'readfinishedat', 'readupdatedat', 'readstartedat', 'format', 'outcome', 'finishedon', 'endedon', 'ratingexact'
]);

// ── Telling the files apart ───────────────────────────────────────────────────────────

function notRecognised(name) {
  const err = new PlinthioError('P511');
  err.file = name;
  return err;
}

// One uploaded file → { kind: 'highlights' | 'books' | 'history', rows, meta }. maxRows is
// what is left of the import's row budget.
export function readFile(name, buffer, { maxRows = Infinity } = {}) {
  const text = buffer.toString('utf8').replace(/^﻿/, '');
  const start = text.trimStart();
  if (start.startsWith('[') || start.startsWith('{')) {
    // Every row is an object: far more braces than rows allowed is too large to parse.
    let braces = 0;
    for (let i = 0; i < start.length; i++) if (start.charCodeAt(i) === 123) braces++;
    if (braces > maxRows * 8 + 8) throw tooLarge();
    let data;
    try { data = JSON.parse(start); } catch { throw notRecognised(name); }
    const rowsOf = (list) => {
      if (list.length > maxRows) throw tooLarge();
      return list.filter((d) => d && typeof d === 'object');
    };
    if (Array.isArray(data)) {
      const first = data.find((d) => d && typeof d === 'object') || {};
      if ('outcome' in first && ('endedOn' in first || 'startedOn' in first)) {
        return { kind: 'history', rows: rowsOf(data).map((d) => historyRow(d, { json: true })) };
      }
      if ('text' in first || 'cfi' in first || 'bookTitle' in first) {
        return { kind: 'highlights', rows: rowsOf(data).map((d) => highlightRow(lowerKeys(d))) };
      }
    } else if (data && Array.isArray(data.items)) {
      return { kind: 'books', rows: rowsOf(data.items).map(bookRow), meta: data.meta || {} };
    } else if (data && Array.isArray(data.highlights)) {
      // The older per-book export: the book's title once, highlights without positions.
      const book = str(data.bookTitle);
      return { kind: 'highlights', rows: rowsOf(data.highlights).map((d) => highlightRow(lowerKeys({ ...d, book }))) };
    }
    throw notRecognised(name);
  }
  if (/^# Annotations\b/.test(start)) return { kind: 'highlights', rows: markdownHighlights(start, maxRows) };

  const csv = csvRecords(text, maxRows);
  if (csv) {
    const has = (...keys) => keys.every((k) => csv.header.has(k));
    if (has('finishedon', 'outcome', 'title')) return { kind: 'history', rows: csv.records.map((r) => historyRow(r)) };
    if (has('bookid', 'title') && (csv.header.has('readstatus') || csv.header.has('libraryid'))) {
      return { kind: 'books', rows: csv.records.map(bookRow), meta: csv.meta };
    }
    const any = (names) => names.some((n) => csv.header.has(n));
    if (any(HIGHLIGHT_FIELDS.title) && any(HIGHLIGHT_FIELDS.text)) return { kind: 'highlights', rows: csv.records.map((r) => highlightRow(r)) };
  }
  throw notRecognised(name);
}

// A collection's Export Metadata is named bookorbit-collection-<scope>-<date>; a name the
// person gave the file is kept as the library's name.
function libraryName(fileName) {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  return /^bookorbit-collection-(selected|all-matching)-\d{4}-\d{2}-\d{2}$/i.test(base) || !base ? null : base.slice(0, 200);
}

export default {
  id: 'bookorbit',
  accept: ['.json', '.csv', '.md'],
  readFile,
  // Every file's rows, put together per book. BookOrbit's book id joins the files that have
  // it; the rest join by ISBN or by title and author.
  toBundle(files) {
    const titles = new Map();
    const libraries = [];
    const warnings = [];
    const titleFor = (row) => {
      const key = row.bookId ? `bo:${row.bookId}` : importKey(row);
      if (!titles.has(key)) {
        titles.set(key, { key, bookId: row.bookId, title: row.title, author: row.author, isbn: row.isbn || null, format: null, status: null, finishes: [], progress: null, rating: null, historyRating: null, libraries: [], highlights: [] });
      }
      const t = titles.get(key);
      t.title = t.title || row.title;
      t.author = t.author || row.author;
      t.isbn = t.isbn || row.isbn || null;
      return t;
    };

    for (const file of files) {
      if (file.kind === 'books') {
        const isCollection = (file.meta?.viewType || '') === 'collection';
        const library = isCollection ? { key: `library-${libraries.length + 1}`, name: libraryName(file.name), file: file.name } : null;
        if (library) libraries.push(library);
        for (const row of file.rows) {
          if (!row.title) continue;
          const t = titleFor(row);
          t.format = t.format || row.format;
          if (row.status) t.status = row.status;
          if (row.rating) t.rating = row.rating;
          if (row.status === 'read' && row.finishedAt) t.finishedAt = row.finishedAt.slice(0, 10);
          if (row.status === 'reading' && row.progress > 0 && row.progress < 100) t.progress = { percent: row.progress, updatedAt: row.updatedAt };
          if (library && !t.libraries.includes(library.key)) t.libraries.push(library.key);
        }
      } else if (file.kind === 'history') {
        for (const row of file.rows) {
          if (!row.title || !['completed', 'skimmed'].includes(row.outcome)) continue;
          const t = titleFor(row);
          t.format = t.format || row.format;
          if (row.finishedOn && !t.finishes.includes(row.finishedOn)) {
            t.finishes.push(row.finishedOn);
            // The latest read's rating is the one that stands.
            if (row.rating > 0 && row.finishedOn >= (t.latestRead || '')) { t.historyRating = row.rating; t.latestRead = row.finishedOn; }
          }
          t.status = t.status || 'read';
        }
      } else if (file.kind === 'highlights') {
        // The export stops at 5,000 without saying so.
        if (file.rows.length === 5000) warnings.push({ code: 'highlightLimit', file: file.name });
        for (const row of file.rows) {
          if (!row.title) continue;
          titleFor(row).highlights.push(row);
        }
      }
    }

    // Rows without BookOrbit's id join a book that has one when the ISBN or title matches
    // (the first such book, looked up by key so a large library stays quick).
    const byIsbn = new Map();
    const byTitle = new Map();
    for (const o of titles.values()) {
      if (!o.bookId) continue;
      if (o.isbn && !byIsbn.has(o.isbn)) byIsbn.set(o.isbn, o);
      const k = titleAuthorKey(o);
      if (!byTitle.has(k)) byTitle.set(k, o);
    }
    for (const [key, t] of titles) {
      if (t.bookId) continue;
      const same = (t.isbn && byIsbn.get(t.isbn)) || byTitle.get(titleAuthorKey(t));
      if (!same) continue;
      same.highlights.push(...t.highlights);
      for (const d of t.finishes) if (!same.finishes.includes(d)) same.finishes.push(d);
      same.status = same.status || t.status;
      same.historyRating = same.historyRating ?? t.historyRating;
      titles.delete(key);
    }

    return {
      warnings,
      libraries,
      titles: [...titles.values()].map((t) => {
        const finishes = [...t.finishes];
        // Book details give the last finish as a UTC time, the history as a local date; the
        // same read can land a day apart.
        if (t.finishedAt && !finishes.some((d) => Math.abs(Date.parse(d) - Date.parse(t.finishedAt)) <= 86400000)) finishes.push(t.finishedAt);
        const rating = t.historyRating ?? t.rating;
        return {
          key: t.key,
          title: t.title,
          author: t.author,
          isbn: t.isbn,
          mediaType: t.format ? mediaTypeForFormat(t.format) : null,
          status: t.status,
          finishes: finishes.sort(),
          progress: t.status === 'reading' ? t.progress : null,
          rating: rating > 0 ? Math.min(5, Math.max(0.5, Math.round(rating * 2) / 2)) : null,
          libraries: t.libraries,
          highlights: t.highlights
        };
      })
    };
  }
};
