// Up Next: each person's queue of audiobooks and podcast episodes, shared by the web app and
// the iOS app. When a book ends, the player takes the next one (POST /pop).
import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { shapeItems } from '../services/itemView.js';
import { accessSql } from '../services/visibility.js';

export const QUEUE_TYPES = ['audiobook', 'podcast'];
const MAX_QUEUE = 500;

const router = express.Router();
router.use(authenticateToken);

async function queuedItems(db, user) {
  const rows = await db.all(`
    SELECT i.*, q.position as queue_position, p.current_time, p.progress_percent, p.is_finished, p.playback_rate
    FROM listen_queue q
    JOIN items i ON i.id = q.item_id
    LEFT JOIN user_progress p ON p.item_id = i.id AND p.user_id = q.user_id
    WHERE q.user_id = ?
    AND NOT EXISTS (
      SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
    )${accessSql(user, 'i')}
    ORDER BY q.position ASC, q.added_at ASC
  `, [user.id, user.id]);
  await shapeItems(db, rows, user);
  return rows;
}

router.get('/', handle(async (req, res) => {
  const db = await getDb();
  res.json({ items: await queuedItems(db, req.user) });
}));

// Add to the end, or with { next: true } to the front. Already queued: moved.
router.post('/', handle(async (req, res) => {
  const itemId = String(req.body?.itemId || '');
  if (!ITEM_ID_RE.test(itemId)) return sendError(req, res, 'P001', { message: 'itemId is required' });
  const db = await getDb();
  const item = await db.get(`
    SELECT i.id, i.media_type FROM items i WHERE i.id = ?
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(req.user, 'i')}
  `, [itemId, req.user.id]);
  if (!item) return sendError(req, res, 'P002', { message: 'Item not found' });
  if (!QUEUE_TYPES.includes(item.media_type)) return sendError(req, res, 'P001', { message: 'Only audiobooks and podcast episodes can be queued' });
  const count = await db.get('SELECT COUNT(*) AS n FROM listen_queue WHERE user_id = ? AND item_id <> ?', [req.user.id, itemId]);
  if (count.n >= MAX_QUEUE) return sendError(req, res, 'P001', { message: `Up Next holds at most ${MAX_QUEUE} titles` });

  const edge = await db.get(
    `SELECT ${req.body?.next ? 'COALESCE(MIN(position), 0) - 1' : 'COALESCE(MAX(position), -1) + 1'} AS pos FROM listen_queue WHERE user_id = ? AND item_id <> ?`,
    [req.user.id, itemId]
  );
  await db.run(`
    INSERT INTO listen_queue (user_id, item_id, position) VALUES (?, ?, ?)
    ON CONFLICT(user_id, item_id) DO UPDATE SET position = excluded.position
  `, [req.user.id, itemId, edge.pos]);
  res.status(201).json({ items: await queuedItems(db, req.user) });
}));

// The whole queue in its new order (ids not in it are dropped from the queue).
router.put('/', handle(async (req, res) => {
  const ids = req.body?.itemIds;
  if (!Array.isArray(ids) || ids.length > MAX_QUEUE || ids.some((id) => typeof id !== 'string' || !ITEM_ID_RE.test(id))) {
    return sendError(req, res, 'P001', { message: 'itemIds must be a list of item ids' });
  }
  const db = await getDb();
  const current = new Set((await db.all('SELECT item_id FROM listen_queue WHERE user_id = ?', [req.user.id])).map((r) => r.item_id));
  await db.run('BEGIN TRANSACTION');
  try {
    await db.run(`DELETE FROM listen_queue WHERE user_id = ? AND item_id NOT IN (${ids.map(() => '?').join(',') || "''"})`, [req.user.id, ...ids]);
    let position = 0;
    for (const id of new Set(ids)) {
      if (!current.has(id)) continue; // reorder only: adding goes through POST
      await db.run('UPDATE listen_queue SET position = ? WHERE user_id = ? AND item_id = ?', [position++, req.user.id, id]);
    }
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }
  res.json({ items: await queuedItems(db, req.user) });
}));

// Takes the first title off the queue and returns it (null when empty). `after`: the title
// that just ended, also removed in case it was queued.
router.post('/pop', handle(async (req, res) => {
  const db = await getDb();
  const after = String(req.body?.after || '');
  if (ITEM_ID_RE.test(after)) await db.run('DELETE FROM listen_queue WHERE user_id = ? AND item_id = ?', [req.user.id, after]);
  const items = await queuedItems(db, req.user);
  const next = items[0] || null;
  if (next) await db.run('DELETE FROM listen_queue WHERE user_id = ? AND item_id = ?', [req.user.id, next.id]);
  res.json({ item: next, remaining: Math.max(items.length - 1, 0) });
}));

router.delete('/:itemId', handle(async (req, res) => {
  const db = await getDb();
  await db.run('DELETE FROM listen_queue WHERE user_id = ? AND item_id = ?', [req.user.id, req.params.itemId]);
  res.json({ items: await queuedItems(db, req.user) });
}));

router.delete('/', handle(async (req, res) => {
  const db = await getDb();
  await db.run('DELETE FROM listen_queue WHERE user_id = ?', [req.user.id]);
  res.json({ items: [] });
}));

export default router;
