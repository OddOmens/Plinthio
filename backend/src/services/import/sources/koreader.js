// KOReader: the reading statistics database (statistics.sqlite3, in KOReader's settings
// folder) and the book settings it keeps beside each book (Title.sdr/metadata.epub.lua), with
// highlights, notes, bookmarks, status, rating and how far along the book is. A ZIP of a books
// folder, or of KOReader's docsettings or hashdocsettings folder, carries the settings of
// every book at once; only those files are read from it.

import { fileError, isSqlite, isZip, unzip, withSqlite } from './_files.js';
import { looksLikeLua, sidecarRow, statisticsRows } from './_koreader.js';
import { mediaTypeForFormat, titleAuthorKey, bookImportKey, isoDate } from '../model.js';

const MB = 1024 * 1024;
const STATISTICS = /(?:^|\/)statistics\.sqlite3?$/i;
const SIDECAR = /(?:^|\/)[^/]*\.sdr\/metadata\.[a-z0-9]{1,8}\.lua$/i;
const DAY = 86400000;

// A books folder holds the books too, which are skipped before they're unpacked; the cap on
// entries is for the archive's listing, so it allows for a large library.
const ARCHIVE = { maxEntries: 50000, maxEntryBytes: 128 * MB, maxTotalBytes: 256 * MB };

async function readStatistics(buffer, file, maxRows) {
  return withSqlite(buffer, (db) => statisticsRows(db, { file, maxRows }), { file });
}

function sidecar(buffer, file, entry) {
  const row = sidecarRow(buffer, { file, entry });
  if (!row) throw fileError('P511', file);
  return row;
}

const rowCount = (rows) => rows.reduce((n, r) => n + 1 + (r.highlights?.length || 0) + (r.bookmarks?.length || 0) + (r.readingTime?.length || 0), 0);

export async function readFile(name, buffer, { maxRows = Infinity } = {}) {
  let rows;
  let kind;
  if (isSqlite(buffer)) {
    rows = await readStatistics(buffer, name, maxRows);
    kind = 'statistics';
  } else if (isZip(buffer)) {
    const entries = unzip(buffer, { file: name, want: (n) => STATISTICS.test(n) || SIDECAR.test(n), ...ARCHIVE });
    rows = [];
    let used = 0;
    let stats = false;
    let sidecars = false;
    // Counted as each file is read, so a ZIP of many crowded sidecars stops partway.
    for (const e of entries) {
      let found;
      if (STATISTICS.test(e.name)) {
        found = await readStatistics(e.data, name, maxRows - used);
        stats = true;
      } else {
        found = [sidecar(e.data, name, e.name)];
        sidecars = true;
      }
      used += rowCount(found);
      if (used > maxRows) throw fileError('P512', name);
      rows.push(...found);
    }
    if (!entries.length) throw fileError('P511', name);
    kind = stats && sidecars ? 'device' : (stats ? 'statistics' : 'sidecars');
  } else if (looksLikeLua(buffer)) {
    rows = [sidecar(buffer, name, name)];
    kind = 'sidecars';
  } else throw fileError('P511', name);
  if (rowCount(rows) > maxRows) throw fileError('P512', name);
  return { kind, rows };
}

const near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= DAY;

// Every file's rows, joined per book: by KOReader's hash of the file where both have it, else
// by title and author. The book settings say what the person marked; the statistics add the
// times.
function toBundle(files) {
  const books = new Map();
  const byTitle = new Map();
  const bookFor = (row) => {
    const key = row.md5 ? `ko:${row.md5}` : (byTitle.get(titleAuthorKey(row))?.key || `ko:${bookImportKey(row)}`);
    if (!books.has(key)) books.set(key, { key, md5: row.md5, sidecar: null, stats: [] });
    const book = books.get(key);
    if (row.title && !byTitle.has(titleAuthorKey(row))) byTitle.set(titleAuthorKey(row), book);
    return book;
  };
  // Sidecars first: they carry the hash more often than an old statistics database does.
  const all = files.flatMap((f) => f.rows);
  for (const row of all.filter((r) => r.from === 'sidecar')) {
    const book = bookFor(row);
    if (!book.sidecar) book.sidecar = row;
  }
  for (const row of all.filter((r) => r.from === 'stats')) bookFor(row).stats.push(row);

  const titles = [];
  for (const { key, md5, sidecar: sc, stats } of books.values()) {
    const named = sc?.title ? sc : stats.find((s) => s.title) || sc || {};
    // The same database uploaded twice, or a book renamed in it, gives two rows for one hash.
    const lastOpen = stats.map((s) => s.lastOpen).filter(Boolean).sort().at(-1) || null;
    const position = stats.map((s) => s.position).filter(Boolean).sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || '')).at(-1) || null;
    const reachedEnd = stats.map((s) => s.finishedAt).filter(Boolean).sort().at(-1) || null;
    const hours = new Map();
    for (const s of stats) {
      for (const h of s.readingTime) {
        const had = hours.get(h.hour);
        hours.set(h.hour, had ? { hour: h.hour, seconds: Math.max(had.seconds, h.seconds), pages: Math.max(had.pages, h.pages) } : h);
      }
    }

    const finishes = [];
    const marked = sc?.status === 'read' ? isoDate(sc.statusDate) : null;
    if (marked) finishes.push(marked);
    // Reaching the last page is a read unless the book was put on hold since.
    if (reachedEnd && !sc?.abandoned && !finishes.some((d) => near(`${d}T12:00:00Z`, reachedEnd))) finishes.push(reachedEnd.slice(0, 10));
    const status = sc?.status || (sc?.abandoned ? null : (reachedEnd ? 'read' : null));

    let progress = null;
    if (status !== 'read') {
      if (sc && (sc.percent !== null || sc.page !== null)) progress = { percent: sc.percent, page: sc.page, updatedAt: lastOpen };
      else if (position) progress = position;
    }

    titles.push({
      key,
      title: named.title,
      author: named.author,
      koreaderMd5: md5,
      path: sc?.path,
      series: sc?.series,
      volume: sc?.series ? sc.volume : null,
      mediaType: sc?.format ? mediaTypeForFormat(sc.format) : null,
      status,
      finishes,
      progress,
      rating: sc?.rating || null,
      highlights: sc?.highlights || [],
      bookmarks: sc?.bookmarks || [],
      readingTime: [...hours.values()].sort((a, b) => a.hour.localeCompare(b.hour))
    });
  }
  return { titles, videos: [], libraries: [], warnings: [] };
}

export default {
  id: 'koreader',
  group: 'reading',
  ns: 'importReading',
  input: 'files',
  accept: ['.sqlite3', '.sqlite', '.lua', '.zip'],
  maxFileBytes: 128 * MB,
  readFile,
  toBundle
};
