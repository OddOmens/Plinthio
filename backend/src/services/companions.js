// An ebook and its audiobook as one story: linked editions open each other at the same place.
//
// Links live in item_companions (book_id, audio_id, source). The matcher links an ebook and an
// audiobook automatically when they share an ISBN, or the same title and author once the
// usual noise is stripped ("(Unabridged)", "A Novel", series numbers, punctuation). It only
// links when exactly one of each matches, so two editions of a book never guess. Editors can
// link and unlink by hand; an unlink is kept (source 'unlinked') so a rescan doesn't redo it.
//
// Positions map by share of the whole: 40% through the ebook is 40% through the audiobook.
// Narration pace varies, so on the audio side the time is moved back to the start of the
// chapter it lands in when that chapter began less than two minutes earlier: starting a
// chapter is less jarring than starting mid-sentence.

import { accessSql } from './visibility.js';
import { logger } from './logger.js';

export const BOOK_TYPES = new Set(['book']);
export const AUDIO_TYPES = new Set(['audiobook']);
const SNAP_SECONDS = 120;

const NOISE = [
  /\((?:un)?abridged\)/gi,
  /\[(?:un)?abridged\]/gi,
  /\b(?:un)?abridged\b/gi,
  /\ba novel\b/gi,
  /\bbook\s+\d+\b/gi,
  /\bvol(?:ume)?\.?\s*\d+\b/gi,
  /\b(?:dramatized|full[- ]cast)\b.*$/gi
];

export function normalizeTitle(title) {
  let t = String(title || '').toLowerCase();
  for (const re of NOISE) t = t.replace(re, ' ');
  t = t.normalize('NFKD').replace(/[̀-ͯ]/g, '');
  t = t.replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  t = t.replace(/^(?:the|a|an)\s+/, '');
  return t;
}

// Every name word of two letters or more, sorted, so "Le Guin, Ursula K." and "Ursula K. Le
// Guin" agree, as do "A and B" and "B, A". Initials drop out, so "J.R.R." needn't match "John".
export function authorKey(author) {
  const words = String(author || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z\s]/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 2 && w !== 'and');
  return [...new Set(words)].sort().join(' ');
}

// The full title, and the title before any subtitle ("Dune: Deluxe Edition" → "dune"), each
// with the authors. Either may match; the one-to-one rule keeps that from guessing.
export function matchKeys(item) {
  const raw = String(item.title || '');
  const short = raw.split(/\s*[:\u2013\u2014]\s*|\s+-\s+/)[0];
  const authors = authorKey(item.author);
  const keys = new Set();
  for (const t of [normalizeTitle(raw), normalizeTitle(short)]) {
    if (t) keys.add(`${t}|${authors}`);
  }
  return [...keys];
}

// Links every ebook/audiobook pair that matches one-to-one and isn't linked yet.
export async function autoMatchCompanions(db) {
  const rows = await db.all(`
    SELECT id, title, author, isbn, media_type FROM items
    WHERE media_type IN ('book', 'audiobook') AND extra_type IS NULL AND missing_since IS NULL
  `);
  const existing = await db.all('SELECT book_id, audio_id, source FROM item_companions');
  const taken = new Set();
  const refused = new Set();
  for (const link of existing) {
    if (link.source === 'unlinked') refused.add(`${link.book_id}|${link.audio_id}`);
    else {
      taken.add(link.book_id);
      taken.add(link.audio_id);
    }
  }

  const groups = new Map();
  const add = (key, row) => {
    if (!key) return;
    if (!groups.has(key)) groups.set(key, { book: [], audio: [] });
    groups.get(key)[BOOK_TYPES.has(row.media_type) ? 'book' : 'audio'].push(row);
  };
  for (const row of rows) {
    for (const key of matchKeys(row)) add(key, row);
    if (row.isbn) add(`isbn:${row.isbn}`, row);
  }

  let linked = 0;
  // ISBN groups first: they're the surer match.
  const keys = [...groups.keys()].sort((a, b) => (b.startsWith('isbn:') ? 1 : 0) - (a.startsWith('isbn:') ? 1 : 0));
  for (const key of keys) {
    const { book, audio } = groups.get(key);
    if (book.length !== 1 || audio.length !== 1) continue;
    const [b] = book;
    const [a] = audio;
    if (taken.has(b.id) || taken.has(a.id) || refused.has(`${b.id}|${a.id}`)) continue;
    await db.run("INSERT OR IGNORE INTO item_companions (book_id, audio_id, source) VALUES (?, ?, 'auto')", [b.id, a.id]);
    taken.add(b.id);
    taken.add(a.id);
    linked++;
  }
  if (linked) logger.info('scan', `Linked ${linked} ebook and audiobook edition(s)`);
  return linked;
}

