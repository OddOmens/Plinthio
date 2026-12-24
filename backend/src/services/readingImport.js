// Moving a reading history in and out: Goodreads-style CSV, which Goodreads, StoryGraph,
// Hardcover and BookOrbit export and import, and Hardcover's API.

import crypto from 'crypto';
import { normalizeTitle, authorKey } from './companions.js';
import { normalizeIsbn } from './bookMetadata.js';
import { fetchJson } from './providerHttp.js';

// RFC 4180: quoted fields may hold commas, quotes ("") and line breaks. Fields are sliced
// from the text rather than built a character at a time, which would make a long cell a rope
// many times its size. Past maxRows rows, or maxColumns cells in one row, it stops with a
// RangeError.
export function parseCsv(text, { maxRows = Infinity, maxColumns = Infinity } = {}) {
  const rows = [];
  let row = [];
  let field = '';
  const s = String(text || '').replace(/^\uFEFF/, '');
  const endField = () => {
    if (row.length >= maxColumns) throw new RangeError('Too many CSV columns');
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') {
      if (rows.length >= maxRows) throw new RangeError('Too many CSV rows');
      rows.push(row);
    }
    row = [];
  };
  const delimiter = /[,\r\n]/g;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' && field === '') {
      let close = i + 1;
      while ((close = s.indexOf('"', close)) >= 0 && s[close + 1] === '"') close += 2;
      if (close < 0) close = s.length;
      field = s.slice(i + 1, close).replaceAll('""', '"');
      i = close + 1;
    } else if (c === ',') {
      endField();
      i++;
    } else if (c === '\n' || c === '\r') {
      endRow();
      i += c === '\r' && s[i + 1] === '\n' ? 2 : 1;
    } else {
      delimiter.lastIndex = i;
      const next = delimiter.exec(s)?.index ?? s.length;
      field += s.slice(i, next);
      i = next;
    }
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

