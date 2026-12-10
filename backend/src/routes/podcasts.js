// Podcasts a podcasts library follows (services/podcasts.js). Reading is for anyone who can see
// the library; following, refreshing and downloading change files on disk, so editors only.
import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken, requireEditor, canEditLibrary } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { parseHttpUrl } from '../services/safeFetch.js';
import { followPodcast, refreshPodcast, downloadEpisode, downloadPending } from '../services/podcasts.js';
import { accessSql } from '../services/visibility.js';

const router = express.Router();
router.use(authenticateToken);

async function feedRow(db, id) {
  return db.get(`
    SELECT f.*,
      (SELECT COUNT(*) FROM podcast_episodes e WHERE e.feed_id = f.id) AS episode_count,
      (SELECT COUNT(*) FROM podcast_episodes e WHERE e.feed_id = f.id AND e.status = 'downloaded') AS downloaded_count,
      (SELECT MAX(published_at) FROM podcast_episodes e WHERE e.feed_id = f.id) AS latest_episode_at
    FROM podcast_feeds f WHERE f.id = ?
  `, [id]);
}

// Editors see every show; others only shows with an episode they can see (so Kids Mode,
// hidden libraries and age limits apply here too).
async function canSeeFeed(db, user, feedId) {
  if (canEditLibrary(user)) return true;
  const row = await db.get(`
    SELECT 1 FROM podcast_episodes e JOIN items i ON i.path = e.file_path
    WHERE e.feed_id = ? AND NOT EXISTS (
      SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
    )${accessSql(user, 'i')} LIMIT 1
  `, [feedId, user.id]);
  return !!row;
}

const shape = (f) => f && ({
  id: f.id,
  libraryId: f.library_id,
  url: f.url,
  title: f.title,
  author: f.author,
  description: f.description,
  imageUrl: f.image_url,
  autoDownload: !!f.auto_download,
  lastCheckedAt: f.last_checked_at,
  lastError: f.last_error,
  episodeCount: f.episode_count ?? undefined,
  downloadedCount: f.downloaded_count ?? undefined,
  latestEpisodeAt: f.latest_episode_at ?? undefined
});

router.get('/', handle(async (req, res) => {
  const db = await getDb();
  const params = [];
  let where = '';
  if (req.query.libraryId) {
    where = 'WHERE library_id = ?';
    params.push(String(req.query.libraryId));
  }
  const ids = await db.all(`SELECT id FROM podcast_feeds ${where} ORDER BY title COLLATE NOCASE ASC`, params);
  const feeds = [];
  for (const { id } of ids) {
    if (await canSeeFeed(db, req.user, id)) feeds.push(shape(await feedRow(db, id)));
  }
  res.json({ feeds });
}));

router.post('/', requireEditor, handle(async (req, res) => {
  const { libraryId, url } = req.body || {};
  if (!libraryId || !url) return sendError(req, res, 'P001', { message: 'libraryId and url are required' });
  let clean;
  try {
    clean = parseHttpUrl(String(url).trim()).toString();
  } catch (e) {
    return sendError(req, res, 'P204', { message: 'Enter the feed address, starting with https://' });
  }
  const initial = req.body.initialEpisodes === undefined ? 3 : Number(req.body.initialEpisodes);
  if (!Number.isInteger(initial) || initial < 0 || initial > 50) return sendError(req, res, 'P001', { message: 'initialEpisodes must be from 0 to 50' });
  const feed = await followPodcast(String(libraryId), clean, { initialEpisodes: initial, autoDownload: req.body.autoDownload !== false });
  const db = await getDb();
  res.status(201).json({ feed: shape(await feedRow(db, feed.id)) });
}));

// The show and its episodes, newest first, each with its library title once downloaded.
router.get('/:id', handle(async (req, res) => {
  const db = await getDb();
  const feed = await feedRow(db, req.params.id);
  if (!feed || !await canSeeFeed(db, req.user, feed.id)) return sendError(req, res, 'P002', { message: 'Podcast not found' });
  const episodes = await db.all(`
    SELECT e.id, e.title, e.description, e.published_at, e.duration, e.status, e.error, e.audio_url,
      (SELECT i.id FROM items i WHERE i.path = e.file_path AND NOT EXISTS (
        SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}) AS item_id
    FROM podcast_episodes e WHERE e.feed_id = ?
    ORDER BY e.published_at DESC, e.created_at DESC
    LIMIT 500
  `, [req.user.id, feed.id]);
  res.json({
    feed: shape(feed),
    episodes: episodes.map((e) => ({
      id: e.id, title: e.title, description: e.description, publishedAt: e.published_at,
      duration: e.duration, status: e.status, error: e.error, itemId: e.item_id || null
    }))
  });
}));

router.put('/:id', requireEditor, handle(async (req, res) => {
  const db = await getDb();
  const feed = await feedRow(db, req.params.id);
  if (!feed) return sendError(req, res, 'P002', { message: 'Podcast not found' });
  if (req.body?.autoDownload !== undefined) {
    await db.run('UPDATE podcast_feeds SET auto_download = ? WHERE id = ?', [req.body.autoDownload ? 1 : 0, feed.id]);
  }
  res.json({ feed: shape(await feedRow(db, feed.id)) });
}));

router.post('/:id/refresh', requireEditor, handle(async (req, res) => {
  const result = await refreshPodcast(req.params.id);
  const db = await getDb();
  res.json({ ...result, feed: shape(await feedRow(db, req.params.id)) });
}));

// Download every episode still waiting (new or failed).
router.post('/:id/download', requireEditor, handle(async (req, res) => {
  const db = await getDb();
  const feed = await feedRow(db, req.params.id);
  if (!feed) return sendError(req, res, 'P002', { message: 'Podcast not found' });
  if (req.body?.includeSkipped) await db.run("UPDATE podcast_episodes SET status = 'new' WHERE feed_id = ? AND status = 'skipped'", [feed.id]);
  downloadPending(feed.id).catch(() => {});
  res.status(202).json({ started: true });
}));

router.post('/:id/episodes/:episodeId/download', requireEditor, handle(async (req, res) => {
  const db = await getDb();
  const ep = await db.get('SELECT id FROM podcast_episodes WHERE id = ? AND feed_id = ?', [req.params.episodeId, req.params.id]);
  if (!ep) return sendError(req, res, 'P002', { message: 'Episode not found' });
  const filePath = await downloadEpisode(ep.id);
  const item = await db.get('SELECT id FROM items WHERE path = ?', [filePath]);
  res.json({ downloaded: true, itemId: item?.id || null });
}));

// Stops following. Downloaded episodes stay in the library.
router.delete('/:id', requireEditor, handle(async (req, res) => {
  const db = await getDb();
  const result = await db.run('DELETE FROM podcast_feeds WHERE id = ?', [req.params.id]);
  if (!result.changes) return sendError(req, res, 'P002', { message: 'Podcast not found' });
  res.json({ unfollowed: true });
}));

export default router;
