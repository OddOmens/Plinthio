// A calibre library's database, metadata.db (in the library folder), and Calibre-Web's own,
// app.db (in its config folder; Calibre-Web Automated keeps the same tables). metadata.db
// holds the books: titles, authors, ISBNs, formats, ratings, tags, any "read" custom column
// the person made, and the e-book viewer's highlights. app.db holds each Calibre-Web
// account's read status, Kobo sync progress, shelves and archived books, but names books
// only by calibre's id, so it's read together with the metadata.db of the library it serves.
// Both schemas change over the years, so each table and column is looked for before use.

import { isSqlite, withSqlite, fileError } from './_files.js';
import { highlightColor } from './bookorbit.js';
import { mediaTypeForFormat, cleanText, isoDate, isoTime, toNumber, starsFrom } from '../model.js';

// The copy a book is matched by when it has several: the one most likely read in Plinthio.
const FORMAT_ORDER = ['epub', 'kepub', 'azw3', 'mobi', 'pdf', 'cbz', 'cbr', 'cb7', 'm4b', 'm4a', 'mp3'];
const formatRank = (f) => {
  const i = FORMAT_ORDER.indexOf(String(f.format).toLowerCase());
  return i === -1 ? FORMAT_ORDER.length : i;
};
// Custom columns are named by the person, so these are the names people (and plugins like
// Goodreads Sync and Kobo Utilities) give them, by lookup name without the "#".
const READ_LABEL = /^(read|is_?read|have_?read|been_?read|finished|completed)$/;
const DATE_READ_LABEL = /^(date_?read|read_?date|date_?finished|finished_?(on|date)?|date_?completed|completed_?(on|date))$/;
const PERCENT_LABEL = /^(percent_?read|read_?percent|progress|reading_?progress|kobo_?percent_?read)$/;
// More tags than this are a genre list from metadata downloads, not shelves anyone keeps.
export const MAX_TAG_LIBRARIES = 30;
// Calibre-Web's own name for the books an account archived.
const ARCHIVED = 'Archived Books';
// Calibre-Web's built-in Guest account (constants.ROLE_ANONYMOUS).
const ROLE_ANONYMOUS = 32;

// Both apps write UTC, Calibre-Web mostly without a zone.
const utcTime = (v) => {
  const s = String(v || '').trim().replace(' ', 'T');
  if (!s) return null;
  return isoTime(/(?:z|[+-]\d{2}:?\d{2})$/i.test(s) ? s : `${s}Z`);
};
// calibre stores "no date" as the year 101.
const calibreDate = (v) => {
  const d = isoDate(utcTime(v));
  return d && d >= '1900' ? d : null;
};

async function usable(db, tables, table, columns) {
  if (!tables.has(table)) return false;
  const have = await db.columns(table);
  return columns.every((c) => have.has(c));
}

// ── metadata.db ───────────────────────────────────────────────────────────────────────

async function customColumns(db, tables) {
  if (!(await usable(db, tables, 'custom_columns', ['id', 'label', 'datatype']))) return [];
  const deleted = (await db.columns('custom_columns')).has('mark_for_delete') ? 'WHERE mark_for_delete = 0' : '';
  const columns = await db.all(`SELECT id, label, datatype FROM custom_columns ${deleted} ORDER BY id`);
  // Booleans, dates and numbers keep one value per book in custom_column_<id> itself.
  const out = [];
  for (const c of columns) {
    if (!Number.isInteger(c.id) || !(await usable(db, tables, `custom_column_${c.id}`, ['book', 'value']))) continue;
    out.push({ id: c.id, label: String(c.label || '').toLowerCase(), datatype: c.datatype });
  }
  return out;
}

const valuesOf = async (db, column) => new Map((await db.all(`SELECT book, value FROM "custom_column_${column.id}"`)).map((r) => [r.book, r.value]));

// The viewer's highlights, from calibre 5 on: JSON per highlight, with the passage, its note,
// colour and chapter. Its positions are calibre's own, so passages are placed by their text.
function highlightOf(data) {
  let a;
  try {
    a = JSON.parse(data);
  } catch {
    return null;
  }
  if (!a || a.type !== 'highlight' || a.removed) return null;
  const text = cleanText(a.highlighted_text, 10000);
  if (!text) return null;
  const style = a.style && typeof a.style === 'object' ? a.style : {};
  const chapters = Array.isArray(a.toc_family_titles) ? a.toc_family_titles : [];
  return {
    text,
    note: cleanText(a.notes, 5000),
    // An underline or strike-through is a highlight too, in the reader's default colour.
    color: style.kind === 'color' ? highlightColor(style.which || style['background-color']) : 'yellow',
    chapter: cleanText(chapters[chapters.length - 1]),
    createdAt: utcTime(a.timestamp)
  };
}

