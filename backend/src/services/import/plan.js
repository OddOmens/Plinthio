// A bundle → a plan: each title matched to the library, each highlight placed in its EPUB,
// and each film, show or episode resolved to the items it touches. Reads the library and
// the books' files, writes nothing.

import { loadLibrary, matcher, choose, loadVideoLibrary, videoMatcher, seasonEpisode, videoTitleKey } from './model.js';
import { openEpub, placeHighlight } from './epubLocate.js';
import { MAX_HIGHLIGHTS_PER_ITEM } from './reconcile.js';
import { logger, oneLine } from '../logger.js';

const MAX_LISTED = 200;
// Placing reads the whole book's text, so the event loop gets a turn every so often.
const YIELD_EVERY = 50;
const yieldTurn = () => new Promise((resolve) => setImmediate(resolve));

function bookEntry(t, item, ambiguous) {
  return {
    key: t.key,
    title: t.title,
    author: t.author,
    isbn: t.isbn,
    series: t.series,
    volume: t.volume,
    mediaType: item?.media_type || t.mediaType || 'book',
    itemId: item?.id || null,
    ambiguous: !!ambiguous,
    status: t.status,
    finishes: t.finishes,
    progress: t.progress,
    rating: t.rating,
    libraries: t.libraries,
    bookmarks: item ? t.bookmarks : [],
    unplacedBookmarks: item ? 0 : t.bookmarks.length,
    readingTime: item ? t.readingTime : [],
    unplacedHours: item ? 0 : t.readingTime.length,
    highlights: []
  };
}

// A tracker's "read 12 volumes of this series": each volume up to there is read. The rating
// and want-to-read go on the first volume, where the series starts.
function seriesEntries(t, find) {
  const all = find.volumes(t.series);
  const sameKind = t.mediaType ? all.filter((v) => v.media_type === t.mediaType) : [];
  const volumes = sameKind.length ? sameKind : all;
  if (!volumes.length) return [bookEntry({ ...t, highlights: [] }, null, false)];
  const read = t.volumesRead ? volumes.filter((v) => v.volume <= t.volumesRead) : [];
  const entries = read.map((v) => bookEntry({ ...t, key: `${t.key}#${v.volume}`, title: v.title, status: 'read', finishes: [], progress: null, rating: null, libraries: [], bookmarks: [], readingTime: [] }, v));
  if (t.rating || t.status === 'want' || t.libraries.length) {
    const first = volumes[0];
    const existing = entries.find((e) => e.itemId === first.id);
    if (existing) {
      existing.rating = t.rating;
      existing.libraries = t.libraries;
    } else entries.push(bookEntry({ ...t, key: `${t.key}#${first.volume}`, title: first.title, status: t.status === 'want' ? 'want' : null, finishes: [], progress: null, bookmarks: [], readingTime: [] }, first));
  }
  return entries;
}

export async function buildPlan(db, user, bundle) {
  const find = matcher(await loadLibrary(db, user));
  const books = new Map();
  const titles = [];
  for (const t of bundle.titles) {
    if (t.series && t.volume === null && t.volumesRead !== null) {
      titles.push(...seriesEntries(t, find));
      continue;
    }
    const hits = find(t);
    const { item, ambiguous } = choose(hits, t.mediaType);
    const entry = bookEntry(t, item, ambiguous);
    if (t.highlights.length) {
      // Highlights belong to the EPUB, whichever edition the rest of the title matched.
      const epubs = hits.filter((h) => h.format === 'epub');
      let reason = null;
      if (epubs.length === 1) {
        entry.highlightItemId = epubs[0].id;
        if (!books.has(epubs[0].id)) books.set(epubs[0].id, { item: epubs[0], highlights: [] });
      } else reason = epubs.length > 1 ? 'ambiguous' : (hits.length ? 'notEpub' : 'noMatch');
      for (const h of t.highlights) {
        const out = { text: h.text, note: h.note, color: h.color, chapter: h.chapter, createdAt: h.createdAt, cfi: null, progress: null, reason };
        entry.highlights.push(out);
        if (!reason) books.get(epubs[0].id).highlights.push({ out, from: h });
      }
    }
    titles.push(entry);
  }

  // One book open at a time; each can be large. No book takes more highlights than it may
  // hold, so the ones past that aren't placed at all.
  for (const { item, highlights } of books.values()) {
    let book = null;
    try {
      book = openEpub(item.path);
    } catch (err) {
      logger.warn('import', `Could not open "${oneLine(item.title)}" to place highlights: ${oneLine(err.message)}`);
    }
    for (const [i, { out, from }] of highlights.entries()) {
      if (i >= MAX_HIGHLIGHTS_PER_ITEM) { out.reason = 'limit'; continue; }
      if (i && i % YIELD_EVERY === 0) await yieldTurn();
      const placed = book ? placeHighlight(book, from) : { reason: 'unreadable' };
      if (placed.cfi) {
        out.cfi = placed.cfi;
        out.progress = placed.progress;
      } else out.reason = placed.reason;
    }
    await yieldTurn();
  }

  const videos = bundle.videos.length ? planVideos(await loadVideoLibrary(db, user), bundle.videos) : [];
  return { libraries: bundle.libraries, warnings: bundle.warnings, titles, videos };
}

// ── Movies, shows and anime ───────────────────────────────────────────────────────────