const csvCell = (value) => {
  const v = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

export function toCsv(rows) {
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

// Goodreads writes ISBNs as ="0123456789" so spreadsheets keep the zeros.
const cleanIsbn = (v) => normalizeIsbn(String(v || '').replace(/^="?|"$/g, '').trim());

const SHELF_ALIASES = {
  read: 'read', finished: 'read',
  'currently-reading': 'reading', reading: 'reading', 'in-progress': 'reading',
  'to-read': 'want', 'want-to-read': 'want', 'want to read': 'want', planned: 'want',
  'did-not-finish': 'dnf', dnf: 'dnf', abandoned: 'dnf'
};

// Header names vary by exporter; each field takes the first column present.
const COLUMNS = {
  title: ['title', 'book title'],
  author: ['author', 'authors', 'author l-f', 'primary author'],
  isbn13: ['isbn13', 'isbn/uid', 'isbn 13', 'isbn_13'],
  isbn: ['isbn', 'isbn10', 'isbn 10'],
  rating: ['my rating', 'star rating', 'rating', 'user rating'],
  shelf: ['exclusive shelf', 'read status', 'status', 'shelf'],
  dateRead: ['date read', 'last date read', 'read date', 'finished at'],
  dateAdded: ['date added', 'added']
};

// Rows → [{ title, author, isbn, rating (0.5–5 or null), shelf: read|reading|want|dnf|null, dateRead }].
export function readHistoryCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return null;
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const [key, names] of Object.entries(COLUMNS)) {
    const idx = names.map((n) => header.indexOf(n)).find((i) => i >= 0);
    if (idx !== undefined) col[key] = idx;
  }
  if (col.title === undefined) return null;
  const books = [];
  for (const r of rows.slice(1)) {
    const get = (k) => (col[k] === undefined ? '' : String(r[col[k]] ?? '').trim());
    const title = get('title');
    if (!title) continue;
    let rating = Number.parseFloat(get('rating'));
    rating = Number.isFinite(rating) && rating > 0 ? Math.min(Math.round(rating * 2) / 2, 5) : null;
    const shelfRaw = get('shelf').toLowerCase();
    books.push({
      title: title.slice(0, 500),
      author: get('author').slice(0, 300) || null,
      isbn: cleanIsbn(get('isbn13')) || cleanIsbn(get('isbn')) || null,
      rating,
      shelf: SHELF_ALIASES[shelfRaw] || (shelfRaw ? null : null),
      dateRead: get('dateRead').replace(/\//g, '-').slice(0, 10) || null
    });
  }
  return books;
}

// Library titles that match each row: by ISBN, else by title and author (as for linked editions).
export function indexLibrary(items) {
  const byIsbn = new Map();
  const byKey = new Map();
  const byTitle = new Map();
  for (const it of items) {
    if (it.isbn) byIsbn.set(it.isbn, it);
    const t = normalizeTitle(it.title);
    if (!t) continue;
    const k = `${t}|${authorKey(it.author)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(it);
    if (!byTitle.has(t)) byTitle.set(t, []);
    byTitle.get(t).push(it);
  }
  return (row) => {
    if (row.isbn && byIsbn.has(row.isbn)) return [byIsbn.get(row.isbn)];
    const t = normalizeTitle(row.title.split(/\s*[:(]\s*/)[0]);
    const full = normalizeTitle(row.title);
    for (const title of [full, t]) {
      if (!title) continue;
      const hits = row.author ? byKey.get(`${title}|${authorKey(row.author)}`) : null;
      if (hits?.length) return hits;
      // No author column, or names written differently: only a title nobody else has.
      const sameTitle = byTitle.get(title);
      if (!row.author && sameTitle?.length === 1) return sameTitle;
    }
    return [];
  };
}

export const importKey = (row) => (row.isbn ? `isbn:${row.isbn}` : `t:${crypto.createHash('sha1').update(`${normalizeTitle(row.title)}|${authorKey(row.author)}`).digest('hex').slice(0, 20)}`);

// ── Hardcover ─────────────────────────────────────────────────────────────────────────

export const HARDCOVER_URL = 'https://api.hardcover.app/v1/graphql';
// Hardcover's user_book status ids.
export const HARDCOVER_STATUS = { want: 1, reading: 2, read: 3, dnf: 5 };

export async function hardcoverQuery(token, query, variables = {}) {
  const auth = /^bearer\s/i.test(token) ? token : `Bearer ${token}`;
  let data;
  try {
    data = await fetchJson(HARDCOVER_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: auth },
      body: JSON.stringify({ query, variables }),
      timeoutMs: 15000
    });
  } catch (err) {
    const e = new Error(err.status === 401 || err.status === 403 ? 'Hardcover refused the token' : `Hardcover did not answer: ${err.message}`);
    e.plinthioCode = 'P406';
    throw e;
  }
  if (data?.errors?.length) {
    const e = new Error(`Hardcover: ${String(data.errors[0].message || 'error').slice(0, 200)}`);
    e.plinthioCode = 'P406';
    throw e;
  }
  return data?.data || {};
}

export async function hardcoverMe(token) {
  const data = await hardcoverQuery(token, 'query { me { id username } }');
  const me = Array.isArray(data.me) ? data.me[0] : data.me;
  if (!me?.id) {
    const e = new Error('Hardcover did not recognise the token');
    e.plinthioCode = 'P406';
    throw e;
  }
  return { id: me.id, username: me.username };
}

// Sets one book's status (and rating) on Hardcover, found by ISBN. Returns false when
// Hardcover doesn't know the ISBN.
export async function hardcoverPushBook(token, { isbn, status, rating }) {
  const field = isbn.length === 13 ? 'isbn_13' : 'isbn_10';
  const found = await hardcoverQuery(token, `query ($isbn: String!) { editions(where: { ${field}: { _eq: $isbn } }, limit: 1) { id book_id } }`, { isbn });
  const edition = found.editions?.[0];
  if (!edition) return false;
  const object = { book_id: edition.book_id, edition_id: edition.id, status_id: HARDCOVER_STATUS[status] || HARDCOVER_STATUS.read };
  if (rating) object.rating = rating;
  await hardcoverQuery(token, 'mutation ($object: UserBookCreateInput!) { insert_user_book(object: $object) { id error } }', { object });
  return true;
}
