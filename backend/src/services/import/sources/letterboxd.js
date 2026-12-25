// Letterboxd's data export (Settings → Data → Export your data): a ZIP of CSV files, or any of
// them on its own. watched.csv lists every film marked watched, diary.csv one row per logged
// watch with its date, ratings.csv the current rating of each film, watchlist.csv the films
// to watch, and lists/*.csv one file per list, which becomes a library. Letterboxd gives no
// TMDB or IMDb ids, so films match by title and year. Likes, reviews and what's under
// deleted/ or orphaned/ aren't read.

import { csvRows, fileError, headerKey, isZip, readCsv, textOf } from './_files.js';
import { entryStore, setStatus, addLibrary, filesIn, rowBudget, baseName } from './_film.js';
import { cleanText, isoDate, starsFrom, toNumber, videoTitleKey } from '../model.js';

const MB = 1024 * 1024;
const ARCHIVE = { maxEntryBytes: 16 * MB, maxTotalBytes: 32 * MB };
const SKIPPED_FOLDERS = new Set(['deleted', 'orphaned', 'likes']);
const wanted = (p) => p.toLowerCase().endsWith('.csv') && !p.split('/').slice(0, -1).some((d) => SKIPPED_FOLDERS.has(d.toLowerCase()));

const film = (r, extra) => ({ title: cleanText(r.name), year: toNumber(r.year), ...extra });

// A list file starts with a line naming the format, then the list's own row (Date, Name,
// Tags, URL, Description), then its films (Position, Name, Year, URL, Description).
function readList(text, file, budget) {
  const rows = csvRows(text, { maxRows: budget.left() + 4, file });
  const at = rows.findIndex((r) => r.map(headerKey).includes('position'));
  const head = rows[1]?.map(headerKey) || [];
  if (at < 0 || !head.includes('name')) throw fileError('P511', file);
  const keys = rows[at].map(headerKey);
  const name = cleanText(rows[2]?.[head.indexOf('name')], 200);
  const films = rows.slice(at + 1)
    .map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])))
    .map((r) => film(r, { part: 'list' }))
    .filter((r) => r.title);
  budget.count(films.length);
  return { name, films };
}

// One CSV → its part and rows, or null when it's none Letterboxd's that this reads. watched.csv
// and watchlist.csv have the same columns, so only their names tell them apart.
function readPart(path, data, { file, budget }) {
  const text = textOf(data);
  if (/^\s*Letterboxd list export/i.test(text)) return { part: 'list', ...readList(text, file, budget) };
  const csv = readCsv(text, { maxRows: budget.left(), file });
  if (!csv) return null;
  const keys = new Set(csv.columns.map(headerKey));
  if (!keys.has('name') || !keys.has('year') || !keys.has('letterboxduri') || keys.has('review')) return null;
  budget.count(csv.records.length);
  let part = null;
  if (keys.has('watcheddate')) part = 'diary';
  else if (keys.has('rating')) part = 'ratings';
  else if (/watchlist/i.test(baseName(path))) part = 'watchlist';
  else if (/watched/i.test(baseName(path))) part = 'watched';
  if (!part) return null;
  const rows = csv.records.map((r) => film(r, {
    part,
    rating: starsFrom(r.rating, 5),
    date: part === 'diary' ? isoDate(r.watcheddate) : null
  })).filter((r) => r.title);
  return { part, rows };
}

export function readFile(name, buffer, { maxRows = Infinity } = {}) {
  const budget = rowBudget(maxRows, name);
  const rows = [];
  const lists = [];
  let kind = null;
  for (const { name: path, data } of filesIn(name, buffer, wanted, ARCHIVE)) {
    const read = readPart(path, data, { file: name, budget });
    if (!read) continue;
    kind = read.part;
    if (read.part === 'list') {
      const key = `lb:list:${name}:${path}`;
      lists.push({ key, name: read.name, file: path });
      rows.push(...read.films.map((f) => ({ ...f, list: key })));
    } else rows.push(...read.rows);
  }
  if (!kind) throw fileError('P511', name);
  return { kind: isZip(buffer) ? 'export' : kind, rows, meta: { lists } };
}

// Every file's rows joined per film. The ratings file holds the current rating; a diary
// entry's rating is only used for a film rated nowhere else, and then the latest one.
function toBundle(files) {
  const store = entryStore();
  // Per film, the date of the diary rating taken so far; null once the ratings file had one.
  const ratedOn = new Map();
  for (const row of files.flatMap((f) => f.rows)) {
    const v = store.get(`lb:${videoTitleKey(row.title)}|${row.year || ''}`, { type: 'movie', title: row.title, year: row.year, rating: null });
    if (row.part === 'diary' || row.part === 'watched' || row.part === 'ratings') setStatus(v, 'watched');
    if (row.part === 'watchlist') setStatus(v, 'want');
    if (row.part === 'list') addLibrary(v, row.list);
    if (row.date) v.watches.push(row.date);
    if (row.part === 'ratings' && row.rating) {
      v.rating = row.rating;
      ratedOn.set(v.key, null);
    } else if (row.part === 'diary' && row.rating && ratedOn.get(v.key) !== null && (row.date || '') >= (ratedOn.get(v.key) || '')) {
      v.rating = row.rating;
      ratedOn.set(v.key, row.date || '');
    }
  }
  return {
    titles: [],
    videos: store.values(),
    libraries: files.flatMap((f) => f.meta?.lists || []),
    warnings: []
  };
}

export default {
  id: 'letterboxd',
  group: 'trackers',
  ns: 'importTrackers',
  input: 'files',
  accept: ['.zip', '.csv'],
  readFile,
  toBundle
};