// The episodes an entry is about, in order: one episode, the first n watched, a season or
// the whole show. Specials (season 0) count only when asked for by number.
function episodesFor(show, v) {
  if (v.episode !== null && v.season !== null) return show.episodes.get(`${v.season}|${v.episode}`) || [];
  const inSeason = (it) => {
    const { season } = seasonEpisode(it.volume);
    return v.season !== null ? season === v.season : season >= 1;
  };
  const pool = show.items.filter(inSeason);
  if (v.episodesWatched !== null) {
    // Numbered from 1 within the season, or across the show for one counted from its start.
    const seasons = new Set(pool.map((it) => seasonEpisode(it.volume).season));
    if (v.season !== null || seasons.size === 1) return pool.filter((it) => seasonEpisode(it.volume).episode <= v.episodesWatched);
    return pool.slice(0, v.episodesWatched);
  }
  return pool;
}

function planVideo(v, find) {
  const entry = {
    key: v.key,
    type: v.type,
    title: v.title,
    year: v.year,
    status: v.status,
    // What the entry brings, so a title that isn't here is still counted per kind.
    brings: {
      watched: v.status === 'watched' || v.episodesWatched > 0 || (v.episode !== null && v.watches.length > 0),
      plays: v.watches.length,
      resume: !!v.position,
      rating: !!v.rating
    },
    targets: [],
    // The title as a list holds it: a film here as itself, anything else by its TMDB id or name.
    ref: { mediaType: v.type, itemId: null, tmdb: v.ids.tmdb, title: v.title, year: v.year, key: `v:${v.type}:${videoTitleKey(v.title).slice(0, 200)}:${v.year || ''}` },
    libraries: v.libraries,
    ambiguous: false,
    reason: null
  };
  const found = find(v);
  if (!found || found.ambiguous) {
    entry.ambiguous = !!found?.ambiguous;
    entry.reason = entry.ambiguous ? 'ambiguous' : 'noMatch';
    return entry;
  }

  const targets = new Map();
  const target = (item) => {
    if (!targets.has(item.id)) targets.set(item.id, { itemId: item.id, watched: false, watches: [], position: null, rating: null });
    return targets.get(item.id);
  };
  if (found.movies) {
    for (const item of found.movies) {
      const t = target(item);
      t.watched = entry.brings.watched || v.watches.length > 0;
      t.watches = v.watches;
      t.position = v.position;
      t.rating = v.rating;
    }
    const film = found.movies[0];
    entry.ref = { ...entry.ref, mediaType: film.media_type, itemId: film.id, tmdb: v.ids.tmdb || (film.media_type === 'movie' ? film.tmdb_id : null), title: v.title || film.title };
  } else {
    for (const show of found.shows) {
      const episodes = episodesFor(show, v);
      if (v.episode !== null && v.season !== null) {
        for (const item of episodes) {
          const t = target(item);
          t.watched = v.status === 'watched' || v.watches.length > 0;
          t.watches = v.watches;
          t.position = v.position;
          t.rating = v.rating;
        }
      } else {
        const marking = v.status === 'watched' || v.episodesWatched > 0;
        if (marking) for (const item of episodes) target(item).watched = true;
        if (marking && v.watches.length && episodes.length) target(episodes[episodes.length - 1]).watches = v.watches;
        // Plinthio rates each entry of a show, so a show's (or season's) rating goes on its first.
        const first = episodes[0] || show.items.find((it) => seasonEpisode(it.volume).season >= 1) || show.items[0];
        if (v.rating && first) target(first).rating = v.rating;
      }
    }
    const show = found.shows[0];
    entry.ref = { ...entry.ref, mediaType: show.mediaType, tmdb: v.ids.tmdb || show.ids.tmdb || null, title: v.title || show.title };
    if (!targets.size && (entry.brings.watched || entry.brings.plays || entry.brings.resume || entry.brings.rating)) entry.reason = 'noEpisode';
  }
  entry.targets = [...targets.values()];
  return entry;
}

export function planVideos(items, videos) {
  const find = videoMatcher(items);
  return videos.map((v) => planVideo(v, find));
}

// What the person sees before confirming, besides the counts: titles not on the server and
// highlights that couldn't be placed (the first few hundred of each).
export function planLists(plan) {
  const unmatched = plan.titles
    .filter((t) => !t.itemId && !t.highlightItemId)
    .slice(0, MAX_LISTED)
    .map((t) => ({ title: t.title, author: t.author, reason: t.ambiguous ? 'ambiguous' : 'noMatch' }));
  for (const v of plan.videos || []) {
    if (unmatched.length >= MAX_LISTED) break;
    // A title only on the watchlist isn't missing: it is added as one to look out for.
    if (v.reason && !(v.reason === 'noMatch' && v.status === 'want' && !Object.values(v.brings).some(Boolean))) {
      unmatched.push({ title: v.title, year: v.year, reason: v.reason });
    }
  }
  const unplaced = [];
  for (const t of plan.titles) {
    for (const h of t.highlights) {
      // A book that isn't here is already in the titles list.
      if (!h.cfi && h.reason !== 'noMatch' && unplaced.length < MAX_LISTED) unplaced.push({ title: t.title, text: String(h.text || '').slice(0, 200), reason: h.reason });
    }
  }
  return { unmatched, unplaced };
}