// The viewer's highlights, and those made in calibre's content server as one named reader
// (or none). Several named readers mean a shared library, whose highlights aren't all yours.
async function readHighlights(db, tables) {
  if (!(await usable(db, tables, 'annotations', ['book', 'annot_type', 'annot_data', 'user_type', 'user']))) return { byBook: new Map(), otherReaders: false };
  const readers = new Set((await db.all("SELECT DISTINCT user FROM annotations WHERE user_type = 'web' AND user != '*'")).map((r) => r.user));
  const shared = readers.size > 1;
  const order = (await db.columns('annotations')).has('timestamp') ? 'ORDER BY timestamp' : '';
  const rows = await db.all(`SELECT book, annot_data AS data FROM annotations WHERE annot_type = 'highlight'
    AND (user_type = 'local' OR (user_type = 'web' AND ${shared ? "user = '*'" : '1'})) ${order}`);
  const byBook = new Map();
  for (const r of rows) {
    const h = highlightOf(r.data);
    if (!h) continue;
    if (!byBook.has(r.book)) byBook.set(r.book, []);
    byBook.get(r.book).push(h);
  }
  return { byBook, otherReaders: shared };
}

async function readLibrary(db, tables, name, maxRows) {
  if (!(await usable(db, tables, 'books', ['id', 'title']))) throw fileError('P511', name);
  const bookCols = await db.columns('books');
  const { n: bookCount } = await db.get('SELECT COUNT(*) AS n FROM books');
  const { n: noteCount } = tables.has('annotations') ? await db.get('SELECT COUNT(*) AS n FROM annotations') : { n: 0 };
  if (bookCount + noteCount > maxRows) throw fileError('P512', name);

  const col = (c) => (bookCols.has(c) ? c : `NULL AS ${c}`);
  const books = await db.all(`SELECT id, title, ${col('uuid')}, ${col('path')}, ${col('isbn')}, ${col('series_index')} FROM books`);
  const many = async (table, sql) => {
    const out = new Map();
    if (!(await usable(db, tables, table, ['book']))) return out;
    for (const r of await db.all(sql)) {
      if (!out.has(r.book)) out.set(r.book, []);
      out.get(r.book).push(r);
    }
    return out;
  };
  const authors = await many('books_authors_link', 'SELECT l.book, a.name FROM books_authors_link l JOIN authors a ON a.id = l.author ORDER BY l.book, l.id');
  const isbns = await many('identifiers', "SELECT book, val FROM identifiers WHERE LOWER(type) = 'isbn'");
  const formats = await many('data', 'SELECT book, format, name FROM data');
  const ratings = tables.has('ratings') ? await many('books_ratings_link', 'SELECT l.book, r.rating FROM books_ratings_link l JOIN ratings r ON r.id = l.rating') : new Map();
  const tags = tables.has('tags') ? await many('books_tags_link', 'SELECT l.book, t.name FROM books_tags_link l JOIN tags t ON t.id = l.tag ORDER BY t.name') : new Map();
  const series = tables.has('series') ? await many('books_series_link', 'SELECT l.book, s.name FROM books_series_link l JOIN series s ON s.id = l.series') : new Map();

  const custom = await customColumns(db, tables);
  const bools = custom.filter((c) => c.datatype === 'bool');
  const flags = new Map();
  for (const c of bools) {
    for (const [book, value] of await valuesOf(db, c)) {
      if (!value) continue;
      if (!flags.has(book)) flags.set(book, []);
      flags.get(book).push(c.id);
    }
  }
  const dateColumn = custom.find((c) => c.datatype === 'datetime' && DATE_READ_LABEL.test(c.label));
  const percentColumn = custom.find((c) => (c.datatype === 'int' || c.datatype === 'float') && PERCENT_LABEL.test(c.label));
  const datesRead = dateColumn ? await valuesOf(db, dateColumn) : new Map();
  const percents = percentColumn ? await valuesOf(db, percentColumn) : new Map();
  const { byBook: highlights, otherReaders } = await readHighlights(db, tables);

  const rows = books.map((b) => {
    const file = (formats.get(b.id) || []).filter((f) => f.format && f.name).sort((x, y) => formatRank(x) - formatRank(y))[0];
    const ext = file ? String(file.format).toLowerCase() : null;
    const percent = toNumber(percents.get(b.id));
    const inSeries = series.get(b.id)?.[0]?.name;
    return {
      id: b.id,
      uuid: cleanText(b.uuid, 64),
      title: cleanText(b.title),
      author: cleanText((authors.get(b.id) || []).map((a) => a.name).join(' & '), 300),
      isbn: cleanText(isbns.get(b.id)?.[0]?.val || b.isbn, 32),
      mediaType: ext ? mediaTypeForFormat(ext) : null,
      path: file && b.path ? `${b.path}/${file.name}.${ext}` : null,
      series: cleanText(inSeries),
      volume: inSeries ? toNumber(b.series_index) : null,
      rating: starsFrom(ratings.get(b.id)?.[0]?.rating, 10),
      tags: (tags.get(b.id) || []).map((t) => cleanText(t.name, 200)).filter(Boolean),
      flags: flags.get(b.id) || [],
      dateRead: calibreDate(datesRead.get(b.id)),
      percent: percent !== null && percent > 0 ? Math.min(100, percent) : null,
      highlights: highlights.get(b.id) || []
    };
  }).filter((r) => r.title);
  const readColumn = bools.find((c) => READ_LABEL.test(c.label))?.id ?? null;
  return { kind: 'library', rows, meta: { readColumn, otherReaders } };
}

