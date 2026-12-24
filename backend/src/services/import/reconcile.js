// A plan against what this person already has. The same walk counts for the preview and
// writes for the import, so what was shown is what happens. The rules:
//   - finishing only moves forward: nothing is un-finished, deleted or moved back
//   - progress is taken only when it is further along and newer than this server's
//   - a rating this person already gave is kept
//   - the ledger (import_records) remembers what was brought in, so running an import again
//     adds nothing, and a highlight or read deleted afterwards stays deleted
// Titles are checked against what the person can see again here: access may have changed
// since the preview.
//
// The walk itself only reads. With write, it returns the statements that make the changes,
// for the caller to run together in one short transaction on the shared connection.

import crypto from 'crypto';
import { loadLibrary } from './model.js';
import { importKey } from '../readingImport.js';

export const KINDS = ['finished', 'reads', 'progress', 'ratings', 'toRead', 'libraries', 'highlights'];
export const MAX_HIGHLIGHTS_PER_ITEM = 5000;
const DAY = 86400000;

const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 24);
const sqlTime = (iso) => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');
const parseSqlTime = (v) => (v ? Date.parse(`${String(v).replace(' ', 'T')}Z`) : NaN);

// Want to Read for books and manga, Want to Listen for audiobooks: the names the CSV import
// already uses, so both imports fill the same lists.
const WANT_LISTS = {
  read: { name: 'Want to Read', category: 'read' },
  listen: { name: 'Want to Listen', category: 'listen' }
};