// The other edition's id for `itemId`, or null.
export async function companionIdFor(db, itemId) {
  const row = await db.get(
    "SELECT book_id, audio_id FROM item_companions WHERE source <> 'unlinked' AND (book_id = ? OR audio_id = ?)",
    [itemId, itemId]
  );
  if (!row) return null;
  return row.book_id === itemId ? row.audio_id : row.book_id;
}

export async function linkCompanions(db, bookId, audioId) {
  const clash = await db.get(
    "SELECT 1 FROM item_companions WHERE source <> 'unlinked' AND (book_id = ? OR audio_id = ?) AND NOT (book_id = ? AND audio_id = ?)",
    [bookId, audioId, bookId, audioId]
  );
  if (clash) return false;
  await db.run(`
    INSERT INTO item_companions (book_id, audio_id, source) VALUES (?, ?, 'manual')
    ON CONFLICT(book_id, audio_id) DO UPDATE SET source = 'manual'
  `, [bookId, audioId]);
  return true;
}

export async function unlinkCompanion(db, itemId) {
  const row = await db.get(
    "SELECT book_id, audio_id FROM item_companions WHERE source <> 'unlinked' AND (book_id = ? OR audio_id = ?)",
    [itemId, itemId]
  );
  if (!row) return false;
  await db.run("UPDATE item_companions SET source = 'unlinked' WHERE book_id = ? AND audio_id = ?", [row.book_id, row.audio_id]);
  return true;
}

// Where `percent` (0–100) through one edition lands in the other.
//   to audio: { seconds, percent } (snapped to a chapter start just before, if close)
//   to book:  { percent }
export function mapPosition(percent, target, chapters = []) {
  const p = Math.min(Math.max(Number(percent) || 0, 0), 100);
  if (!AUDIO_TYPES.has(target.media_type)) return { percent: round(p) };
  const duration = Number(target.duration) || 0;
  if (duration <= 0) return { seconds: 0, percent: round(p) };
  let seconds = (p / 100) * duration;
  const chapter = [...chapters].reverse().find((c) => c.start <= seconds);
  if (chapter && seconds - chapter.start <= SNAP_SECONDS) seconds = chapter.start;
  return { seconds: round(seconds), percent: round((seconds / duration) * 100) };
}

const round = (n) => Math.round(n * 100) / 100;

// The percentage a progress row stands for, whatever kind of item it belongs to.
export function progressPercent(item, progress) {
  if (!progress) return 0;
  if (progress.is_finished) return 100;
  if (AUDIO_TYPES.has(item.media_type) && item.duration > 0 && progress.current_time > 0) {
    return Math.min((progress.current_time / item.duration) * 100, 100);
  }
  return Number(progress.progress_percent) || 0;
}

// The companion as `user` may see it, or null.
export async function visibleItem(db, id, user) {
  return db.get(`
    SELECT i.* FROM items i WHERE i.id = ?
    AND NOT EXISTS (
      SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
    )${accessSql(user, 'i')}
  `, [id, user.id]);
}
