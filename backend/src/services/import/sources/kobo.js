// A Kobo e-reader's own database, KoboReader.sqlite (in the hidden .kobo folder on the
// device). Books are the content rows of type 6, with the reading status, percent read and
// last-read and finished times; highlights and notes are in Bookmark; ratings and collections
// (shelves, in the schema) have their own tables. Firmware adds columns over the years, so
// each is looked for before it's read. Times are written in UTC, mostly without a zone.

import crypto from 'crypto';
import { isSqlite, withSqlite, fileError } from './_files.js';
import { cleanText, isoDate, isoTime, toNumber, starsFrom } from '../model.js';

const BOOK = 6;
// The colours a colour Kobo offers, in the order the firmware numbers them.
const COLORS = ['yellow', 'pink', 'blue', 'green'];

const koboTime = (v) => {
  const s = String(v || '').trim();
  if (!s) return null;
  return isoTime(/(?:z|[+-]\d{2}:?\d{2})$/i.test(s) ? s : `${s}Z`);
};
const isTrue = (v) => v === 1 || String(v).toLowerCase() === 'true';

function mediaTypeOf(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('audio')) return 'audiobook';
  if (/cbz|cbr|comic/.test(m)) return 'manga';
  return 'book';
}

// A sideloaded book's ContentID is its file on the device; store books have an id instead.
function devicePath(contentId) {
  const m = /^file:\/\/(\/.+)$/.exec(String(contentId || ''));
  if (!m) return null;
  try {
    return decodeURI(m[1]);
  } catch {
    return m[1];
  }
}

