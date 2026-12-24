// A plan against what this person already has. The same walk counts for the preview and
// writes for the import, so what was shown is what happens. The rules:
//   - finishing only moves forward: nothing is un-finished, deleted or moved back
//   - progress is taken only when it is further along and newer than this server's
//   - a rating this person already gave is kept
//   - reading time only fills hours this server has no measured time for
//   - the ledger (import_records) remembers what was brought in, so running an import again
//     adds nothing, and a highlight, bookmark or read deleted afterwards stays deleted
// Titles are checked against what the person can see again here: access may have changed
// since the preview.
//
// The walk itself only reads. With write, it returns the statements that make the changes,
// for the caller to run together in one short transaction on the shared connection.

import crypto from 'crypto';
import { loadLibrary, loadVideoLibrary, progressPercent, bookImportKey } from './model.js';

// Books: finished, reads, progress, readingTime, toRead. Video: watched, plays, resume,
// watchlist. Ratings and libraries are both's.
export const KINDS = ['finished', 'reads', 'progress', 'readingTime', 'watched', 'plays', 'resume', 'ratings', 'toRead', 'watchlist', 'libraries', 'highlights', 'bookmarks'];
export const MAX_HIGHLIGHTS_PER_ITEM = 5000;
const MAX_BOOKMARKS_PER_ITEM = 500;
const DAY = 86400000;
const TIMED = new Set(['audiobook', 'podcast', 'movie', 'show', 'anime']);
// The video player counts a title as watched from here (routes/progress.js).
const WATCHED_PERCENT = 98;

const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 24);
const sqlTime = (iso) => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');
const parseSqlTime = (v) => (v ? Date.parse(`${String(v).replace(' ', 'T')}Z`) : NaN);
// A finish dated by day only is put at midday, so it lands on that day in any time zone.
const finishAt = (date) => (date.length === 10 ? `${date}T12:00:00Z` : date);

// Want to Read for books and manga, Want to Listen for audiobooks and podcasts: the names the
// CSV import already uses, so both imports fill the same lists. Films and shows go to one
// Watchlist that takes any media, as the libraries made with + do.
const WANT_LISTS = {
  read: { name: 'Want to Read', type: 'readlist', category: 'read' },
  listen: { name: 'Want to Listen', type: 'readlist', category: 'listen' },
  watch: { name: 'Watchlist', type: 'collection', category: null }
};

