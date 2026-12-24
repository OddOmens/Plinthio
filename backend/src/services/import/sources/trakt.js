// Trakt's data export (requested from its settings, sent as a link to a ZIP of JSON files),
// or any of those files on its own. Each file is an array of the objects Trakt's API answers
// with, told apart by their shape: the watch history (one entry per play, with its time),
// what was watched (plays and the last time, per film and per episode), ratings (1–10, of a
// film, a show, a season or an episode), paused playback (a percent), the watchlist and
// lists. Every film and show carries its TMDB, IMDb and TVDB ids, so matching is exact. File
// names inside the ZIP aren't documented; only the watchlist, favourites and custom lists,
// which have the same shape, are told apart by theirs.

import { fileError, isZip } from './_files.js';
import { entryStore, setStatus, addLibrary, filesIn, readJson, rowBudget, baseName } from './_film.js';
import { cleanText, isoTime, starsFrom, toNumber } from '../model.js';

const MB = 1024 * 1024;
const ARCHIVE = { maxEntryBytes: 32 * MB, maxTotalBytes: 64 * MB };
// An entry of the history or ratings is a few objects (the entry, the film or show, their ids,
// the episode), which bounds what a file may hold for the rows it may still bring. The spare
// rows leave room for the file of lists, which brings none.
const CONTAINERS_PER_ROW = 8;
const SPARE_ROWS = 1000;

// What an export holds besides the history, ratings and lists: collections, comments, notes,
// hidden items, likes, followers and the profile.
const SKIPPED = /^(?:collection|comments|notes|hidden|likes|network|user)-/;
const wanted = (p) => p.toLowerCase().endsWith('.json') && !SKIPPED.test(p.split('/').pop());

const idOf = (ids) => ids?.trakt ?? ids?.imdb ?? ids?.tmdb ?? null;
const idsOf = (ids) => ({ tmdb: ids?.tmdb, imdb: ids?.imdb, tvdb: ids?.tvdb });

// The film, show, season or episode an entry is about, as a row's fields. `showOnly` lifts a
// season or episode to its show, for the watchlist and lists, which hold whole titles here.
function mediaOf(e, { showOnly = false } = {}) {
  if (e.movie) {
    const m = e.movie;
    const id = idOf(m.ids) ?? `${m.title}|${m.year}`;
    return { key: `trakt:movie:${id}`, type: 'movie', ids: idsOf(m.ids), title: cleanText(m.title), year: toNumber(m.year), season: null, episode: null };
  }
  const s = e.show;
  if (!s) return null;
  const id = idOf(s.ids) ?? `${s.title}|${s.year}`;
  const show = { key: `trakt:show:${id}`, type: 'show', ids: idsOf(s.ids), title: cleanText(s.title), year: toNumber(s.year), season: null, episode: null };
  const season = toNumber(e.episode?.season ?? e.season?.number);
  if (showOnly || season === null) return show;
  if (e.episode) {
    const episode = toNumber(e.episode.number);
    return episode === null ? null : { ...show, key: `${show.key}:s${season}e${episode}`, season, episode };
  }
  return { ...show, key: `${show.key}:s${season}`, season };
}

// An array's part, by the fields its entries have; null for one this doesn't read.
function partOf(entries) {
  const e = entries.find((x) => x && typeof x === 'object');
  if (!e) return null;
  if ('watched_at' in e) return 'history';
  if ('rated_at' in e) return 'ratings';
  if ('paused_at' in e) return 'playback';
  if ('listed_at' in e) return 'listed';
  if ('last_watched_at' in e && (e.movie || e.show)) return 'watched';
  if ('privacy' in e && 'name' in e && e.ids?.trakt) return 'lists';
  return null;
}

// Where listed titles go: the watchlist, the favourites, or the custom list the file is named
// after (lists-list-<id>-<slug>.json).
function listOf(path, upload) {
  const base = baseName(path);
  if (/watchlist/i.test(base)) return { watchlist: true };
  if (/favorites/i.test(base)) return { key: 'trakt:favorites', file: path };
  const custom = /^lists-list-(\d+)-/.exec(base);
  return custom ? { key: `trakt:list:${custom[1]}`, traktId: custom[1], file: path } : { key: `trakt:file:${upload}:${path}`, file: path };
}

