// KOReader's files: the Lua tables it keeps beside each book (book.sdr/metadata.epub.lua), and
// the statistics plugin's statistics.sqlite3. The Lua is read by a small parser that only knows
// literals and tables, so nothing in an uploaded file is ever run.

import { fileError } from './_files.js';
import { cleanText, isoTime, toNumber } from '../model.js';
import { highlightColor } from './bookorbit.js';

// ── Lua tables ────────────────────────────────────────────────────────────────────────

const ESCAPES = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', '"': '"', "'": "'", '\n': '\n' };
const NUMBER = /-?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;
const LONG_OPEN = /\[(=*)\[/y;

// Code points as UTF-8 bytes, one character per byte, like the rest of the parsed text.
const utf8Bytes = (cp) => Buffer.from(String.fromCodePoint(cp), 'utf8').toString('latin1');
const utf8 = (bytes) => Buffer.from(bytes, 'latin1').toString('utf8');

// `return { ... }` as written by KOReader's dump → plain objects (no prototype) whose keys are
// strings: ["title"] is "title", [1] is "1". Strings are decoded as UTF-8 at the end, since Lua
// escapes (\ddd) stand for bytes. Throws P511 for anything else, P512 past the limits.
export function parseLua(buffer, { file = null, maxDepth = 40, maxValues = 500000 } = {}) {
  const src = buffer.toString('latin1');
  let i = 0;
  let values = 0;
  const fail = () => fileError('P511', file);

  const longBracket = () => {
    LONG_OPEN.lastIndex = i;
    const m = LONG_OPEN.exec(src);
    if (!m) return null;
    const close = `]${m[1]}]`;
    const end = src.indexOf(close, i + m[0].length);
    if (end < 0) throw fail();
    let body = src.slice(i + m[0].length, end);
    // A line break right after the opening bracket isn't part of the string.
    body = body.replace(/^\r?\n/, '');
    i = end + close.length;
    return body;
  };

  const skip = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src.startsWith('--', i)) {
        i += 2;
        if (longBracket() !== null) continue;
        const nl = src.indexOf('\n', i);
        i = nl < 0 ? src.length : nl + 1;
        continue;
      }
      return;
    }
  };

  const string = (quote) => {
    let out = '';
    i++;
    for (;;) {
      if (i >= src.length) throw fail();
      const c = src[i];
      if (c === quote) { i++; return out; }
      if (c === '\n') throw fail();
      if (c !== '\\') { out += c; i++; continue; }
      const e = src[i + 1];
      i += 2;
      if (e in ESCAPES) out += ESCAPES[e];
      else if (e === '\r') { out += '\n'; if (src[i] === '\n') i++; }
      else if (e === 'z') { while (i < src.length && /\s/.test(src[i])) i++; }
      else if (e === 'x' && /^[0-9a-fA-F]{2}$/.test(src.slice(i, i + 2))) { out += String.fromCharCode(parseInt(src.slice(i, i + 2), 16)); i += 2; }
      else if (e === 'u' && src[i] === '{') {
        const end = src.indexOf('}', i);
        const cp = parseInt(src.slice(i + 1, end), 16);
        if (end < 0 || !(cp >= 0 && cp <= 0x10ffff)) throw fail();
        out += utf8Bytes(cp);
        i = end + 1;
      } else if (/\d/.test(e)) {
        const digits = /^\d{1,3}/.exec(src.slice(i - 1, i + 2))[0];
        const byte = Number(digits);
        if (byte > 255) throw fail();
        out += String.fromCharCode(byte);
        i += digits.length - 1;
      } else throw fail();
    }
  };

  const value = (depth) => {
    if (++values > maxValues || depth > maxDepth) throw fileError('P512', file);
    skip();
    const c = src[i];
    if (c === '{') return table(depth);
    if (c === '"' || c === "'") return utf8(string(c));
    if (c === '[') {
      const body = longBracket();
      if (body === null) throw fail();
      return utf8(body);
    }
    NUMBER.lastIndex = i;
    const num = NUMBER.exec(src);
    if (num) {
      i += num[0].length;
      const n = Number(num[0]);
      if (!Number.isFinite(n)) throw fail();
      return n;
    }
    NAME.lastIndex = i;
    const name = NAME.exec(src)?.[0];
    if (name === 'true' || name === 'false' || name === 'nil') {
      i += name.length;
      return name === 'nil' ? null : name === 'true';
    }
    throw fail();
  };

  const table = (depth) => {
    const out = Object.create(null);
    let next = 1;
    i++;
    for (;;) {
      skip();
      if (src[i] === '}') { i++; return out; }
      let key;
      LONG_OPEN.lastIndex = i;
      if (src[i] === '[' && !LONG_OPEN.test(src)) {
        i++;
        key = value(depth + 1);
        skip();
        if (src[i] !== ']') throw fail();
        i++;
        skip();
        if (src[i] !== '=') throw fail();
        i++;
      } else {
        NAME.lastIndex = i;
        const name = NAME.exec(src)?.[0];
        const after = name ? src.slice(i + name.length).match(/^\s*=(?!=)/) : null;
        if (after) {
          key = name;
          i += name.length + after[0].length;
        } else key = next++;
      }
      const v = value(depth + 1);
      if (key === null || typeof key === 'object') throw fail();
      if (v !== null) out[String(key)] = v;
      skip();
      if (src[i] === ',' || src[i] === ';') i++;
      else if (src[i] !== '}') throw fail();
    }
  };

  if (src.startsWith('\xEF\xBB\xBF')) i = 3;
  skip();
  if (!src.startsWith('return', i)) throw fail();
  i += 'return'.length;
  const result = value(0);
  skip();
  if (i < src.length) throw fail();
  return result;
}

