// IMDb's CSV exports: Your ratings (one row per rated title, with the day it was rated but
// not watched), the watchlist, and any list. Every row carries the title's own IMDb id (Const), so
// films and shows match exactly. Columns are read by name: IMDb has added some over the years.
// An episode's rating names only the episode's id, not its show's, so it's left out.

import { fileError, headerKey, readCsv } from './_files.js';
import { entryStore, setStatus, addLibrary, baseName } from './_film.js';
import { cleanText, starsFrom, toNumber } from '../model.js';

// "tvSeries" in the older exports, "TV Series" in the newer ones.
const TYPES = {
  movie: 'movie', tvmovie: 'movie', short: 'movie', tvshort: 'movie', video: 'movie', tvspecial: 'movie',
  tvseries: 'show', tvminiseries: 'show'
};

export function readFile(name, buffer, { maxRows = Infinity } = {}) {
  const csv = readCsv(buffer, { maxRows, file: name });
  const keys = new Set((csv?.columns || []).map(headerKey));
  if (!csv || !keys.has('const') || !keys.has('titletype')) throw fileError('P511', name);
  let kind;
  if (!keys.has('position')) kind = 'ratings';
  else kind = /watchlist/i.test(baseName(name)) ? 'watchlist' : 'list';
  if (kind === 'ratings' && !keys.has('yourrating')) throw fileError('P511', name);
  let episodes = 0;
  const rows = [];
  for (const r of csv.records) {
    const typeKey = headerKey(r.titletype);
    if (typeKey === 'tvepisode') episodes++;
    const type = TYPES[typeKey];
    if (!type || !/^tt\d+$/i.test(r.const)) continue;
    rows.push({ imdb: r.const.toLowerCase(), type, title: cleanText(r.title), year: toNumber(r.year), rating: starsFrom(r.yourrating, 10) });
  }
  return { kind, rows, meta: { episodes } };
}

// A list export holds no list name; its file is named after the list unless it's still the
// download's "ls…" id, and the person can rename it in the preview either way.
const listName = (file) => {
  const base = baseName(file).trim();
  return base && !/^ls\d+$/i.test(base) ? base.slice(0, 200) : null;
};

function toBundle(files) {
  const store = entryStore();
  const libraries = [];
  const warnings = [];
  files.forEach((f, i) => {
    const library = f.kind === 'list' ? `imdb:list:${i}` : null;
    if (library) libraries.push({ key: library, name: listName(f.name), file: f.name });
    if (f.meta?.episodes) warnings.push({ code: 'episodes', file: f.name });
    for (const row of f.rows) {
      const v = store.get(`imdb:${row.imdb}`, { type: row.type, ids: { imdb: row.imdb }, title: row.title, year: row.year, rating: null });
      if (row.rating) v.rating = row.rating;
      // A rated film was seen; a rated series may have been dropped after an episode or two.
      if (f.kind === 'ratings' && row.type === 'movie') setStatus(v, 'watched');
      if (f.kind === 'watchlist') setStatus(v, 'want');
      if (library) addLibrary(v, library);
    }
  });
  return { titles: [], videos: store.values(), libraries, warnings };
}

export default {
  id: 'imdb',
  group: 'trackers',
  ns: 'importTrackers',
  input: 'files',
  accept: ['.csv'],
  readFile,
  toBundle
};