async function read(db, name, maxRows) {
  const tables = new Map([...(await db.tables())].map((t) => [t.toLowerCase(), t]));
  const content = tables.get('content');
  const contentCols = content ? await db.columns(content) : new Set();
  if (!['contentid', 'contenttype', 'title'].every((c) => contentCols.has(c))) throw fileError('P511', name);
  const col = (cols, c, as = c) => (cols.has(c.toLowerCase()) ? `"${c}" AS ${as}` : `NULL AS ${as}`);

  const marks = tables.get('bookmark');
  const markCols = marks ? await db.columns(marks) : new Set();
  const hasMarks = ['volumeid', 'text'].every((c) => markCols.has(c));
  const { n: bookCount } = await db.get(`SELECT COUNT(*) AS n FROM "${content}" WHERE ContentType = ?`, [BOOK]);
  const { n: markCount } = hasMarks ? await db.get(`SELECT COUNT(*) AS n FROM "${marks}"`) : { n: 0 };
  if (bookCount + markCount > maxRows) throw fileError('P512', name);

  const books = await db.all(`SELECT ContentID AS id, Title AS title, ${col(contentCols, 'Attribution', 'author')}, ${col(contentCols, 'ISBN', 'isbn')},
    ${col(contentCols, 'MimeType', 'mime')}, ${col(contentCols, 'ReadStatus', 'readStatus')}, ${col(contentCols, '___PercentRead', 'percent')},
    ${col(contentCols, 'DateLastRead', 'lastRead')}, ${col(contentCols, 'LastTimeFinishedReading', 'finished')}
    FROM "${content}" WHERE ContentType = ?`, [BOOK]);

  const highlights = new Map();
  if (hasMarks) {
    // The chapter's title helps place a passage the book has more than once.
    const chapter = markCols.has('contentid') ? `(SELECT c.Title FROM "${content}" c WHERE c.ContentID = b.ContentID AND c.ContentType != ${BOOK} LIMIT 1)` : 'NULL';
    const rows = await db.all(`SELECT b.VolumeID AS book, b.Text AS text, ${col(markCols, 'Annotation', 'note')}, ${col(markCols, 'Type', 'type')},
      ${col(markCols, 'DateCreated', 'createdAt')}, ${col(markCols, 'Hidden', 'hidden')}, ${col(markCols, 'Color', 'color')}, ${chapter} AS chapter
      FROM "${marks}" b ${markCols.has('datecreated') ? 'ORDER BY b.DateCreated' : ''}`);
    for (const r of rows) {
      const type = String(r.type || '').toLowerCase();
      // Dog-ears are positions in Kobo's own copy of the file, and markup is handwriting.
      if (isTrue(r.hidden) || (type && type !== 'highlight' && type !== 'note')) continue;
      const text = cleanText(r.text, 10000);
      if (!text) continue;
      if (!highlights.has(r.book)) highlights.set(r.book, []);
      highlights.get(r.book).push({
        text,
        note: cleanText(r.note, 5000),
        color: COLORS[toNumber(r.color)] || 'yellow',
        chapter: cleanText(r.chapter),
        createdAt: koboTime(r.createdAt)
      });
    }
  }

  const ratings = new Map();
  const ratingTable = tables.get('ratings');
  const ratingCols = ratingTable ? await db.columns(ratingTable) : new Set();
  if (ratingCols.has('contentid') && ratingCols.has('rating')) {
    for (const r of await db.all(`SELECT ContentID AS id, Rating AS rating FROM "${ratingTable}"`)) ratings.set(r.id, starsFrom(r.rating, 5));
  }

  const shelves = new Map();
  const shelfContent = tables.get('shelfcontent');
  const shelfContentCols = shelfContent ? await db.columns(shelfContent) : new Set();
  if (['shelfname', 'contentid'].every((c) => shelfContentCols.has(c))) {
    const shelf = tables.get('shelf');
    const shelfCols = shelf ? await db.columns(shelf) : new Set();
    const named = shelf && shelfCols.has('name') && shelfCols.has('internalname');
    const rows = await db.all(`SELECT sc.ContentId AS id, ${named ? 'COALESCE(s.Name, sc.ShelfName)' : 'sc.ShelfName'} AS name
      FROM "${shelfContent}" sc ${named ? `LEFT JOIN "${shelf}" s ON s.InternalName = sc.ShelfName` : ''}
      WHERE ${shelfContentCols.has('_isdeleted') ? "LOWER(COALESCE(sc._IsDeleted, '')) NOT IN ('true', '1')" : '1'}
      ${named && shelfCols.has('_isdeleted') ? "AND LOWER(COALESCE(s._IsDeleted, '')) NOT IN ('true', '1')" : ''}`);
    for (const r of rows) {
      const shelfName = cleanText(r.name, 200);
      if (!shelfName) continue;
      if (!shelves.has(r.id)) shelves.set(r.id, []);
      if (!shelves.get(r.id).includes(shelfName)) shelves.get(r.id).push(shelfName);
    }
  }

  const out = [];
  for (const b of books) {
    const status = { 1: 'reading', 2: 'read' }[toNumber(b.readStatus)] || null;
    const percent = toNumber(b.percent);
    const row = {
      id: String(b.id),
      title: cleanText(b.title),
      author: cleanText(b.author, 300),
      isbn: cleanText(b.isbn, 32),
      mediaType: mediaTypeOf(b.mime),
      path: devicePath(b.id),
      status,
      finished: status === 'read' ? isoDate(koboTime(b.finished)) : null,
      progress: status === 'reading' && percent > 0 && percent < 100 ? { percent, updatedAt: koboTime(b.lastRead) } : null,
      rating: ratings.get(b.id) || null,
      shelves: shelves.get(b.id) || [],
      highlights: highlights.get(b.id) || []
    };
    // A book never opened, rated or shelved has nothing to bring.
    if (row.title && (row.status || row.rating || row.shelves.length || row.highlights.length)) out.push(row);
  }
  return out;
}

export async function readFile(name, buffer, { maxRows = Infinity } = {}) {
  if (!isSqlite(buffer)) throw fileError('P511', name);
  return { kind: 'books', rows: await withSqlite(buffer, (db) => read(db, name, maxRows), { file: name }) };
}

export default {
  id: 'kobo',
  group: 'reading',
  ns: 'importReading',
  input: 'files',
  accept: ['.sqlite'],
  maxFileBytes: 128 * 1024 * 1024,
  readFile,
  // Each collection becomes a library under its own name; one on two devices is one library.
  toBundle(files) {
    const libraries = new Map();
    const titles = [];
    for (const file of files) {
      for (const row of file.rows) {
        const keys = row.shelves.map((shelf) => {
          const key = `shelf:${shelf.toLowerCase()}`;
          if (!libraries.has(key)) libraries.set(key, { key, name: shelf, file: file.name });
          return key;
        });
        titles.push({
          key: `kobo:${crypto.createHash('sha1').update(row.id).digest('hex').slice(0, 24)}`,
          title: row.title,
          author: row.author,
          isbn: row.isbn,
          mediaType: row.mediaType,
          path: row.path,
          status: row.status,
          finishes: row.finished ? [row.finished] : [],
          progress: row.progress,
          rating: row.rating,
          libraries: keys,
          highlights: row.highlights
        });
      }
    }
    return { warnings: [], libraries: [...libraries.values()], titles };
  }
};
