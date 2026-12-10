// Linked ebook/audiobook editions, and audiobook chapters an editor fixes. Mounted on /api/items
// next to routes/items.js (whose GET /:id/chapters reads the fixed chapters first).
import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken, requireEditor } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { shapeItem } from '../services/itemView.js';
import { isItemHiddenForUser } from '../services/visibility.js';
import {
  BOOK_TYPES, AUDIO_TYPES, companionIdFor, linkCompanions, unlinkCompanion, mapPosition,
  progressPercent, visibleItem, autoMatchCompanions
} from '../services/companions.js';
import { fetchAudibleChapters, searchAudible } from '../services/audible.js';

// Each route signs in itself: a router.use() here would run for every /api/items request.
const router = express.Router();

const validId = (req, res, next) => {
  if (!ITEM_ID_RE.test(req.params.id)) return sendError(req, res, 'P001', { message: 'Invalid item id' });
  next();
};

async function chaptersOf(db, item) {
  try {
    const override = item.chapters_override ? JSON.parse(item.chapters_override) : null;
    if (Array.isArray(override?.chapters)) return override.chapters;
  } catch (e) { /* fall through */ }
  try {
    const cached = item.chapters_json ? JSON.parse(item.chapters_json) : null;
    if (Array.isArray(cached?.chapters)) return cached.chapters;
  } catch (e) { /* none */ }
  return [];
}

// Links everything that matches now (also runs after each scan). Editors only.
router.post('/companions/match', authenticateToken, requireEditor, handle(async (req, res) => {
  const db = await getDb();
  res.json({ linked: await autoMatchCompanions(db) });
}));

// The other edition, and where this person's place in this one lands in it.
router.get('/:id/companion', authenticateToken, validId, handle(async (req, res) => {
  const db = await getDb();
  const item = await visibleItem(db, req.params.id, req.user);
  if (!item) return sendError(req, res, 'P002', { message: 'Item not found' });
  const otherId = await companionIdFor(db, item.id);
  const other = otherId ? await visibleItem(db, otherId, req.user) : null;
  if (!other) return res.json({ companion: null });

  const [mine, theirs] = await Promise.all([
    db.get('SELECT * FROM user_progress WHERE user_id = ? AND item_id = ?', [req.user.id, item.id]),
    db.get('SELECT * FROM user_progress WHERE user_id = ? AND item_id = ?', [req.user.id, other.id])
  ]);
  const percent = progressPercent(item, mine);
  const position = mapPosition(percent, other, await chaptersOf(db, other));

  const shaped = { ...other, current_time: theirs?.current_time, current_page: theirs?.current_page, progress_percent: theirs?.progress_percent, is_finished: theirs?.is_finished };
  await shapeItem(db, shaped, req.user);
  res.json({
    companion: shaped,
    // Where to open it to carry on from here, and whether this edition was used more recently.
    position,
    fromPercent: Math.round(percent * 100) / 100,
    thisIsNewer: !!mine && (!theirs || String(mine.updated_at) > String(theirs.updated_at))
  });
}));

