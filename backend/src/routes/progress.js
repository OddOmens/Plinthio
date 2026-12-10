import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { shapeItems, shapeItem } from '../services/itemView.js';
import { accessSql, canKnowItem } from '../services/visibility.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { snapshotProgress, recordProgressChanges } from '../services/playHistory.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/continue', handle(async (req, res) => {
  const userId = req.user.id;
  const db = await getDb();
  const items = await db.all(`
      SELECT
        i.*,
        p.current_time,
        p.duration as progress_duration,
        p.current_page,
        p.total_pages as progress_total_pages,
        p.progress_percent,
        p.is_finished,
        p.updated_at as last_accessed
      FROM user_progress p
      JOIN items i ON p.item_id = i.id
      WHERE p.user_id = ? AND p.is_finished = 0 AND p.progress_percent > 0
      AND i.extra_type IS NULL
      AND COALESCE(p.is_skipped, 0) = 0
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
      ORDER BY p.updated_at DESC
      LIMIT 10
    `, [userId, userId]);

  await shapeItems(db, items, req.user);
  res.json({ items });
}));

// Marks volumes skipped ("watched the anime instead"). Only the flag changes, so un-skipping
// restores progress. Declared before /:itemId so "skip" isn't taken for an id.
router.post('/skip', handle(async (req, res) => {
  const { itemIds, skipped = true } = req.body || {};
  if (!Array.isArray(itemIds) || itemIds.length === 0 || itemIds.length > 2000) {
    return res.status(400).json({ error: 'itemIds must be a non-empty array' });
  }
  const ids = [...new Set(itemIds.filter((id) => typeof id === 'string' && ITEM_ID_RE.test(id)))];
  if (ids.length === 0) return res.status(400).json({ error: 'No valid item ids' });

  const db = await getDb();
  const visible = await db.all(`
      SELECT i.id, i.total_pages FROM items i
      WHERE i.id IN (${ids.map(() => '?').join(',')})
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
    `, [...ids, req.user.id]);

  const flag = skipped ? 1 : 0;
  await db.run('BEGIN TRANSACTION');
  try {
    for (const item of visible) {
      await db.run(`
          INSERT INTO user_progress (user_id, item_id, total_pages, is_skipped, updated_at)
          VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(user_id, item_id) DO UPDATE SET
            is_skipped = excluded.is_skipped,
            updated_at = CURRENT_TIMESTAMP
        `, [req.user.id, item.id, item.total_pages || 0, flag]);
    }
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }

  res.json({ message: skipped ? 'Marked as skipped' : 'No longer skipped', count: visible.length });
}));

// "Mark read up to here". Finishing clears skipped. Declared before /:itemId, like /skip.
router.post('/finish', handle(async (req, res) => {
  const { itemIds, finished = true } = req.body || {};
  if (!Array.isArray(itemIds) || itemIds.length === 0 || itemIds.length > 2000) {
    return res.status(400).json({ error: 'itemIds must be a non-empty array' });
  }
  const ids = [...new Set(itemIds.filter((id) => typeof id === 'string' && ITEM_ID_RE.test(id)))];
  if (ids.length === 0) return res.status(400).json({ error: 'No valid item ids' });

  const db = await getDb();
  const visible = await db.all(`
      SELECT i.id, i.total_pages, i.duration FROM items i
      WHERE i.id IN (${ids.map(() => '?').join(',')})
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
    `, [...ids, req.user.id]);

  const done = finished ? 1 : 0;
  const snap = await snapshotProgress(db, req.user.id, visible.map((i) => i.id));
  await db.run('BEGIN TRANSACTION');
  try {
    for (const item of visible) {
      const pages = item.total_pages || 0;
      await db.run(`
          INSERT INTO user_progress
            (user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, is_skipped, updated_at)
          VALUES (?, ?, 0, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)
          ON CONFLICT(user_id, item_id) DO UPDATE SET
            current_time = 0,
            current_page = excluded.current_page,
            progress_percent = excluded.progress_percent,
            is_finished = excluded.is_finished,
            is_skipped = 0,
            updated_at = CURRENT_TIMESTAMP
        `, [req.user.id, item.id, item.duration || 0, done ? pages : 0, pages, done ? 100 : 0, done]);
    }
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }

  await recordProgressChanges(db, snap, { source: 'manual' });
  res.json({ message: finished ? 'Marked as finished' : 'Marked as not started', count: visible.length });
}));