// ── Calibre-Web's app.db ──────────────────────────────────────────────────────────────

// Each account's reading, one row per account and book. Only the account's id, name and
// role are read from its table, never its password or e-mail.
async function readCalibreWeb(db, tables, name, maxRows) {
  if (!(await usable(db, tables, 'user', ['id', 'name']))) throw fileError('P511', name);
  const reads = await usable(db, tables, 'book_read_link', ['book_id', 'user_id', 'read_status']);
  const shelves = (await usable(db, tables, 'shelf', ['id', 'name', 'user_id'])) && (await usable(db, tables, 'book_shelf_link', ['book_id', 'shelf']));
  const archived = await usable(db, tables, 'archived_book', ['book_id', 'user_id', 'is_archived']);
  const kobo = (await usable(db, tables, 'kobo_reading_state', ['id', 'user_id', 'book_id']))
    && (await usable(db, tables, 'kobo_bookmark', ['kobo_reading_state_id', 'progress_percent']));
  if (!reads && !shelves) throw fileError('P511', name);

  let total = 0;
  for (const [ok, table] of [[reads, 'book_read_link'], [shelves, 'book_shelf_link'], [archived, 'archived_book'], [kobo, 'kobo_reading_state']]) {
    if (ok) total += (await db.get(`SELECT COUNT(*) AS n FROM "${table}"`)).n;
  }
  if (total > maxRows) throw fileError('P512', name);

  const entries = new Map();
  const entry = (account, bookId) => {
    const key = `${account}|${bookId}`;
    if (!entries.has(key)) entries.set(key, { account, bookId, status: null, changedAt: null, progress: null, shelves: [], archived: false });
    return entries.get(key);
  };
  if (reads) {
    const changed = (await db.columns('book_read_link')).has('last_modified') ? 'last_modified' : 'NULL';
    for (const r of await db.all(`SELECT user_id, book_id, read_status, ${changed} AS changed FROM book_read_link`)) {
      const status = { 1: 'read', 2: 'reading' }[toNumber(r.read_status)];
      if (!status) continue;
      Object.assign(entry(r.user_id, r.book_id), { status, changedAt: utcTime(r.changed) });
    }
  }
  if (kobo) {
    const changed = (await db.columns('kobo_bookmark')).has('last_modified') ? 'b.last_modified' : 'NULL';
    const rows = await db.all(`SELECT s.user_id, s.book_id, b.progress_percent AS percent, ${changed} AS changed
      FROM kobo_reading_state s JOIN kobo_bookmark b ON b.kobo_reading_state_id = s.id`);
    for (const r of rows) {
      const percent = toNumber(r.percent);
      if (percent > 0) entry(r.user_id, r.book_id).progress = { percent: Math.min(100, percent), updatedAt: utcTime(r.changed) };
    }
  }
  // An account's own shelves; a public shelf someone else made is theirs.
  if (shelves) {
    for (const r of await db.all('SELECT s.user_id, l.book_id, s.name FROM book_shelf_link l JOIN shelf s ON s.id = l.shelf')) {
      const shelf = cleanText(r.name, 200);
      const e = shelf && entry(r.user_id, r.book_id);
      if (e && !e.shelves.includes(shelf)) e.shelves.push(shelf);
    }
  }
  if (archived) {
    for (const r of await db.all('SELECT user_id, book_id FROM archived_book WHERE is_archived = 1')) entry(r.user_id, r.book_id).archived = true;
  }

  const role = (await db.columns('user')).has('role') ? 'role' : '0 AS role';
  const withData = new Set([...entries.values()].map((e) => e.account));
  const accounts = (await db.all(`SELECT id, name, ${role} FROM "user" ORDER BY id`))
    .filter((u) => withData.has(u.id) && !(toNumber(u.role) & ROLE_ANONYMOUS))
    .map((u) => ({ id: u.id, name: cleanText(u.name, 200) || '' }));
  const people = new Set(accounts.map((a) => a.id));
  // Calibre-Web can keep the read status in a calibre custom column instead of its own table.
  let readColumn = null;
  if (await usable(db, tables, 'settings', ['config_read_column'])) {
    const id = toNumber((await db.get('SELECT config_read_column AS id FROM settings LIMIT 1'))?.id);
    if (Number.isInteger(id) && id > 0) readColumn = id;
  }
  return { kind: 'calibreWeb', rows: [...entries.values()].filter((e) => people.has(e.account)), meta: { accounts, readColumn } };
}