// Carries this person's place across: saves the mapped position on the other edition, so any
// app opening it (web, iOS, KOReader via its own sync) resumes there.
router.post('/:id/companion/handoff', authenticateToken, validId, handle(async (req, res) => {
  const db = await getDb();
  const item = await visibleItem(db, req.params.id, req.user);
  if (!item) return sendError(req, res, 'P002', { message: 'Item not found' });
  const otherId = await companionIdFor(db, item.id);
  const other = otherId ? await visibleItem(db, otherId, req.user) : null;
  if (!other) return sendError(req, res, 'P002', { message: 'This title has no linked edition' });

  const mine = await db.get('SELECT * FROM user_progress WHERE user_id = ? AND item_id = ?', [req.user.id, item.id]);
  const percent = req.body?.percent !== undefined ? Number(req.body.percent) : progressPercent(item, mine);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return sendError(req, res, 'P001', { message: 'percent must be from 0 to 100' });
  const position = mapPosition(percent, other, await chaptersOf(db, other));

  if (AUDIO_TYPES.has(other.media_type)) {
    await db.run(`
      INSERT INTO user_progress (user_id, item_id, current_time, duration, progress_percent, is_finished, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, item_id) DO UPDATE SET
        current_time = excluded.current_time, duration = excluded.duration,
        progress_percent = excluded.progress_percent, is_finished = 0, is_skipped = 0,
        updated_at = CURRENT_TIMESTAMP
    `, [req.user.id, other.id, position.seconds, other.duration || 0, position.percent]);
  } else {
    // The reader's exact place (cfi) can't be worked out here: it's cleared, and the reader
    // opens at the percentage instead.
    const page = other.total_pages > 0 ? Math.max(Math.round((position.percent / 100) * other.total_pages), 1) : 0;
    await db.run(`
      INSERT INTO user_progress (user_id, item_id, current_page, total_pages, progress_percent, is_finished, cfi, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, NULL, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, item_id) DO UPDATE SET
        current_page = excluded.current_page, total_pages = excluded.total_pages,
        progress_percent = excluded.progress_percent, is_finished = 0, is_skipped = 0, cfi = NULL,
        updated_at = CURRENT_TIMESTAMP
    `, [req.user.id, other.id, page, other.total_pages || 0, position.percent]);
  }
  // Not recorded in play history: a handoff moves a bookmark, no time was spent.
  res.json({ companionId: other.id, mediaType: other.media_type, position });
}));

// Link this title with another edition by hand (an ebook with an audiobook). Editors only.
router.put('/:id/companion', authenticateToken, validId, requireEditor, handle(async (req, res) => {
  const otherId = String(req.body?.itemId || '');
  if (!ITEM_ID_RE.test(otherId)) return sendError(req, res, 'P001', { message: 'itemId is required' });
  const db = await getDb();
  const [a, b] = await Promise.all([visibleItem(db, req.params.id, req.user), visibleItem(db, otherId, req.user)]);
  if (!a || !b) return sendError(req, res, 'P002', { message: 'Item not found' });
  const book = BOOK_TYPES.has(a.media_type) ? a : (BOOK_TYPES.has(b.media_type) ? b : null);
  const audio = AUDIO_TYPES.has(a.media_type) ? a : (AUDIO_TYPES.has(b.media_type) ? b : null);
  if (!book || !audio) return sendError(req, res, 'P001', { message: 'Link an ebook with an audiobook' });
  if (!await linkCompanions(db, book.id, audio.id)) return sendError(req, res, 'P510');
  res.json({ bookId: book.id, audioId: audio.id });
}));

router.delete('/:id/companion', authenticateToken, validId, requireEditor, handle(async (req, res) => {
  const db = await getDb();
  const unlinked = await unlinkCompanion(db, req.params.id);
  if (!unlinked) return sendError(req, res, 'P002', { message: 'This title has no linked edition' });
  res.json({ unlinked: true });
}));

// ── Chapters ──────────────────────────────────────────────────────────────────────────

const MAX_CHAPTERS = 2000;

// [{ title, start }] (end optional) → clean, ordered chapters ending at the next one.
export function cleanChapters(input, duration) {
  if (!Array.isArray(input) || input.length === 0) return { error: 'chapters must be a non-empty list' };
  if (input.length > MAX_CHAPTERS) return { error: `At most ${MAX_CHAPTERS} chapters` };
  const rows = [];
  for (const [i, c] of input.entries()) {
    const start = Number(c?.start);
    if (!Number.isFinite(start) || start < 0) return { error: `Chapter ${i + 1} needs a start time` };
    if (duration > 0 && start >= duration) return { error: `Chapter ${i + 1} starts after the end of the book` };
    const title = String(c?.title ?? '').trim().slice(0, 300) || `Chapter ${i + 1}`;
    rows.push({ title, start: Math.round(start * 1000) / 1000 });
  }
  rows.sort((x, y) => x.start - y.start);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].start === rows[i - 1].start) return { error: 'Two chapters start at the same time' };
  }
  const end = duration > 0 ? duration : rows[rows.length - 1].start + 1;
  const chapters = rows.map((c, index) => ({ index, title: c.title, start: c.start, end: index + 1 < rows.length ? rows[index + 1].start : end }));
  return { chapters };
}