function rowsOf(part, entries, list) {
  const rows = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    if (part === 'watched' && e.show) {
      for (const s of Array.isArray(e.seasons) ? e.seasons : []) {
        for (const ep of Array.isArray(s.episodes) ? s.episodes : []) {
          const media = mediaOf({ show: e.show, episode: { season: s.number, number: ep.number } });
          if (media) rows.push({ ...media, part, at: ep.last_watched_at });
        }
      }
      continue;
    }
    const media = mediaOf(e, { showOnly: part === 'listed' });
    if (!media) continue;
    if (part === 'history') rows.push({ ...media, part, at: e.watched_at });
    else if (part === 'watched') rows.push({ ...media, part, at: e.last_watched_at });
    else if (part === 'ratings') rows.push({ ...media, part, rating: starsFrom(e.rating, 10) });
    else if (part === 'playback' && (media.type === 'movie' || media.episode !== null)) rows.push({ ...media, part, percent: toNumber(e.progress), at: e.paused_at });
    else if (part === 'listed') rows.push({ ...media, part: list.watchlist ? 'watchlist' : 'list', list: list.key || null });
  }
  return rows;
}

export function readFile(name, buffer, { maxRows = Infinity } = {}) {
  const budget = rowBudget(maxRows, name);
  const rows = [];
  const lists = [];
  const listNames = {};
  let kind = null;
  for (const { name: path, data } of filesIn(name, buffer, wanted, ARCHIVE)) {
    const entries = readJson(data, name, { maxContainers: (budget.left() + SPARE_ROWS) * CONTAINERS_PER_ROW });
    const part = Array.isArray(entries) ? partOf(entries) : null;
    if (!part) {
      // An empty file is still one of the export's (nothing was paused, no lists).
      if (Array.isArray(entries) && !entries.length) kind = kind || 'export';
      continue;
    }
    kind = part;
    if (part === 'lists') {
      for (const l of entries) if (l?.ids?.trakt && l.name) listNames[l.ids.trakt] = cleanText(l.name, 200);
      continue;
    }
    const list = part === 'listed' ? listOf(path, name) : null;
    if (list?.key && !lists.some((l) => l.key === list.key)) lists.push(list);
    const found = rowsOf(part, entries, list);
    budget.count(found.length);
    rows.push(...found);
    if (list) kind = list.watchlist ? 'watchlist' : 'list';
  }
  if (!kind) throw fileError('P511', name);
  return { kind: isZip(buffer) ? 'export' : kind, rows, meta: { lists, listNames } };
}

// Every file's rows joined per film, show, season and episode. The history dates each play;
// a title watched with no play in the history (it was removed there) keeps its last watch.
function toBundle(files) {
  const store = entryStore();
  const lastWatched = new Map();
  const paused = new Map();
  for (const row of files.flatMap((f) => f.rows)) {
    const { key, type, ids, title, year, season, episode } = row;
    const v = store.get(key, { type, ids, title, year, season, episode, rating: null, position: null });
    if (row.part === 'history' || row.part === 'watched') setStatus(v, 'watched');
    if (row.part === 'history' && row.at) v.watches.push(row.at);
    if (row.part === 'watched' && row.at) lastWatched.set(key, row.at);
    if (row.part === 'ratings' && row.rating) v.rating = row.rating;
    if (row.part === 'watchlist') setStatus(v, 'want');
    if (row.part === 'list' && row.list) addLibrary(v, row.list);
    // A title paused on two devices resumes from the later one.
    if (row.part === 'playback' && row.percent > 0 && (isoTime(row.at) || '') >= (paused.get(key) || '')) {
      v.position = { percent: row.percent, updatedAt: row.at };
      paused.set(key, isoTime(row.at) || '');
    }
  }
  const videos = store.values();
  for (const v of videos) if (!v.watches.length && lastWatched.has(v.key)) v.watches.push(lastWatched.get(v.key));

  const names = Object.assign({}, ...files.map((f) => f.meta?.listNames || {}));
  // A list of only people (or an empty favourites file) would be an empty library.
  const used = new Set(videos.flatMap((v) => v.libraries));
  const libraries = new Map();
  for (const l of files.flatMap((f) => f.meta?.lists || [])) {
    if (used.has(l.key) && !libraries.has(l.key)) libraries.set(l.key, { key: l.key, name: (l.traktId && names[l.traktId]) || null, file: l.file });
  }
  return { titles: [], videos, libraries: [...libraries.values()], warnings: [] };
}

export default {
  id: 'trakt',
  group: 'trackers',
  ns: 'importTrackers',
  input: 'files',
  accept: ['.zip', '.json'],
  maxFileBytes: 32 * 1024 * 1024,
  readFile,
  toBundle
};
