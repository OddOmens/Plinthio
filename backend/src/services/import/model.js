// What every import source hands the engine, and the library matching they share.
//
// A source turns its files into a bundle:
//   { titles: [{ key, title, author, isbn, mediaType, status: 'read'|'reading'|'want'|null,
//                finishes: ['YYYY-MM-DD'], progress: { percent, updatedAt } | null,
//                rating (½–5) | null, libraries: [libraryKey],
//                highlights: [{ text, note, color, chapter, createdAt, cfi?, xpointer? }] }],
//     libraries: [{ key, name | null, file }], warnings: [{ code, file }] }

import { normalizeTitle, authorKey } from '../companions.js';
import { accessSql } from '../visibility.js';

const AUDIO = new Set(['m4b', 'm4a', 'mp3', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wma']);
const COMIC = new Set(['cbz', 'cbr', 'cb7', 'cbt']);

export function mediaTypeForFormat(format) {
  const f = String(format || '').toLowerCase();
  if (AUDIO.has(f)) return 'audiobook';
  if (COMIC.has(f)) return 'manga';
  return 'book';
}

export const titleAuthorKey = (row) => `${normalizeTitle(row.title)}|${authorKey(row.author)}`;

// The books, audiobooks and manga this person can see, as matching needs them.
export function loadLibrary(db, user) {
  return db.all(`
    SELECT i.id, i.title, i.author, i.isbn, i.media_type, i.format, i.path, i.total_pages, i.duration FROM items i
    WHERE i.media_type IN ('book', 'audiobook', 'manga') AND i.extra_type IS NULL
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(user, 'i')}
  `, [user.id]);
}

// Every library title a row could be: by ISBN, else by title and author, also with the
// title cut before a subtitle. A title alone only counts when the row names no author and
// one library title has it.
export function matcher(items) {
  const byIsbn = new Map();
  const byKey = new Map();
  const byTitle = new Map();
  const add = (map, key, item) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  };
  for (const it of items) {
    if (it.isbn) add(byIsbn, it.isbn, it);
    const t = normalizeTitle(it.title);
    if (!t) continue;
    add(byKey, `${t}|${authorKey(it.author)}`, it);
    add(byTitle, t, it);
  }
  return (row) => {
    if (row.isbn && byIsbn.has(row.isbn)) return byIsbn.get(row.isbn);
    const title = String(row.title || '');
    for (const t of [normalizeTitle(title), normalizeTitle(title.split(/\s*[:(]\s*/)[0])]) {
      if (!t) continue;
      const hits = row.author ? byKey.get(`${t}|${authorKey(row.author)}`) : null;
      if (hits?.length) return hits;
      const sameTitle = byTitle.get(t);
      if (!row.author && sameTitle?.length === 1) return sameTitle;
    }
    return [];
  };
}

// One title from the hits, or none when it's a guess: an ebook and an audiobook of the same
// book are told apart by the format the other app had, two copies of one kind are not.
export function choose(hits, mediaType) {
  const same = mediaType ? hits.filter((h) => h.media_type === mediaType) : [];
  const pool = same.length ? same : hits;
  if (pool.length === 1) return { item: pool[0] };
  return { item: null, ambiguous: pool.length > 1 };
}