async function editableAudio(req, res) {
  const db = await getDb();
  const item = await db.get('SELECT id, title, author, media_type, duration, language, chapters_override FROM items WHERE id = ?', [req.params.id]);
  if (!item || await isItemHiddenForUser(db, item.id, req.user)) {
    sendError(req, res, 'P002', { message: 'Item not found' });
    return {};
  }
  if (!AUDIO_TYPES.has(item.media_type)) {
    sendError(req, res, 'P001', { message: 'Only audiobooks have chapters to edit' });
    return {};
  }
  return { db, item };
}

// Replace the file's chapters with these (typed by an editor).
router.put('/:id/chapters', authenticateToken, validId, requireEditor, handle(async (req, res) => {
  const { db, item } = await editableAudio(req, res);
  if (!item) return;
  const { chapters, error } = cleanChapters(req.body?.chapters, item.duration);
  if (error) return sendError(req, res, 'P001', { message: error });
  await db.run('UPDATE items SET chapters_override = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [JSON.stringify({ source: 'manual', chapters }), item.id]);
  res.json({ chapters, source: 'manual' });
}));

// Back to the chapters in the file.
router.delete('/:id/chapters', authenticateToken, validId, requireEditor, handle(async (req, res) => {
  const { db, item } = await editableAudio(req, res);
  if (!item) return;
  await db.run('UPDATE items SET chapters_override = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [item.id]);
  res.json({ reset: true });
}));

// Audible's chapter list. With an ASIN, those chapters; without, the book is looked up on
// Audible by title and author and the matches are returned to pick from. preview: true
// returns the chapters without saving them.
router.post('/:id/chapters/audible', authenticateToken, validId, requireEditor, handle(async (req, res) => {
  const { db, item } = await editableAudio(req, res);
  if (!item) return;
  const asin = String(req.body?.asin || '').trim();
  if (!asin) {
    let matches = [];
    try {
      matches = await searchAudible({ title: item.title, author: item.author || undefined }, { language: item.language });
    } catch (err) {
      return sendError(req, res, 'P403', { err, message: 'Audible did not answer' });
    }
    return res.json({ matches: matches.slice(0, 8).map((m) => ({ asin: m.externalId, title: m.title, author: m.author, narrator: m.artists, region: m.region, coverUrl: m.coverUrl, releaseDate: m.releaseDate })) });
  }
  let found;
  try {
    found = await fetchAudibleChapters(asin, { region: req.body?.region });
  } catch (err) {
    return sendError(req, res, 'P403', { err, message: 'Audnexus did not answer' });
  }
  if (!found) return sendError(req, res, 'P405');

  // Audible's intro ("This is Audible") may differ from the file; an editor can shift it.
  const offset = Number(req.body?.offset) || 0;
  const shifted = found.chapters.map((c) => ({ title: c.title, start: Math.max(c.start + offset, 0) }));
  const usable = item.duration > 0 ? shifted.filter((c) => c.start < item.duration) : shifted;
  const { chapters, error } = cleanChapters(usable, item.duration);
  if (error) return sendError(req, res, 'P405', { message: error });
  const durationDiff = found.runtime && item.duration ? Math.round(item.duration - found.runtime) : null;
  if (req.body?.preview !== true) {
    await db.run('UPDATE items SET chapters_override = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
      JSON.stringify({ source: 'audible', asin: found.asin, chapters }), item.id
    ]);
  }
  res.json({ chapters, source: 'audible', asin: found.asin, runtime: found.runtime, durationDiff, saved: req.body?.preview !== true });
}));

export default router;
