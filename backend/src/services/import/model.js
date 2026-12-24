// What every import source hands the engine, and the library matching they share.
//
// A source turns its files (or another server's answers) into a bundle:
//   { titles: [...], videos: [...], libraries: [{ key, name | null, file }], warnings: [{ code, file }] }
//
// titles are books, audiobooks and manga:
//   { key, title, author, isbn, mediaType: 'book'|'audiobook'|'manga'|'podcast'|null,
//     status: 'read'|'reading'|'want'|null, finishes: ['YYYY-MM-DD'],
//     progress: { percent?, seconds?, page?, updatedAt? } | null, rating (½–5) | null,
//     libraries: [libraryKey], highlights: [{ text, note, color, chapter, createdAt, cfi?, xpointer? }],
//     bookmarks: [{ seconds? | page? | cfi?, title, note, createdAt }],
//     readingTime?: [{ hour: 'YYYY-MM-DD HH:00:00' (UTC), seconds, pages }], measured time
//                              spent per hour, as play_hours keeps it
//     series?, volume?,        one volume of a series (comics, manga, numbered books)
//     volumesRead?,            with series and no volume, the whole series: volumes 1..n were
//                              read (0 for none yet, as on a tracker's plan-to-read list)
//     koreaderMd5?, path? }    KOReader's partial MD5; the file's path on the other server
//
// videos are movies, shows and anime:
//   { key, type: 'movie'|'show'|'anime', ids: { tmdb, imdb, tvdb, anilist, mal } (the film's or
//       the show's, never an episode's), title, year, altTitles: [],
//     season?, episode?,       both: this one episode; season alone: that season
//     episodesWatched?,        episodes 1..n (of the season, else of the show) were watched
//     status: 'watched'|'watching'|'want'|'dropped'|null,
//     watches: ['YYYY-MM-DD' or an ISO time], one per play; on a whole show or season they
//       date its last watched episode
//     position: { seconds?, percent?, updatedAt? } | null, rating (½–5) | null,
//     libraries: [libraryKey], path? }
// normalizeBundle fills what a source leaves out and drops what isn't valid, so a source only
// sets what its export has.

import crypto from 'crypto';
import { normalizeTitle, authorKey } from '../companions.js';
import { accessSql } from '../visibility.js';
import { importKey } from '../readingImport.js';
import { normalizeIsbn } from '../bookMetadata.js';