// → counts, or with write { counts, writes: [[sql, params]] }.
export async function reconcile(db, user, source, plan, { write = false, libraryNames = {} } = {}) {
  const userId = user.id;
  const counts = Object.fromEntries(KINDS.map((k) => [k, { add: 0, already: 0, kept: 0, missing: 0 }]));
  const visible = new Map((await loadLibrary(db, user)).map((i) => [i.id, i]));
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
  // A title on a list: the library title when there is one, else the title to look for.
  // (In a preview the list may not exist yet: then everything would be added.)
  async function putOnList(kind, { id: collectionId, list: listKey }, t, item) {
    const entry = item ? `item:${listKey}:${item.id}` : `title:${listKey}:${importKey(t)}`;
    if (once(entry)) return;
    if (item) {
      const there = collectionId && await db.get('SELECT 1 FROM collection_items WHERE collection_id = ? AND item_id = ?', [collectionId, item.id]);
      if (there) { counts[kind].already++; return; }
      counts[kind].add++;
      if (write) later('INSERT OR IGNORE INTO collection_items (collection_id, item_id, position) VALUES (?, ?, ?)', [collectionId, item.id, await nextPosition(collectionId)]);
      return;
    }
    const key = importKey(t);
    const there = collectionId && await db.get("SELECT 1 FROM list_external_entries WHERE collection_id = ? AND source = 'import' AND external_id = ?", [collectionId, key]);
    if (there) { counts[kind].already++; return; }
    counts[kind].add++;
    if (write) {
      later(`INSERT OR IGNORE INTO list_external_entries (id, collection_id, media_type, source, external_id, title, author, position)
        VALUES (?, ?, ?, 'import', ?, ?, ?, ?)`, [crypto.randomUUID(), collectionId, t.mediaType, key, String(t.title).slice(0, 300), t.author, await nextPosition(collectionId)]);
    }
  }

  const libraryName = (lib) => {
    const name = typeof libraryNames[lib.key] === 'string' ? libraryNames[lib.key].trim() : (lib.name || '');
    return name.slice(0, 200);
  };
  // Two rows can land on one title (an ebook's highlights file and its reading history);
  // each change is counted, and made, once.
  const seen = new Set();
  const once = (key) => {
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  };
  const highlightsAdded = new Map();

  for (const t of plan.titles) {
    const item = t.itemId ? visible.get(t.itemId) : null;
    const progress = item ? await db.get('SELECT progress_percent, is_finished, updated_at FROM user_progress WHERE user_id = ? AND item_id = ?', [userId, item.id]) : null;

    if (t.status === 'read' && !(item && once(`finished:${item.id}`))) {
      // Reading it again here since the last finish there: that reading stands.
      const lastFinish = t.finishes.length ? Date.parse(`${t.finishes[t.finishes.length - 1]}T12:00:00Z`) : NaN;
      if (!item) counts.finished.missing++;
      else if (progress?.is_finished) counts.finished.already++;
      else if (progress?.progress_percent > 0 && parseSqlTime(progress.updated_at) > lastFinish + DAY) counts.finished.kept++;
      else {
        counts.finished.add++;
        if (write) {
          later(`INSERT INTO user_progress (user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, updated_at)
            VALUES (?, ?, 0, ?, ?, ?, 100, 1, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id, item_id) DO UPDATE SET progress_percent = 100, is_finished = 1, is_skipped = 0, updated_at = CURRENT_TIMESTAMP`,
          [userId, item.id, item.duration || 0, item.total_pages || 0, item.total_pages || 0]);
        }
      }
    }

    for (const date of t.finishes) {
      if (!item) { counts.reads.missing++; continue; }
      const key = `finish:${item.id}:${date}`;
      if (once(key)) continue;
      const at = Date.parse(`${date}T12:00:00Z`);
      // A finish this server already has within a day is the same read, whoever recorded it.
      const near = await db.get('SELECT 1 FROM play_finishes WHERE user_id = ? AND item_id = ? AND finished_at BETWEEN ? AND ?',
        [userId, item.id, sqlTime(at - DAY), sqlTime(at + DAY)]);
      if (near || await recorded(key)) { counts.reads.already++; continue; }
      counts.reads.add++;
      if (write) {
        // Dated by the other app, and estimated: it adds a finish to that year, not reading time.
        later(`INSERT INTO play_finishes (user_id, item_id, media_type, item_title, finished_at, estimated)
          VALUES (?, ?, ?, ?, ?, 1)`, [userId, item.id, item.media_type, item.title, `${date} 12:00:00`]);
        record(key, item.id);
      }
    }

    if (t.progress && !(item && once(`progress:${item.id}`))) {
      const source = t.progress;
      const localAt = parseSqlTime(progress?.updated_at);
      const sourceAt = source.updatedAt ? Date.parse(source.updatedAt) : NaN;
      if (!item) counts.progress.missing++;
      else if (progress?.is_finished || (progress?.progress_percent || 0) > source.percent) counts.progress.kept++;
      else if (Math.abs((progress?.progress_percent || 0) - source.percent) < 0.5) counts.progress.already++;
      else if (progress?.progress_percent > 0 && (Number.isNaN(sourceAt) || localAt > sourceAt)) counts.progress.kept++;
      else {
        counts.progress.add++;
        if (write) later(...progressWrite(userId, item, source));
      }
    }

    if (t.rating && !(item && once(`rating:${item.id}`))) {
      const mine = item ? await db.get('SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?', [userId, item.id]) : null;
      if (!item) counts.ratings.missing++;
      else if (mine) counts.ratings[mine.rating === t.rating ? 'already' : 'kept']++;
      else {
        counts.ratings.add++;
        if (write) later('INSERT INTO user_ratings (user_id, item_id, rating) VALUES (?, ?, ?)', [userId, item.id, t.rating]);
      }
    }

    if (t.status === 'want') {
      const mediaType = item?.media_type || t.mediaType;
      const want = WANT_LISTS[mediaType === 'audiobook' ? 'listen' : 'read'];
      const target = await list(want.name, 'readlist', want.category);
      await putOnList('toRead', target, t, item);
    }

    for (const key of t.libraries) {
      const lib = plan.libraries.find((l) => l.key === key);
      if (!lib) continue;
      // The name is given when the import is confirmed; one left empty isn't made.
      const name = libraryName(lib);
      if (!name && write) continue;
      // A library for any media, like the ones made with + in the side bar. (Unnamed, in a
      // preview, each file's library is still its own.)
      const target = name ? await list(name, 'collection', null) : { id: null, list: `unnamed|${lib.key}` };
      await putOnList('libraries', target, t, item);
    }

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
  }
  return write ? { counts, writes } : counts;
}

// The position as each reader keeps it: the EPUB reader a percent (its CFI is cleared so it
// opens there rather than at the old spot), page readers a page, the audio player seconds.
function progressWrite(userId, item, { percent, updatedAt }) {
  const p = Math.round(percent * 100) / 100;
  let currentTime = 0;
  let currentPage = Math.round(p);
  let totalPages = 100;
  if (item.media_type === 'audiobook') {
    currentTime = item.duration ? (item.duration * p) / 100 : 0;
    currentPage = 0;
    totalPages = 0;
  } else if (item.format !== 'epub' && item.total_pages > 0) {
    totalPages = item.total_pages;
    currentPage = Math.round((totalPages * p) / 100);
  }
  const at = updatedAt ? sqlTime(updatedAt) : null;
  return [`INSERT INTO user_progress (user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, cfi, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, COALESCE(?, CURRENT_TIMESTAMP))
    ON CONFLICT(user_id, item_id) DO UPDATE SET current_time = excluded.current_time, duration = excluded.duration,
      current_page = excluded.current_page, total_pages = excluded.total_pages, progress_percent = excluded.progress_percent,
      cfi = NULL, is_skipped = 0, updated_at = excluded.updated_at`,
  [userId, item.id, currentTime, item.duration || 0, currentPage, totalPages, p, at]];
}