const isTable = (v) => v !== null && typeof v === 'object';

// A Lua list ([1], [2], … or values without keys), in order.
export function luaList(t) {
  if (!isTable(t)) return [];
  const out = [];
  for (let n = 1; String(n) in t; n++) out.push(t[String(n)]);
  return out;
}

// ── Book settings (the .sdr sidecar) ──────────────────────────────────────────────────

const SIDECAR_KEYS = ['doc_props', 'summary', 'annotations', 'bookmarks', 'percent_finished', 'partial_md5_checksum', 'doc_path'];
export const looksLikeLua = (buffer) => /^(?:\xEF\xBB\xBF)?\s*(?:--[^\n]*\n\s*)*return\s*\{/.test(buffer.subarray(0, 4096).toString('latin1'));

// KOReader writes local times as "2024-05-01 10:11:12".
const localTime = (v) => (typeof v === 'string' ? isoTime(v.trim().replace(' ', 'T')) : null);
const md5Of = (v) => (/^[0-9a-f]{32}$/i.test(String(v || '')) ? String(v).toLowerCase() : null);
// Several authors are one per line.
export const authorsOf = (v) => cleanText(typeof v === 'string' ? v.split('\n').map((a) => a.trim()).filter(Boolean).join(', ') : null, 300);
const extensionOf = (p) => /\.([a-z0-9]{1,8})$/i.exec(String(p || ''))?.[1].toLowerCase() || null;
// metadata.epub.lua is the sidecar of an EPUB.
const sidecarFormat = (name) => /metadata\.([a-z0-9]{1,8})\.lua$/i.exec(String(name || ''))?.[1].toLowerCase() || null;

// A highlight as the reader takes it. Positions in a reflowing book are xpointers, which
// placing the highlight checks against its text; a PDF's are page coordinates, kept out.
function highlight(a) {
  return {
    text: cleanText(a.text, 10000),
    note: cleanText(a.note, 5000),
    color: highlightColor(a.color),
    chapter: cleanText(a.chapter),
    createdAt: localTime(a.datetime),
    xpointer: typeof a.pos0 === 'string' ? a.pos0.slice(0, 2000) : null
  };
}

// A page bookmark: a page number in PDFs and comics. A reflowing book's is an xpointer, which
// the reader can't open at, so it carries no position and is counted as not placed.
function bookmark(b) {
  const page = toNumber(b.page);
  return {
    ...(Number.isInteger(page) && page > 0 ? { page } : {}),
    title: cleanText(b.chapter, 300),
    note: cleanText(b.note, 5000),
    createdAt: localTime(b.datetime)
  };
}

// Annotations since 2024: highlights carry pos0 (and a drawer); a page bookmark has neither.
function fromAnnotations(list) {
  const highlights = [];
  const bookmarks = [];
  for (const a of list.filter(isTable)) {
    if (a.pos0 !== undefined || a.drawer !== undefined) highlights.push(highlight(a));
    else bookmarks.push(bookmark(a));
  }
  return { highlights, bookmarks };
}

// Before 2024 every highlight was also a bookmark, flagged highlighted, with the passage in
// `notes` and the person's note in `text`. Where no note was written, `text` was the passage
// again, or a line KOReader made up ("Page 12 <passage> @ <time>"), which isn't a note.
function fromOldBookmarks(list) {
  const highlights = [];
  const bookmarks = [];
  for (const b of list.filter(isTable)) {
    const passage = typeof b.notes === 'string' ? b.notes : '';
    const own = typeof b.text === 'string' && b.text !== passage && !(b.datetime && b.text.endsWith(` @ ${b.datetime}`) && b.text.includes(passage));
    const note = own ? b.text : null;
    if (b.highlighted) highlights.push(highlight({ ...b, text: passage, note }));
    else bookmarks.push(bookmark({ ...b, note }));
  }
  return { highlights, bookmarks };
}

const STATUS = { complete: 'read', reading: 'reading' };

// One metadata.<ext>.lua → a book row, or null when the table isn't KOReader's. `entry` is the
// file's place in an archive: under hashdocsettings the folder is named by the book's hash.
export function sidecarRow(buffer, { file, entry = '' }) {
  const t = parseLua(buffer, { file });
  if (!isTable(t) || !SIDECAR_KEYS.some((k) => k in t)) return null;
  const props = isTable(t.doc_props) ? t.doc_props : (isTable(t.stats) ? t.stats : {});
  const summary = isTable(t.summary) ? t.summary : {};
  const { highlights, bookmarks } = isTable(t.annotations) ? fromAnnotations(luaList(t.annotations)) : fromOldBookmarks(luaList(t.bookmarks));
  const hashFolder = /(?:^|\/)([0-9a-f]{32})\.sdr\//i.exec(entry)?.[1];
  const percent = toNumber(t.percent_finished);
  const page = toNumber(t.last_page);
  const rating = toNumber(summary.rating);
  return {
    from: 'sidecar',
    md5: md5Of(t.partial_md5_checksum) || md5Of(hashFolder),
    title: cleanText(props.title),
    author: authorsOf(props.authors),
    series: cleanText(props.series),
    volume: toNumber(props.series_index),
    path: cleanText(t.doc_path, 2000),
    format: sidecarFormat(entry || file) || extensionOf(t.doc_path),
    status: STATUS[summary.status] || null,
    abandoned: summary.status === 'abandoned',
    statusDate: typeof summary.modified === 'string' ? summary.modified : null,
    rating: rating >= 1 && rating <= 5 ? rating : null,
    percent: percent !== null && percent >= 0 && percent <= 1 ? percent * 100 : null,
    page: Number.isInteger(page) && page > 0 ? page : null,
    highlights: highlights.filter((h) => h.text),
    bookmarks
  };
}

// ── Reading statistics ────────────────────────────────────────────────────────────────

const iso = (epoch) => (epoch > 0 ? new Date(epoch * 1000).toISOString() : null);

// statistics.sqlite3 → a row per book: when it was last opened, where the reader last was,
// when the last page was reached (a finish, once at least half the book was read), and the
// time read in each hour, as Plinthio keeps reading time.
export async function statisticsRows(db, { file, maxRows }) {
  const tables = await db.tables();
  if (!tables.has('book')) throw fileError('P511', file);
  const cols = await db.columns('book');
  if (!['id', 'title', 'md5'].every((c) => cols.has(c))) throw fileError('P511', file);
  const has = (c) => (cols.has(c) ? c : 'NULL');
  const books = await db.all(`SELECT id, title, ${has('authors')} AS authors, md5, ${has('last_open')} AS last_open,
    ${has('pages')} AS pages, ${has('total_read_pages')} AS total_read_pages FROM book LIMIT ?`, [Math.min(maxRows + 1, Number.MAX_SAFE_INTEGER)]);
  if (books.length > maxRows) throw fileError('P512', file);

  const pageCols = tables.has('page_stat_data') ? await db.columns('page_stat_data') : new Set();
  const pages = ['id_book', 'page', 'start_time', 'duration', 'total_pages'].every((c) => pageCols.has(c));
  const last = new Map();
  const ends = new Map();
  const hours = new Map();
  if (pages) {
    // SQLite gives a bare column the values of the row MAX picked: the latest page read.
    for (const r of await db.all('SELECT id_book, page, total_pages, MAX(start_time) AS at FROM page_stat_data GROUP BY id_book')) last.set(r.id_book, r);
    for (const r of await db.all('SELECT id_book, MAX(start_time) AS at FROM page_stat_data WHERE total_pages > 0 AND page >= total_pages GROUP BY id_book')) ends.set(r.id_book, r.at);
    const { n } = await db.get('SELECT COUNT(*) AS n FROM (SELECT 1 FROM page_stat_data WHERE duration > 0 GROUP BY id_book, start_time / 3600)');
    if (n + books.length > maxRows) throw fileError('P512', file);
    const rows = await db.all(`SELECT id_book, (start_time / 3600) * 3600 AS hour, SUM(duration) AS seconds, COUNT(DISTINCT page) AS pages
      FROM page_stat_data WHERE duration > 0 GROUP BY id_book, start_time / 3600`);
    for (const r of rows) {
      if (!(r.hour > 0)) continue;
      if (!hours.has(r.id_book)) hours.set(r.id_book, []);
      hours.get(r.id_book).push({ hour: iso(r.hour).slice(0, 13).replace('T', ' ') + ':00:00', seconds: r.seconds, pages: r.pages });
    }
  }

  return books.map((b) => {
    const at = last.get(b.id);
    const readEnough = b.pages > 0 && b.total_read_pages >= b.pages / 2;
    return {
      from: 'stats',
      md5: md5Of(b.md5),
      title: cleanText(b.title),
      author: authorsOf(b.authors),
      lastOpen: iso(b.last_open),
      position: at && at.total_pages > 0 ? { percent: Math.min(100, (at.page / at.total_pages) * 100), updatedAt: iso(at.at) } : null,
      finishedAt: readEnough && ends.has(b.id) ? iso(ends.get(b.id)) : null,
      readingTime: hours.get(b.id) || []
    };
  });
}