const AUDIO = new Set(['m4b', 'm4a', 'mp3', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wma']);
const COMIC = new Set(['cbz', 'cbr', 'cb7', 'cbt']);

export function mediaTypeForFormat(format) {
  const f = String(format || '').toLowerCase();
  if (AUDIO.has(f)) return 'audiobook';
  if (COMIC.has(f)) return 'manga';
  return 'book';
}

export const titleAuthorKey = (row) => `${bookTitleKey(row.title)}|${authorKey(row.author)}`;

// ── Values from export files ──────────────────────────────────────────────────────────

export const cleanText = (v, max = 500) => {
  if (v === null || v === undefined) return null;
  const s = String(Array.isArray(v) ? v.join(', ') : v).trim();
  return s ? s.slice(0, max) : null;
};
// A real calendar day: 2024-13-01 or 2024-02-30 is skipped like a missing date.
export const isoDate = (v) => {
  const d = String(v || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const at = Date.parse(`${d}T12:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === d ? d : null;
};
export const isoTime = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
export const toNumber = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// A score on any scale as Plinthio's stars: ½ to 5 in half steps. 7/10 is 3½, 85/100 is 4½;
// 0 (or nothing) means not rated, and the lowest score that isn't is half a star.
export function starsFrom(value, scale = 5) {
  const v = toNumber(value);
  if (!v || v <= 0 || !(scale > 0)) return null;
  return Math.min(5, Math.max(0.5, Math.round((v / scale) * 10) / 2));
}

const ID_PATTERNS = { tmdb: /^\d{1,10}$/, tvdb: /^\d{1,10}$/, anilist: /^\d{1,10}$/, mal: /^\d{1,10}$/, imdb: /^tt\d{6,10}$/ };
const BOOK_TYPES = new Set(['book', 'audiobook', 'manga', 'podcast']);
const BOOK_STATUS = new Set(['read', 'reading', 'want']);
const VIDEO_TYPES = new Set(['movie', 'show', 'anime']);
const VIDEO_STATUS = new Set(['watched', 'watching', 'want', 'dropped']);
// The reader's colours (routes/highlights.js); a source maps its own to these.
const HIGHLIGHT_COLORS = new Set(['yellow', 'green', 'blue', 'pink', 'orange']);

const list = (v) => (Array.isArray(v) ? v : []);
const rating = (v) => {
  const n = toNumber(v);
  return n && n > 0 ? Math.min(5, Math.max(0.5, Math.round(n * 2) / 2)) : null;
};
const count = (v) => {
  const n = toNumber(v);
  return n !== null && n >= 0 ? Math.floor(n) : null;
};
// One entry per hour, holding at most that hour. The cap is years of daily reading.
const MAX_HOURS_PER_TITLE = 20000;
function readingTime(values) {
  const hours = new Map();
  for (const h of list(values)) {
    const hour = String(h?.hour || '');
    const seconds = toNumber(h?.seconds);
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:00:00$/.test(hour) || !isoDate(hour) || !(seconds > 0) || hours.has(hour)) continue;
    hours.set(hour, { hour, seconds: Math.min(3600, seconds), pages: count(h.pages) || 0 });
    if (hours.size >= MAX_HOURS_PER_TITLE) break;
  }
  return [...hours.values()].sort((a, b) => a.hour.localeCompare(b.hour));
}
const sortedDates = (values) => [...new Set(list(values).map(isoDate).filter(Boolean))].sort();
// A watch keeps its time when the source has one, so two plays on one day stay two.
const watchTime = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? isoDate(v) : isoTime(v));

function position(p) {
  if (!p || typeof p !== 'object') return null;
  const percent = toNumber(p.percent);
  const seconds = toNumber(p.seconds);
  const page = toNumber(p.page);
  const out = {
    percent: percent !== null && percent >= 0 ? Math.min(100, percent) : null,
    seconds: seconds !== null && seconds >= 0 ? seconds : null,
    page: page !== null && page >= 0 ? Math.floor(page) : null,
    updatedAt: isoTime(p.updatedAt)
  };
  return out.percent !== null || out.seconds !== null || out.page !== null ? out : null;
}

function ids(value) {
  const out = {};
  for (const [kind, pattern] of Object.entries(ID_PATTERNS)) {
    const v = String(value?.[kind] ?? '').trim().toLowerCase();
    out[kind] = pattern.test(v) ? v : null;
  }
  return out;
}

export function normalizeBundle(bundle) {
  const titles = list(bundle?.titles).filter((t) => t && (t.title || t.isbn || t.series || t.koreaderMd5)).map((t) => {
    const out = {
      key: String(t.key || bookImportKey(t)).slice(0, 300),
      title: cleanText(t.title, 500) || cleanText(t.series, 500),
      author: cleanText(t.author, 300),
      isbn: normalizeIsbn(String(t.isbn || '')) || null,
      mediaType: BOOK_TYPES.has(t.mediaType) ? t.mediaType : null,
      status: BOOK_STATUS.has(t.status) ? t.status : null,
      finishes: sortedDates(t.finishes),
      progress: position(t.progress),
      rating: rating(t.rating),
      libraries: list(t.libraries).map(String),
      highlights: list(t.highlights).filter((h) => h && typeof h === 'object').map((h) => ({ ...h, color: HIGHLIGHT_COLORS.has(h.color) ? h.color : 'yellow' })),
      bookmarks: list(t.bookmarks).filter((b) => b && typeof b === 'object'),
      readingTime: readingTime(t.readingTime),
      series: cleanText(t.series, 500),
      volume: toNumber(t.volume),
      volumesRead: count(t.volumesRead),
      koreaderMd5: /^[0-9a-f]{32}$/i.test(String(t.koreaderMd5 || '')) ? String(t.koreaderMd5).toLowerCase() : null,
      path: cleanText(t.path, 2000)
    };
    return out;
  });
  const videos = list(bundle?.videos).filter((v) => v && VIDEO_TYPES.has(v.type) && (v.title || Object.values(ids(v.ids)).some(Boolean))).map((v) => ({
    key: String(v.key || `${v.type}:${v.title}:${v.year || ''}`).slice(0, 300),
    type: v.type,
    ids: ids(v.ids),
    title: cleanText(v.title, 500),
    year: count(v.year) || null,
    altTitles: list(v.altTitles).map((a) => cleanText(a, 500)).filter(Boolean).slice(0, 10),
    season: count(v.season),
    episode: count(v.episode),
    episodesWatched: count(v.episodesWatched),
    status: VIDEO_STATUS.has(v.status) ? v.status : null,
    watches: [...new Set(list(v.watches).map(watchTime).filter(Boolean))].sort(),
    position: position(v.position),
    rating: rating(v.rating),
    libraries: list(v.libraries).map(String),
    path: cleanText(v.path, 2000)
  }));
  return {
    titles,
    videos,
    libraries: list(bundle?.libraries).filter((l) => l && l.key),
    warnings: list(bundle?.warnings).filter((w) => w && w.code)
  };
}

const TIMED = new Set(['audiobook', 'podcast', 'movie', 'show', 'anime']);

// A position as a percent of this server's copy: seconds against its length, a page against
// its pages, else the percent the other app gave. null when that can't be known.
export function progressPercent(item, progress) {
  if (!progress) return null;
  // A file not probed yet has no length; the other app's percent still says how far along.
  if (TIMED.has(item.media_type) && progress.seconds !== null && progress.seconds !== undefined && item.duration > 0) {
    return Math.min(100, (progress.seconds / item.duration) * 100);
  }
  if (item.format !== 'epub' && progress.page !== null && progress.page !== undefined && item.total_pages > 0) {
    return Math.min(100, (progress.page / item.total_pages) * 100);
  }
  return progress.percent ?? null;
}

// ── Books, audiobooks and manga ───────────────────────────────────────────────────────

// The books, audiobooks and manga this person can see, as matching needs them.
export function loadLibrary(db, user) {
  return db.all(`
    SELECT i.id, i.title, i.author, i.isbn, i.media_type, i.format, i.path, i.total_pages, i.duration,
      i.series, i.volume, i.koreader_hash FROM items i
    WHERE i.media_type IN ('book', 'audiobook', 'manga', 'podcast') AND i.extra_type IS NULL
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(user, 'i')}
  `, [user.id]);
}

// The last folder and the file name: where two servers read the same media folder, mounted
// at different places, these still agree.
export function pathTail(p) {
  const parts = String(p || '').replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.length ? parts.slice(-2).join('/').normalize('NFC').toLowerCase() : null;
}

// normalizeTitle keeps only a–z, which leaves a Japanese, Chinese, Korean or Cyrillic title
// empty: those are keyed by their own letters instead.
export const bookTitleKey = (title) => normalizeTitle(title) || (videoTitleKey(title) ? `u:${videoTitleKey(title)}` : '');

// What names a title that isn't on this server, on a list or in the ledger: the CSV import's
// key, so both imports agree, unless that would fold titles together. It drops "Vol. 2" and
// every letter outside a–z, so later volumes and titles in another script are told apart.
// Volume 1 keeps the plain key: a series of one volume is often not numbered at all.
export function bookImportKey(row) {
  if (row.isbn) return importKey(row);
  const base = normalizeTitle(row.title) || !bookTitleKey(row.title)
    ? importKey(row)
    : `t:${crypto.createHash('sha1').update(titleAuthorKey(row)).digest('hex').slice(0, 20)}`;
  const volume = row.series ? toNumber(row.volume) : null;
  return volume !== null && volume !== 1 ? `${base}#${volume}` : base;
}

const volumeKey = (series, volume) => `${normalizeTitle(series)}#${Number(volume)}`;

// Every library title a row could be: by KOReader's hash or ISBN, by its file, by series and
// volume, else by title and author, also with the title cut before a subtitle. A title alone
// only counts when the row names no author and one library title has it.
export function matcher(items) {
  const byHash = new Map();
  const byIsbn = new Map();
  const byPath = new Map();
  const byVolume = new Map();
  const bySeries = new Map();
  const byKey = new Map();
  const byTitle = new Map();
  const add = (map, key, item) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  };
  for (const it of items) {
    if (it.koreader_hash) add(byHash, it.koreader_hash, it);
    if (it.isbn) add(byIsbn, it.isbn, it);
    const tail = pathTail(it.path);
    if (tail) add(byPath, tail, it);
    if (it.series) {
      add(bySeries, normalizeTitle(it.series), it);
      if (it.volume !== null && it.volume !== undefined) add(byVolume, volumeKey(it.series, it.volume), it);
    }
    const t = bookTitleKey(it.title);
    if (!t) continue;
    add(byKey, `${t}|${authorKey(it.author)}`, it);
    add(byTitle, t, it);
  }
  const find = (row) => {
    if (row.koreaderMd5 && byHash.has(row.koreaderMd5)) return byHash.get(row.koreaderMd5);
    if (row.isbn && byIsbn.has(row.isbn)) return byIsbn.get(row.isbn);
    const tail = pathTail(row.path);
    if (tail && byPath.has(tail)) return byPath.get(tail);
    if (row.series && row.volume !== null && row.volume !== undefined) {
      const hits = byVolume.get(volumeKey(row.series, row.volume));
      if (hits?.length) return hits;
    }
    const title = String(row.title || '');
    for (const t of [bookTitleKey(title), bookTitleKey(title.split(/\s*[:(（：]\s*/)[0])]) {
      if (!t) continue;
      const hits = row.author ? byKey.get(`${t}|${authorKey(row.author)}`) : null;
      if (hits?.length) return hits;
      const sameTitle = byTitle.get(t);
      if (!row.author && sameTitle?.length === 1) return sameTitle;
    }
    return [];
  };
  // A whole series' volumes, in order (a tracker's "read 12 volumes").
  find.volumes = (series) => (bySeries.get(normalizeTitle(series)) || [])
    .filter((it) => it.volume !== null && it.volume !== undefined)
    .sort((a, b) => a.volume - b.volume);
  return find;
}

// One title from the hits, or none when it's a guess: an ebook and an audiobook of the same
// book are told apart by the format the other app had, two copies of one kind are not.
export function choose(hits, mediaType) {
  const same = mediaType ? hits.filter((h) => h.media_type === mediaType) : [];
  const pool = same.length ? same : hits;
  if (pool.length === 1) return { item: pool[0] };
  return { item: null, ambiguous: pool.length > 1 };
}

// ── Movies, shows and anime ───────────────────────────────────────────────────────────

// The films and episodes this person can see. Episodes carry their show's ids (from the
// show's folder, an .nfo or a metadata match), and volume is season + episode / 1000.
export function loadVideoLibrary(db, user) {
  return db.all(`
    SELECT i.id, i.title, i.series, i.volume, i.media_type, i.library_id, i.release_date, i.duration, i.path,
      i.tmdb_id, i.imdb_id, i.tvdb_id, i.anilist_id, i.mal_id FROM items i
    WHERE i.media_type IN ('movie', 'show', 'anime') AND i.extra_type IS NULL
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(user, 'i')}
  `, [user.id]);
}

// Titles compared across languages and punctuation: "Amélie", "amelie" and "Amelie!" agree,
// and Japanese titles keep their letters (normalizeTitle keeps only a–z).
export function videoTitleKey(title) {
  return String(title || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(?:the|a|an)\s+/, '');
}

const yearOf = (date) => {
  const y = Number(String(date || '').slice(0, 4));
  return y > 1800 ? y : null;
};

export function seasonEpisode(volume) {
  if (volume === null || volume === undefined) return null;
  const season = Math.floor(volume);
  return { season, episode: Math.round((volume - season) * 1000) };
}

const ID_KINDS = ['tmdb', 'imdb', 'tvdb', 'anilist', 'mal'];
const itemIds = (it) => ({ tmdb: it.tmdb_id, imdb: it.imdb_id, tvdb: it.tvdb_id, anilist: it.anilist_id, mal: it.mal_id });

// → find(entry): { movies: [items], how } | { shows: [show], how } | { ambiguous: true } | null.
// A show is one series in one media folder: { mediaType, title, year, ids, episodes, items }.
// An id names one film or show, so every copy that carries it counts (a 4K and an HD file of
// one film); a title that fits two different ones is a guess, and isn't taken.
export function videoMatcher(items) {
  const movieIds = new Map();
  const movieTitles = new Map();
  const showIds = new Map();
  const showTitles = new Map();
  const shows = new Map();
  const add = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    if (!map.get(key).includes(value)) map.get(key).push(value);
  };

  for (const it of items) {
    // A film kept in a show or anime folder has no episode number.
    const film = it.media_type === 'movie' || !it.series || it.volume === null || it.volume === undefined;
    if (film) {
      it.year = yearOf(it.release_date);
      for (const [kind, id] of Object.entries(itemIds(it))) {
        // TMDB numbers films and shows separately.
        if (id && !(kind === 'tmdb' && it.media_type !== 'movie' && it.series)) add(movieIds, `${kind}:${String(id).toLowerCase()}`, it);
      }
      const key = videoTitleKey(it.title);
      if (key) add(movieTitles, key, it);
      continue;
    }
    const groupKey = `${it.library_id}|${it.media_type}|${it.series}`;
    if (!shows.has(groupKey)) {
      shows.set(groupKey, { key: groupKey, mediaType: it.media_type, title: it.series, year: null, ids: {}, episodes: new Map(), items: [] });
    }
    const show = shows.get(groupKey);
    show.items.push(it);
    const se = seasonEpisode(it.volume);
    const epKey = `${se.season}|${se.episode}`;
    if (!show.episodes.has(epKey)) show.episodes.set(epKey, []);
    show.episodes.get(epKey).push(it);
    // The show's year is its first season's: specials (season 0) can be much older or newer.
    const y = yearOf(it.release_date);
    if (y && se.season >= 1 && (!show.year || y < show.year)) show.year = y;
    for (const [kind, id] of Object.entries(itemIds(it))) if (id && !show.ids[kind]) show.ids[kind] = String(id).toLowerCase();
  }
  for (const show of shows.values()) {
    for (const [kind, id] of Object.entries(show.ids)) add(showIds, `${kind}:${id}`, show);
    add(showTitles, videoTitleKey(show.title), show);
    show.items.sort((a, b) => a.volume - b.volume);
  }

  // Two hits are the same title when they share an id.
  const idsOf = (hit) => (hit.items ? hit.ids : itemIds(hit));
  const sameTitle = (hits) => {
    const first = idsOf(hits[0]);
    return hits.every((h) => {
      const other = idsOf(h);
      return ID_KINDS.some((k) => first[k] && String(first[k]).toLowerCase() === String(other[k] || '').toLowerCase());
    });
  };
  const settle = (hits, how, field) => {
    if (!hits.length) return null;
    if (hits.length > 1 && how === 'title' && !sameTitle(hits)) return { ambiguous: true };
    return { [field]: hits, how };
  };

  const byYear = (hits, year, yearOfHit) => {
    if (!year) return hits;
    const exact = hits.filter((h) => yearOfHit(h) === year);
    if (exact.length) return exact;
    const near = hits.filter((h) => yearOfHit(h) && Math.abs(yearOfHit(h) - year) <= 1);
    if (near.length) return near;
    return hits.filter((h) => !yearOfHit(h));
  };
  const titleKeys = (entry) => [...new Set([entry.title, ...entry.altTitles].map(videoTitleKey).filter(Boolean))];

  function findMovie(entry) {
    for (const kind of ID_KINDS) {
      if (kind === 'tmdb' && entry.type !== 'movie') continue;
      const id = entry.ids[kind];
      if (id && movieIds.has(`${kind}:${id}`)) return { movies: movieIds.get(`${kind}:${id}`), how: kind };
    }
    for (const key of titleKeys(entry)) {
      const hits = byYear(movieTitles.get(key) || [], entry.year, (h) => h.year);
      const found = settle(hits, 'title', 'movies');
      if (found) return found;
    }
    return null;
  }

  function findShow(entry) {
    for (const kind of ['tvdb', 'tmdb', 'imdb', 'anilist', 'mal']) {
      if (kind === 'tmdb' && entry.type === 'movie') continue;
      const id = entry.ids[kind];
      if (id && showIds.has(`${kind}:${id}`)) return { shows: showIds.get(`${kind}:${id}`), how: kind };
    }
    for (const key of titleKeys(entry)) {
      const hits = byYear(showTitles.get(key) || [], entry.year, (h) => h.year);
      const found = settle(hits, 'title', 'shows');
      if (found) return found;
    }
    return null;
  }

  return (entry) => {
    if (entry.type === 'movie') return findMovie(entry);
    const episodic = entry.season !== null || entry.episode !== null || entry.episodesWatched !== null;
    // An anime entry can be a film; one with episodes never is.
    return findShow(entry) || (entry.type === 'anime' && !episodic ? findMovie(entry) : null);
  };
}