router.get('/:itemId', handle(async (req, res) => {
  const userId = req.user.id;
  const db = await getDb();
  const progress = await db.get(
    'SELECT * FROM user_progress WHERE user_id = ? AND item_id = ?',
    [userId, req.params.itemId]
  );
  res.json({ progress: progress || null });
}));

// A position is a non-negative number; anything else (text, a negative, NaN) is 0.
function position(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
const MAX_CFI = 2000;

// A save made offline and sent later (frontend utils/offlineQueue.js) says when the play
// happened: playedFrom / playedTo, ms since the epoch. Only the last 30 days, never ahead.
const MAX_OFFLINE_MS = 30 * 86400000;
function offlineWindow(body) {
  const from = Number(body.playedFrom);
  const to = Number(body.playedTo);
  const now = Date.now();
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) return null;
  if (to > now + 60000 || from < now - MAX_OFFLINE_MS) return null;
  return { from, to: Math.min(to, now) };
}

// Only for a title the account may see, so made-up ids can't fill the database.
router.post('/:itemId', handle(async (req, res) => {
  const userId = req.user.id;
  const itemId = req.params.itemId;
  const currentTime = position(req.body.currentTime);
  const duration = position(req.body.duration);
  const currentPage = position(req.body.currentPage);
  const totalPages = position(req.body.totalPages);
  const cfi = typeof req.body.cfi === 'string' && req.body.cfi.length <= MAX_CFI ? req.body.cfi : null;
  // Optional; only the audio player sends it. Clamped to what the player offers.
  const rate = Number(req.body.playbackRate);
  const playbackRate = Number.isFinite(rate) && rate >= 0.5 && rate <= 4 ? rate : null;

  const db = await getDb();
  if (!(await canKnowItem(db, itemId, req.user))) {
    return res.status(404).json({ error: 'Item not found' });
  }

  let percent = 0;
  let isFinished = 0;

  if (req.body.isFinished !== undefined) {
    isFinished = req.body.isFinished ? 1 : 0;
    if (req.body.progressPercent !== undefined) {
      percent = Math.min(100, Math.max(0, Number(req.body.progressPercent) || 0));
    } else if (isFinished) {
      percent = 100;
    } else if (duration && duration > 0) {
      // The audio player always sends isFinished: 0 with its position.
      percent = Math.min(100, Math.round((currentTime / duration) * 100));
    } else if (totalPages && totalPages > 0) {
      percent = Math.min(100, Math.round((currentPage / totalPages) * 100));
    }
  } else if (duration && duration > 0) {
    percent = Math.min(100, Math.round((currentTime / duration) * 100));
    if (percent >= 98) isFinished = 1;
  } else if (totalPages && totalPages > 0) {
    percent = Math.min(100, Math.round((currentPage / totalPages) * 100));
    if (currentPage >= totalPages) isFinished = 1;
  }

  const snap = await snapshotProgress(db, userId, itemId);
  await db.run(`
      INSERT INTO user_progress
        (user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, cfi, playback_rate, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, item_id) DO UPDATE SET
        current_time = excluded.current_time,
        duration = excluded.duration,
        current_page = excluded.current_page,
        total_pages = excluded.total_pages,
        progress_percent = excluded.progress_percent,
        is_finished = excluded.is_finished,
        cfi = COALESCE(excluded.cfi, user_progress.cfi),
        playback_rate = COALESCE(excluded.playback_rate, user_progress.playback_rate),
        -- Actually reading (or marking read/unread) a volume means it isn't skipped.
        is_skipped = 0,
        updated_at = CURRENT_TIMESTAMP
    `, [
    userId,
    itemId,
    currentTime || 0,
    duration || 0,
    currentPage || 0,
    totalPages || 0,
    percent,
    isFinished,
    cfi || null,
    playbackRate
  ]);

  // The mark buttons send mark: true, so jumping to the end isn't counted as play. A bare
  // isFinished with no position (the TV app's mark button) is a mark too.
  const bareMark = req.body.isFinished !== undefined && req.body.currentTime === undefined && req.body.currentPage === undefined;
  await recordProgressChanges(db, snap, { source: req.body.mark || bareMark ? 'manual' : 'player', played: offlineWindow(req.body) });
  res.json({ message: 'Progress saved', progressPercent: percent, isFinished });
}));

export default router;