// → counts, or with write { counts, writes: [[sql, params]] }.
export async function reconcile(db, user, source, plan, { write = false, libraryNames = {} } = {}) {
  const userId = user.id;
  const counts = Object.fromEntries(KINDS.map((k) => [k, { add: 0, already: 0, kept: 0, missing: 0 }]));
  const videos = plan.videos || [];
  const visible = new Map((await loadLibrary(db, user)).map((i) => [i.id, i]));
  if (videos.length) for (const i of await loadVideoLibrary(db, user)) visible.set(i.id, i);
  const writes = [];
  const later = (sql, params) => { writes.push([sql, params]); };

  const recorded = async (key) => !!(await db.get('SELECT 1 FROM import_records WHERE user_id = ? AND source = ? AND record_key = ?', [userId, source, key]));
  const record = (key, itemId) => later('INSERT OR IGNORE INTO import_records (user_id, source, record_key, item_id) VALUES (?, ?, ?, ?)', [userId, source, key, itemId]);

  // Lists are found by name and made on first use, so a preview never creates one.
  const lists = new Map();
  // → { id, list }: the list's id (null in a preview when it isn't made yet) and what names
  // it, which tells two lists apart before either has an id.
  async function list(name, type, category) {
    const key = `${type}|${category}|${name}`;
    if (lists.has(key)) return lists.get(key);
    let row = await db.get(`SELECT id FROM collections WHERE user_id = ? AND name = ? AND COALESCE(type, 'collection') = ? AND category IS ? ORDER BY created_at LIMIT 1`,
      [userId, name, type, category]);
    if (!row && write) {
      row = { id: crypto.randomUUID() };
      later('INSERT INTO collections (id, user_id, name, description, type, category) VALUES (?, ?, ?, ?, ?, ?)',
        [row.id, userId, name, '', type, category]);
    }
    const found = { id: row?.id || null, list: key };
    lists.set(key, found);
    return found;
  }
  // The writes wait, so each list's next position is counted here.
  const positions = new Map();
  async function nextPosition(collectionId) {
    if (!positions.has(collectionId)) {
      const row = await db.get(`
        SELECT COALESCE(MAX(position), -1) + 1 AS position FROM (
          SELECT position FROM collection_items WHERE collection_id = ?
          UNION ALL SELECT position FROM list_external_entries WHERE collection_id = ?
        )`, [collectionId, collectionId]);
      positions.set(collectionId, row.position);
    }
    const position = positions.get(collectionId);
    positions.set(collectionId, position + 1);
    return position;
  }
  // A title on a list: the library title when there is one, else the title to look for, by
  // its TMDB id when known (so the list links it once it's here, and it can be requested).
  // (In a preview the list may not exist yet: then everything would be added.)
  async function putOnList(kind, { id: collectionId, list: listKey }, item, outside) {
    const entry = item ? `item:${listKey}:${item.id}` : `title:${listKey}:${outside.source}:${outside.externalId}`;
    if (once(entry)) return;
    if (item) {
      const there = collectionId && await db.get('SELECT 1 FROM collection_items WHERE collection_id = ? AND item_id = ?', [collectionId, item.id]);
      if (there) { counts[kind].already++; return; }
      counts[kind].add++;
      if (write) later('INSERT OR IGNORE INTO collection_items (collection_id, item_id, position) VALUES (?, ?, ?)', [collectionId, item.id, await nextPosition(collectionId)]);
      return;
    }
    const there = collectionId && await db.get('SELECT 1 FROM list_external_entries WHERE collection_id = ? AND source = ? AND external_id = ?', [collectionId, outside.source, outside.externalId]);
    if (there) { counts[kind].already++; return; }
    counts[kind].add++;
    if (write) {
      later(`INSERT OR IGNORE INTO list_external_entries (id, collection_id, media_type, source, external_id, title, author, release_date, position)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [crypto.randomUUID(), collectionId, outside.mediaType, outside.source, outside.externalId,
        String(outside.title || '').slice(0, 300), outside.author || null, outside.releaseDate || null, await nextPosition(collectionId)]);
    }
  }
  const bookOutside = (t) => ({ mediaType: t.mediaType, source: 'import', externalId: bookImportKey(t), title: t.title, author: t.author });

  const libraryName = (lib) => {
    const name = typeof libraryNames[lib.key] === 'string' ? libraryNames[lib.key].trim() : (lib.name || '');
    return name.slice(0, 200);
  };
  async function putInLibraries(keys, item, outside) {
    for (const key of keys) {
      const lib = plan.libraries.find((l) => l.key === key);
      if (!lib) continue;
      // The name is given when the import is confirmed; one left empty isn't made.
      const name = libraryName(lib);
      if (!name && write) continue;
      // A library for any media, like the ones made with + in the side bar. (Unnamed, in a
      // preview, each file's library is still its own.)
      const target = name ? await list(name, 'collection', null) : { id: null, list: `unnamed|${lib.key}` };
      await putOnList('libraries', target, item, outside);
    }
  }

  // Two rows can land on one title (an ebook's highlights file and its reading history);
  // each change is counted, and made, once.
  const seen = new Set();
  const once = (key) => {
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  };
  const progressRow = (item) => db.get('SELECT "current_time", progress_percent, is_finished, updated_at FROM user_progress WHERE user_id = ? AND item_id = ?', [userId, item.id]);

  // Marked finished (or watched), unless it's being read or watched again here since.
  async function finish(kind, item, progress, dates) {
    if (once(`finished:${item.id}`)) return;
    const lastFinish = dates.length ? Date.parse(finishAt(dates[dates.length - 1])) : NaN;
    const started = progress?.progress_percent > 0 || progress?.current_time > 0;
    if (progress?.is_finished) counts[kind].already++;
    else if (started && parseSqlTime(progress.updated_at) > lastFinish + DAY) counts[kind].kept++;
    else {
      counts[kind].add++;
      if (write) {
        later(`INSERT INTO user_progress (user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, updated_at)
          VALUES (?, ?, 0, ?, ?, ?, 100, 1, CURRENT_TIMESTAMP)
          ON CONFLICT(user_id, item_id) DO UPDATE SET progress_percent = 100, is_finished = 1, is_skipped = 0, updated_at = CURRENT_TIMESTAMP`,
        [userId, item.id, item.duration || 0, item.total_pages || 0, item.total_pages || 0]);
      }
    }
  }

  // Each dated read or watch, for that year's Recap and history.
  async function pastPlays(kind, item, dates) {
    for (const date of dates) {
      const key = `finish:${item.id}:${date}`;
      if (once(key)) continue;
      const at = Date.parse(finishAt(date));
      // A finish this server already has within a day is the same one, whoever recorded it.
      const near = await db.get('SELECT 1 FROM play_finishes WHERE user_id = ? AND item_id = ? AND finished_at BETWEEN ? AND ?',
        [userId, item.id, sqlTime(at - DAY), sqlTime(at + DAY)]);
      if (near || await recorded(key)) { counts[kind].already++; continue; }
      counts[kind].add++;
      if (write) {
        // Dated by the other app, and estimated: it adds a finish to that year, not time spent.
        later(`INSERT INTO play_finishes (user_id, item_id, media_type, item_title, finished_at, estimated)
          VALUES (?, ?, ?, ?, ?, 1)`, [userId, item.id, item.media_type, item.title, sqlTime(at)]);
        record(key, item.id);
      }
    }
  }

  async function moveProgress(kind, item, local, position) {
    if (once(`progress:${item.id}`)) return;
    const from = { ...position, percent: progressPercent(item, position) };
    const localPercent = local?.progress_percent || 0;
    const localAt = parseSqlTime(local?.updated_at);
    const sourceAt = from.updatedAt ? Date.parse(from.updatedAt) : NaN;
    const started = localPercent > 0 || local?.current_time > 0;
    // A position whose share of this copy isn't known only fills a title not started here.
    if (from.percent === null || from.percent === undefined) {
      if (local?.is_finished || started) counts[kind].kept++;
      else {
        counts[kind].add++;
        if (write) later(...progressWrite(userId, item, from));
      }
      return;
    }
    if (local?.is_finished || localPercent > from.percent) counts[kind].kept++;
    else if (Math.abs(localPercent - from.percent) < 0.5) counts[kind].already++;
    else if (started && (Number.isNaN(sourceAt) || localAt > sourceAt)) counts[kind].kept++;
    else {
      counts[kind].add++;
      if (write) later(...progressWrite(userId, item, from));
    }
  }

  async function rate(item, rating) {
    if (once(`rating:${item.id}`)) return;
    const mine = await db.get('SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?', [userId, item.id]);
    if (mine) counts.ratings[mine.rating === rating ? 'already' : 'kept']++;
    else {
      counts.ratings.add++;
      if (write) later('INSERT INTO user_ratings (user_id, item_id, rating) VALUES (?, ?, ?)', [userId, item.id, rating]);
    }
  }

  // Measured time per hour, counted once per title: hours this server already measured, or
  // brought in before, stay as they are.
  async function addReadingTime(item, hours) {
    if (once(`hours:${item.id}`)) return;
    const have = new Set((await db.all('SELECT hour FROM play_hours WHERE user_id = ? AND item_id = ? AND estimated = 0', [userId, item.id])).map((r) => r.hour));
    const prefix = `hours:${item.id}:`;
    const brought = new Set((await db.all('SELECT record_key FROM import_records WHERE user_id = ? AND source = ? AND record_key >= ? AND record_key < ?',
      [userId, source, prefix, `${prefix}\uffff`])).map((r) => r.record_key.slice(prefix.length)));
    const fresh = hours.filter((h) => !have.has(h.hour) && !brought.has(h.hour));
    if (!fresh.length) { counts.readingTime.already++; return; }
    counts.readingTime.add++;
    if (!write) return;
    for (const h of fresh) {
      later(`INSERT OR IGNORE INTO play_hours (user_id, item_id, hour, media_type, seconds, pages, estimated)
        VALUES (?, ?, ?, ?, ?, ?, 0)`, [userId, item.id, h.hour, item.media_type, h.seconds, h.pages]);
      record(`${prefix}${h.hour}`, item.id);
    }
  }

  const highlightsAdded = new Map();
  const bookmarksAdded = new Map();

  for (const t of plan.titles) {
    const item = t.itemId ? visible.get(t.itemId) : null;
    const progress = item ? await progressRow(item) : null;

    if (t.status === 'read') {
      if (item) await finish('finished', item, progress, t.finishes);
      else counts.finished.missing++;
    }
    if (item) await pastPlays('reads', item, t.finishes);
    else counts.reads.missing += t.finishes.length;
    if (t.progress) {
      if (item) await moveProgress('progress', item, progress, t.progress);
      else counts.progress.missing++;
    }
    if (t.rating) {
      if (item) await rate(item, t.rating);
      else counts.ratings.missing++;
    }
    if (t.readingTime?.length && item) await addReadingTime(item, t.readingTime);
    else if (t.readingTime?.length || t.unplacedHours) counts.readingTime.missing++;

    if (t.status === 'want') {
      const mediaType = item?.media_type || t.mediaType;
      const want = WANT_LISTS[mediaType === 'audiobook' || mediaType === 'podcast' ? 'listen' : 'read'];
      await putOnList('toRead', await list(want.name, want.type, want.category), item, bookOutside(t));
    }
    await putInLibraries(t.libraries, item, bookOutside(t));

    const book = t.highlightItemId ? visible.get(t.highlightItemId) : null;
    for (const h of t.highlights) {
      if (!book || !h.cfi) { counts.highlights.missing++; continue; }
      const key = `highlight:${book.id}:${sha(h.cfi)}`;
      if (once(key)) continue;
      const same = await db.get('SELECT 1 FROM highlights WHERE user_id = ? AND item_id = ? AND cfi_range = ?', [userId, book.id, h.cfi]);
      if (same || await recorded(key)) { counts.highlights.already++; continue; }
      const { n } = await db.get('SELECT COUNT(*) AS n FROM highlights WHERE user_id = ? AND item_id = ?', [userId, book.id]);
      // Nothing is inserted during the walk, so the ones it would add count toward the limit too.
      const pending = highlightsAdded.get(book.id) || 0;
      if (n + pending >= MAX_HIGHLIGHTS_PER_ITEM) { counts.highlights.missing++; continue; }
      highlightsAdded.set(book.id, pending + 1);
      counts.highlights.add++;
      if (write) {
        later(`INSERT INTO highlights (id, user_id, item_id, cfi_range, text, color, note, chapter, progress, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
        [crypto.randomUUID(), userId, book.id, h.cfi, h.text, h.color, h.note, h.chapter, h.progress, h.createdAt ? sqlTime(h.createdAt) : null]);
        record(key, book.id);
      }
    }

    counts.bookmarks.missing += t.unplacedBookmarks || 0;
    for (const b of t.bookmarks || []) {
      const mark = item && bookmarkAt(item, b);
      if (!mark) { counts.bookmarks.missing++; continue; }
      const key = `bookmark:${item.id}:${mark.cfi ? sha(mark.cfi) : (TIMED.has(item.media_type) ? Math.round(mark.position) : mark.position)}`;
      if (once(key)) continue;
      // The same place already marked here: within a second of audio, or the same page or CFI.
      const same = await db.get(`SELECT 1 FROM bookmarks WHERE user_id = ? AND item_id = ? AND (cfi = ? OR (? IS NULL AND ABS(position - ?) < ?))`,
        [userId, item.id, mark.cfi, mark.cfi, mark.position, TIMED.has(item.media_type) ? 1 : 0.5]);
      if (same || await recorded(key)) { counts.bookmarks.already++; continue; }
      const { n } = await db.get('SELECT COUNT(*) AS n FROM bookmarks WHERE user_id = ? AND item_id = ?', [userId, item.id]);
      const pending = bookmarksAdded.get(item.id) || 0;
      if (n + pending >= MAX_BOOKMARKS_PER_ITEM) { counts.bookmarks.missing++; continue; }
      bookmarksAdded.set(item.id, pending + 1);
      counts.bookmarks.add++;
      if (write) {
        later(`INSERT INTO bookmarks (id, user_id, item_id, type, position, title, notes, cfi, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
        [crypto.randomUUID(), userId, item.id, item.media_type, mark.position, mark.title, mark.note, mark.cfi, mark.createdAt ? sqlTime(mark.createdAt) : null]);
        record(key, item.id);
      }
    }
  }

  for (const v of videos) {
    const film = v.ref.itemId ? visible.get(v.ref.itemId) : null;
    const outside = videoOutside(v.ref);
    if (!v.targets.length) {
      if (v.brings.watched) counts.watched.missing++;
      counts.plays.missing += v.brings.plays;
      if (v.brings.resume) counts.resume.missing++;
      if (v.brings.rating) counts.ratings.missing++;
    }
    for (const target of v.targets) {
      const item = visible.get(target.itemId);
      if (!item) {
        if (target.watched) counts.watched.missing++;
        counts.plays.missing += target.watches.length;
        if (target.position) counts.resume.missing++;
        if (target.rating) counts.ratings.missing++;
        continue;
      }
      const progress = await progressRow(item);
      if (target.watched) await finish('watched', item, progress, target.watches);
      await pastPlays('plays', item, target.watches);
      // A resume point at the very end is a finished watch, which the status above covers.
      if (target.position && !target.watched && !(progressPercent(item, target.position) >= WATCHED_PERCENT)) {
        await moveProgress('resume', item, progress, target.position);
      }
      if (target.rating) await rate(item, target.rating);
    }
    if (v.status === 'want') await putOnList('watchlist', await list(WANT_LISTS.watch.name, WANT_LISTS.watch.type, WANT_LISTS.watch.category), film, outside);
    await putInLibraries(v.libraries, film, outside);
  }
  return write ? { counts, writes } : counts;
}

function videoOutside(w) {
  return w.tmdb
    ? { mediaType: w.mediaType, source: 'tmdb', externalId: String(w.tmdb), title: w.title, releaseDate: w.year ? String(w.year) : null }
    : { mediaType: w.mediaType, source: 'import', externalId: w.key, title: w.title, releaseDate: w.year ? String(w.year) : null };
}

// Where a bookmark goes in this server's copy, as each player keeps it: seconds of audio, a
// page, or for an EPUB a CFI (which the reader needs to go there) with the percent. null when
// it can't be placed.
function bookmarkAt(item, b) {
  const base = { title: b.title ? String(b.title).slice(0, 300) : null, note: b.note ? String(b.note).slice(0, 5000) : null, createdAt: b.createdAt && !Number.isNaN(Date.parse(b.createdAt)) ? b.createdAt : null, cfi: null };
  if (TIMED.has(item.media_type)) {
    const seconds = Number(b.seconds);
    return Number.isFinite(seconds) && seconds >= 0 ? { ...base, position: seconds } : null;
  }
  if (item.format === 'epub') {
    const cfi = typeof b.cfi === 'string' && /^epubcfi\(.+\)$/.test(b.cfi) && b.cfi.length <= 2000 ? b.cfi : null;
    const percent = Number(b.percent);
    return cfi ? { ...base, cfi, position: Number.isFinite(percent) ? Math.round(percent) : 0 } : null;
  }
  const page = Number(b.page);
  return Number.isInteger(page) && page >= 0 ? { ...base, position: page } : null;
}

// The position as each player keeps it: the EPUB reader a percent (its CFI is cleared so it
// opens there rather than at the old spot), page readers a page, the audio and video players
// seconds.
function progressWrite(userId, item, { percent, seconds, page, updatedAt }) {
  const p = percent === null || percent === undefined ? null : Math.round(percent * 100) / 100;
  let currentTime = 0;
  let currentPage = Math.round(p || 0);
  let totalPages = 100;
  if (TIMED.has(item.media_type)) {
    currentTime = seconds ?? (item.duration && p !== null ? (item.duration * p) / 100 : 0);
    currentPage = 0;
    totalPages = 0;
  } else if (item.format !== 'epub' && item.total_pages > 0) {
    totalPages = item.total_pages;
    currentPage = page ?? Math.round((totalPages * (p || 0)) / 100);
  }
  const at = updatedAt ? sqlTime(updatedAt) : null;
  return [`INSERT INTO user_progress (user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, cfi, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, COALESCE(?, CURRENT_TIMESTAMP))
    ON CONFLICT(user_id, item_id) DO UPDATE SET current_time = excluded.current_time, duration = excluded.duration,
      current_page = excluded.current_page, total_pages = excluded.total_pages, progress_percent = excluded.progress_percent,
      cfi = NULL, is_skipped = 0, updated_at = excluded.updated_at`,
  [userId, item.id, currentTime, item.duration || 0, currentPage, totalPages, p ?? 0, at]];
}
