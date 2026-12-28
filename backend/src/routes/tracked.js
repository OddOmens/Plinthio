// Tracked titles (services/tracked.js): add a film, show or book that was watched or read but
// isn't on the server, as history. Admins and editors, since it adds a title for everyone.
import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken, requireEditor } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { categoryFits } from '../config/mediaTypes.js';
import { shapeItem } from '../services/itemView.js';
import { trackTitle, TrackError, TRACKED_LIBRARY_TYPES } from '../services/tracked.js';

const router = express.Router();
router.use(authenticateToken);

// Which kinds can be tracked, and whether the server has a media folder for each.
router.get('/kinds', requireEditor, handle(async (req, res) => {
  const db = await getDb();
  const libs = await db.all('SELECT DISTINCT type FROM libraries');
  const have = new Set(libs.map((l) => l.type));
  res.json({ kinds: Object.entries(TRACKED_LIBRARY_TYPES).map(([mediaType, type]) => ({ mediaType, ready: have.has(type) })) });
}));

/**
 * Body: { mediaType, source, externalId, title, author?, releaseDate?, overview?, coverUrl?,
 *   libraryId?, finished? (default true), listId?, replaceEntryId? }.
 * listId puts it in one of the account's libraries; replaceEntryId swaps that library's entry
 * for the same title (one not on the server) for it, in the same place.
 */
router.post('/', requireEditor, handle(async (req, res) => {
  const body = req.body || {};
  if (typeof body.mediaType !== 'string' || typeof body.source !== 'string' || body.externalId === undefined || typeof body.title !== 'string') {
    return res.status(400).json({ error: 'mediaType, source, externalId and title are required' });
  }
  const db = await getDb();

  let list = null;
  if (body.listId) {
    list = await db.get(
      "SELECT id, category FROM collections WHERE id = ? AND user_id = ? AND COALESCE(type, 'collection') <> 'smart'",
      [String(body.listId), req.user.id]
    );
    if (!list) return sendError(req, res, 'P500');
    if (!categoryFits(list.category, body.mediaType)) {
      return sendError(req, res, 'P501', { message: `This library only holds ${list.category}` });
    }
  }

  let result;
  try {
    result = await trackTitle(db, req.user.id, {
      mediaType: body.mediaType,
      source: body.source.slice(0, 40),
      externalId: String(body.externalId).slice(0, 200),
      title: body.title,
      author: body.author,
      releaseDate: body.releaseDate,
      overview: body.overview,
      coverUrl: typeof body.coverUrl === 'string' ? body.coverUrl : null,
      libraryId: typeof body.libraryId === 'string' ? body.libraryId : null,
      finished: body.finished !== false
    });
  } catch (err) {
    if (err instanceof TrackError) return res.status(err.status).json({ error: err.message });
    if (err.code === 'MISSING_API_KEY') return res.status(409).json({ error: 'Set up a TMDB key in Admin → Metadata to track shows' });
    throw err;
  }

  if (list) {
    let position = null;
    if (body.replaceEntryId) {
      const entry = await db.get('SELECT position FROM list_external_entries WHERE id = ? AND collection_id = ?', [String(body.replaceEntryId), list.id]);
      if (entry) {
        position = entry.position;
        await db.run('DELETE FROM list_external_entries WHERE id = ? AND collection_id = ?', [String(body.replaceEntryId), list.id]);
      }
    }
    if (position === null) {
      const row = await db.get(`
        SELECT COALESCE(MAX(position), -1) + 1 AS position FROM (
          SELECT position FROM collection_items WHERE collection_id = ?
          UNION ALL SELECT position FROM list_external_entries WHERE collection_id = ?
        )`, [list.id, list.id]);
      position = row.position;
    }
    await db.run('INSERT OR IGNORE INTO collection_items (collection_id, item_id, position) VALUES (?, ?, ?)', [list.id, result.firstId, position]);
  }

  const item = await db.get('SELECT * FROM items WHERE id = ?', [result.firstId]);
  res.status(result.created ? 201 : 200).json({
    created: result.created,
    count: result.itemIds.length,
    item: await shapeItem(db, item, req.user)
  });
}));

export default router;