export async function readFile(name, buffer, { maxRows = Infinity } = {}) {
  if (!isSqlite(buffer)) throw fileError('P511', name);
  return withSqlite(buffer, async (db) => {
    const tables = await db.tables();
    if (tables.has('books') && tables.has('books_authors_link')) return readLibrary(db, tables, name, maxRows);
    if (tables.has('user') && (tables.has('book_read_link') || tables.has('shelf'))) return readCalibreWeb(db, tables, name, maxRows);
    throw fileError('P511', name);
  }, { file: name });
}

// The account whose reading comes over: the only one with any, or the one named like the
// person importing.
function accountFor(accounts, username) {
  const same = username ? accounts.filter((a) => a.name.toLowerCase() === String(username).toLowerCase()) : [];
  if (same.length === 1) return same[0];
  return accounts.length === 1 ? accounts[0] : null;
}

export function toBundle(files, { username = null } = {}) {
  const libraryFiles = files.filter((f) => f.kind === 'library');
  const warnings = [];
  const libraries = new Map();
  const named = (name, file) => {
    const key = `list:${name.toLowerCase()}`;
    if (!libraries.has(key)) libraries.set(key, { key, name, file });
    return key;
  };

  // Calibre-Web numbers books as the one library it serves does, so its reading joins that
  // library's books; with two libraries there's no telling which.
  const web = new Map();
  let readColumn = null;
  for (const f of files.filter((x) => x.kind === 'calibreWeb')) {
    if (libraryFiles.length !== 1) {
      warnings.push({ code: libraryFiles.length ? 'manyLibraries' : 'needsLibrary', file: f.name });
      continue;
    }
    readColumn = f.meta.readColumn ?? readColumn;
    const account = accountFor(f.meta.accounts, username);
    if (!account) {
      if (f.meta.accounts.length) warnings.push({ code: 'manyAccounts', file: f.name });
      continue;
    }
    for (const r of f.rows) if (r.account === account.id) web.set(r.bookId, { ...r, file: f.name });
  }

  const titles = [];
  for (const lib of libraryFiles) {
    const tagCount = new Set(lib.rows.flatMap((b) => b.tags.map((t) => t.toLowerCase()))).size;
    const useTags = tagCount <= MAX_TAG_LIBRARIES;
    if (!useTags) warnings.push({ code: 'manyTags', file: lib.name });
    if (lib.meta.otherReaders) warnings.push({ code: 'otherReaders', file: lib.name });
    const column = readColumn ?? lib.meta.readColumn;
    for (const b of lib.rows) {
      const w = web.get(b.id);
      // Read in either app counts; Calibre-Web's own "in progress" only when not.
      const read = b.flags.includes(column) || !!b.dateRead || w?.status === 'read' || b.percent >= 100;
      const reading = !read && (w?.status === 'reading' || b.percent > 0);
      const finished = b.dateRead || (w?.status === 'read' ? isoDate(w.changedAt) : null);
      const keys = [
        ...(useTags ? b.tags.map((t) => named(t, lib.name)) : []),
        ...(w?.shelves || []).map((s) => named(s, w.file)),
        // Archived books get a library named as Calibre-Web names that list; a library
        // without a name would show as new on every re-import.
        ...(w?.archived ? [named(ARCHIVED, w.file)] : [])
      ];
      const title = {
        key: `calibre:${b.uuid || b.id}`,
        title: b.title,
        author: b.author,
        isbn: b.isbn,
        mediaType: b.mediaType,
        path: b.path,
        series: b.series,
        volume: b.volume,
        status: read ? 'read' : reading ? 'reading' : null,
        finishes: read && finished ? [finished] : [],
        progress: reading ? (w?.progress || (b.percent ? { percent: b.percent } : null)) : null,
        rating: b.rating,
        libraries: [...new Set(keys)],
        highlights: b.highlights
      };
      // Most of a library is books never opened, rated or shelved: they bring nothing.
      if (title.status || title.rating || title.libraries.length || title.highlights.length) titles.push(title);
    }
  }
  return { titles, libraries: [...libraries.values()], warnings };
}

export default {
  id: 'calibre',
  group: 'servers',
  ns: 'importServers',
  input: 'files',
  accept: ['.db'],
  maxFileBytes: 128 * 1024 * 1024,
  readFile,
  toBundle
};
