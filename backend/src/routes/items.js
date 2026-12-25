import express from 'express';
import path from 'path';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { shapeItems, shapeItem } from '../services/itemView.js';
import { accessSql, knownSql, isItemHiddenForUser } from '../services/visibility.js';
import { probeChapters } from '../services/chapters.js';
import { ensureCredits } from '../services/credits.js';
import { getFilmCollection } from '../services/collections.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { snapshotProgress, recordProgressChanges } from '../services/playHistory.js';
import { joinedFileFor } from '../services/joinedAudio.js';
import { companionIdFor, visibleItem } from '../services/companions.js';
import { parseLocks, newestMetadataStamp } from '../services/metadataLocks.js';

const router = express.Router();

router.use(authenticateToken);

// Card fields only: the shelf is the biggest response; full rows come from GET /items/:id.
const LIST_COLUMNS = `
  i.id, i.library_id, i.title, i.author, i.series, i.volume, i.path, i.cover_path,
  i.media_type, i.duration, i.total_pages, i.file_size, i.format, i.release_date, i.created_at, i.updated_at, i.album_id
`;

// searchIn scopes. Without one, search also covers long-form metadata (description, cast,
// genre, publisher); older clients that send no searchIn rely on this.
const SEARCH_FIELDS = {
  all: ['i.title', 'i.author', 'i.series', 'i.description', 'i.genres', 'i.themes', 'i.artists', 'i.publisher', 'i.isbn'],
  title: ['i.title'],
  author: ['i.author', 'i.artists'],
  series: ['i.series']
};

// Each sort's own direction is its default; `order` flips only the main column. Titles with
// no date or progress stay last either way, and i.id keeps paging stable on ties.
const NOCASE_TITLE = 'i.title COLLATE NOCASE';
const SORTS = {
  title: { column: NOCASE_TITLE, dir: 'ASC' },
  added: { column: 'i.created_at', dir: 'DESC' },
  release: { column: 'i.release_date', dir: 'DESC', nullsLast: "CASE WHEN i.release_date IS NULL OR i.release_date = '' THEN 1 ELSE 0 END" },
  recent: { column: 'p.updated_at', dir: 'DESC', nullsLast: 'CASE WHEN p.updated_at IS NULL THEN 1 ELSE 0 END', then: `${NOCASE_TITLE} ASC` }
};

function orderBy(sort, order) {
  const spec = Object.hasOwn(SORTS, sort) ? SORTS[sort] : SORTS.title;
  const wanted = String(order || '').toUpperCase();
  const dir = wanted === 'ASC' || wanted === 'DESC' ? wanted : spec.dir;
  return [spec.nullsLast, `${spec.column} ${dir}`, spec.then, 'i.id ASC'].filter(Boolean).join(', ');
}

router.get('/', handle(async (req, res) => {
  const { libraryId, mediaType, author, series, search, searchIn, progress, genre, sort, order, addedWithinDays, limit = 5000, offset = 0 } = req.query;
  const userId = req.user.id;

  const db = await getDb();
  let query = `
      SELECT
        ${LIST_COLUMNS},
        p.current_time,
        p.current_page,
        p.progress_percent,
        p.is_finished,
        p.cfi as current_page_cfi,
        p.updated_at as progress_updated_at,
        COALESCE(p.is_skipped, 0) as is_skipped,
        r.rating as user_rating
      FROM items i
      LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
      LEFT JOIN user_ratings r ON i.id = r.item_id AND r.user_id = ?
      WHERE NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
    `;
  // Order: progress join, ratings join, then the visibility check.
  const params = [userId, userId, userId];
  // Extras (trailers, featurettes…) live on their film's page, not the shelf.
  query += ' AND i.extra_type IS NULL';
  // Songs have their own pages (/api/music); shelves and filters list them only when asked.
  if (mediaType !== 'music') query += " AND i.media_type != 'music'";

  if (libraryId) {
    query += ' AND i.library_id = ?';
    params.push(libraryId);
  }

  if (mediaType && mediaType !== 'all') {
    query += ' AND i.media_type = ?';
    params.push(mediaType);
  }

  if (author) {
    query += ' AND i.author = ?';
    params.push(author);
  }

  if (series) {
    query += ' AND i.series = ?';
    params.push(series);
  }

  if (search) {
    const fields = Object.hasOwn(SEARCH_FIELDS, searchIn) ? SEARCH_FIELDS[searchIn] : SEARCH_FIELDS.all;
    query += ` AND (${fields.map((f) => `${f} LIKE ?`).join(' OR ')})`;
    const s = `%${String(search).trim()}%`;
    params.push(...fields.map(() => s));
  }

  if (progress === 'unread') {
    query += ' AND (p.item_id IS NULL OR (COALESCE(p.progress_percent, 0) = 0 AND COALESCE(p.is_finished, 0) = 0 AND COALESCE(p.is_skipped, 0) = 0))';
  } else if (progress === 'in_progress') {
    query += ' AND p.is_finished = 0 AND p.progress_percent > 0 AND COALESCE(p.is_skipped, 0) = 0';
  } else if (progress === 'skipped') {
    query += ' AND COALESCE(p.is_finished, 0) = 0 AND p.is_skipped = 1';
  } else if (progress === 'finished') {
    query += ' AND p.is_finished = 1';
  }

  if (genre) {
    // genres is a comma-separated list; pad both sides so "Drama" doesn't match "Melodrama".
    query += " AND (', ' || LOWER(COALESCE(i.genres, '')) || ',') LIKE ?";
    params.push(`%, ${String(genre).trim().toLowerCase()},%`);
  }

  const days = parseInt(addedWithinDays, 10);
  if (Number.isInteger(days) && days > 0 && days <= 3650) {
    query += ` AND i.created_at >= datetime('now', '-${days} days')`;
  }

  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 5000, 1), 5000);
  const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);
  query += ` ORDER BY ${orderBy(sort, order)} LIMIT ? OFFSET ?`;
  params.push(safeLimit, safeOffset);

  const items = await db.all(query, params);
  await shapeItems(db, items, req.user);
  res.json({ items });
}));

// A series name isn't unique (a manga and an anime, or two libraries), so ?library= and/or
// ?type= pin it down; without them it matches by name only.
function seriesScope(query, alias = '') {
  const col = (name) => (alias ? `${alias}.${name}` : name);
  let sql = '';
  const params = [];
  if (query.library) {
    sql += ` AND ${col('library_id')} = ?`;
    params.push(String(query.library));
  }
  if (query.type) {
    sql += ` AND ${col('media_type')} = ?`;
    params.push(String(query.type));
  }
  return { sql, params };
}

// Distinct genres across what this user can see, with counts, for the shelf's genre filter.
router.get('/genres', handle(async (req, res) => {
  const { mediaType } = req.query;
  const db = await getDb();
  let query = `
      SELECT i.genres FROM items i
      WHERE i.genres IS NOT NULL AND i.genres != ''
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
    `;
  const params = [req.user.id];
  query += ' AND i.extra_type IS NULL';
  // Songs have their own pages (/api/music); shelves and filters list them only when asked.
  if (mediaType !== 'music') query += " AND i.media_type != 'music'";
  if (mediaType && mediaType !== 'all') {
    query += ' AND i.media_type = ?';
    params.push(mediaType);
  }
  const rows = await db.all(query, params);
  const counts = new Map();
  for (const row of rows) {
    for (const raw of row.genres.split(',')) {
      const name = raw.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const entry = counts.get(key) || { name, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
  }
  const genres = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  res.json({ genres });
}));

router.get('/authors', handle(async (req, res) => {
  const { mediaType } = req.query;
  const userId = req.user.id;

  const db = await getDb();
  let query = `
      SELECT
        i.author,
        COUNT(i.id) as item_count,
        MIN(i.id) as sample_item_id
      FROM items i
      WHERE i.author IS NOT NULL AND i.author != ''
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
    `;
  const params = [userId];
  query += ' AND i.extra_type IS NULL';
  // Songs have their own pages (/api/music); shelves and filters list them only when asked.
  if (mediaType !== 'music') query += " AND i.media_type != 'music'";

  if (mediaType && mediaType !== 'all') {
    query += ' AND i.media_type = ?';
    params.push(mediaType);
  }

  query += ' GROUP BY i.author ORDER BY i.author ASC';

  const authors = await db.all(query, params);
  res.json({ authors });
}));

router.get('/series', handle(async (req, res) => {
  const { mediaType } = req.query;
  const userId = req.user.id;

  const db = await getDb();
  let query = `
      SELECT
        i.series,
        i.author,
        i.library_id,
        i.media_type,
        COUNT(i.id) as item_count,
        MIN(i.id) as sample_item_id
      FROM items i
      WHERE i.series IS NOT NULL AND i.series != ''
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
    `;
  const params = [userId];
  query += ' AND i.extra_type IS NULL';
  // Songs have their own pages (/api/music); shelves and filters list them only when asked.
  if (mediaType !== 'music') query += " AND i.media_type != 'music'";

  if (mediaType && mediaType !== 'all') {
    query += ' AND i.media_type = ?';
    params.push(mediaType);
  }

  query += ' GROUP BY i.series, i.library_id, i.media_type ORDER BY i.series ASC';

  const seriesList = await db.all(query, params);
  res.json({ series: seriesList });
}));

// Series details: volumes, progress, metadata.
router.get('/series/:name', handle(async (req, res) => {
  const userId = req.user.id;
  let seriesName = req.params.name;
  try {
    seriesName = decodeURIComponent(seriesName);
  } catch (e) {
    // keep as is if malformed URI
  }

  const scope = seriesScope(req.query, 'i');
  const db = await getDb();
  const allRows = await db.all(`
      SELECT
        i.*,
        p.current_time,
        p.current_page,
        p.progress_percent,
        p.is_finished,
        p.cfi as current_page_cfi,
        p.updated_at as progress_updated_at,
        COALESCE(p.is_skipped, 0) as is_skipped,
        r.rating as user_rating,
        l.name as library_name
      FROM items i
      LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
      LEFT JOIN user_ratings r ON i.id = r.item_id AND r.user_id = ?
      LEFT JOIN libraries l ON i.library_id = l.id
      WHERE i.series = ?${scope.sql}
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i', { includeOffloaded: true })}
      ORDER BY
        CASE WHEN i.volume IS NULL THEN 1 ELSE 0 END,
        i.volume ASC,
        i.title ASC
    `, [userId, userId, seriesName, ...scope.params, userId]);

  // Extras don't count toward progress or "next up".
  const items = allRows.filter((i) => !i.extra_type);
  const extras = allRows.filter((i) => i.extra_type);
  if (items.length === 0) {
    return res.status(404).json({ error: 'Series not found' });
  }
  await shapeItems(db, allRows, req.user);

  const volumeCount = items.length;
  const author = items.find(i => i.author)?.author || 'Unknown Author';
  const artists = items.find(i => i.artists)?.artists || null;
  const description = items.find(i => i.description)?.description || null;
  const genres = items.find(i => i.genres)?.genres || null;
  const themes = items.find(i => i.themes)?.themes || null;
  const publisher = items.find(i => i.publisher)?.publisher || null;
  const status = items.find(i => i.status)?.status || null;
  const releaseDate = items.find(i => i.release_date)?.release_date || null;
  // Only when every entry agrees, so a series editor never copies one entry's value to all.
  const shared = (column) => (items.every((i) => i[column] === items[0][column]) ? items[0][column] ?? null : null);
  const lockedFields = parseLocks(items.flatMap((i) => i.locked_fields || []));
  // The newest change to any entry: what a series save sends back as expectedUpdatedAt.
  const metadataUpdatedAt = newestMetadataStamp(items);
  const totalPages = items.reduce((sum, i) => sum + (i.total_pages || 0), 0);
  // Read wins over skipped.
  const isSkipped = (i) => !i.is_finished && i.is_skipped;
  const readCount = items.filter(i => i.is_finished).length;
  const skippedCount = items.filter(isSkipped).length;
  const inProgressCount = items.filter(i => !i.is_finished && !isSkipped(i) && i.progress_percent > 0).length;
  const unreadCount = volumeCount - readCount - skippedCount - inProgressCount;

  // Skipped volumes count as covered.
  const totalProgressSum = items.reduce((sum, i) => sum + (i.is_finished || isSkipped(i) ? 100 : (i.progress_percent || 0)), 0);
  const overallProgress = volumeCount > 0 ? Math.round(totalProgressSum / volumeCount) : 0;

  // Next up, skipping skipped volumes: first in progress, else first unread, else the first.
  // Specials (season 0, volume 0.xxx) go last so "Start Watching" begins at S1E1.
  const isSpecial = (i) => ['show', 'anime'].includes(i.media_type) && i.volume != null && i.volume < 1;
  const watchOrder = [...items.filter((i) => !isSpecial(i)), ...items.filter(isSpecial)];
  // Offloaded volumes are history, so they're never "next up".
  const playable = watchOrder.filter((i) => !i.offloaded_at);
  const inProgressVol = playable.find(i => !i.is_finished && !isSkipped(i) && i.progress_percent > 0);
  const firstUnreadVol = playable.find(i => !i.is_finished && !isSkipped(i));
  const nextVolume = inProgressVol || firstUnreadVol || playable[0] || null;
  const offloadedCount = items.filter((i) => i.offloaded_at).length;

  res.json({
    series: {
      name: seriesName,
      author,
      artists,
      description,
      genres,
      themes,
      publisher,
      status,
      release_date: releaseDate,
      age_rating: shared('age_rating'),
      language: shared('language'),
      lockedFields,
      metadata_updated_at: metadataUpdatedAt,
      volumeCount,
      totalPages,
      readCount,
      skippedCount,
      inProgressCount,
      unreadCount,
      overallProgress,
      offloadedCount,
      libraryId: items[0].library_id || null,
      mediaType: items[0].media_type || null,
      libraryName: items[0].library_name || null,
      format: items[0].format || null,
      nextVolume,
      volumes: items,
      extras
    }
  });
}));

router.post('/series/:name/mark-read', handle(async (req, res) => {
  const userId = req.user.id;
  let seriesName = req.params.name;
  try {
    seriesName = decodeURIComponent(seriesName);
  } catch (e) {}

  const scope = seriesScope(req.query);
  const db = await getDb();
  const items = await db.all(`
      SELECT id, total_pages FROM items
      WHERE series = ?${scope.sql}
      AND id NOT IN (
        SELECT item_id FROM item_visibility
        WHERE user_id = ? OR user_id IS NULL
      )${accessSql(req.user, 'items', { includeOffloaded: true })}
    `, [seriesName, ...scope.params, userId]);

  const snap = await snapshotProgress(db, userId, items.map((i) => i.id));
  for (const item of items) {
    await db.run(`
        INSERT INTO user_progress
          (user_id, item_id, current_page, total_pages, progress_percent, is_finished, updated_at)
        VALUES (?, ?, ?, ?, 100, 1, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id, item_id) DO UPDATE SET
          current_page = excluded.total_pages,
          total_pages = excluded.total_pages,
          progress_percent = 100,
          is_finished = 1,
          is_skipped = 0,
          updated_at = CURRENT_TIMESTAMP
      `, [userId, item.id, item.total_pages || 1, item.total_pages || 1]);
  }

  await recordProgressChanges(db, snap, { source: 'manual' });
  res.json({ message: 'Marked all volumes as read', count: items.length });
}));

router.post('/series/:name/mark-unread', handle(async (req, res) => {
  const userId = req.user.id;
  let seriesName = req.params.name;
  try {
    seriesName = decodeURIComponent(seriesName);
  } catch (e) {}

  const scope = seriesScope(req.query);
  const db = await getDb();
  const items = await db.all(`
      SELECT id, total_pages FROM items
      WHERE series = ?${scope.sql}
      AND id NOT IN (
        SELECT item_id FROM item_visibility
        WHERE user_id = ? OR user_id IS NULL
      )${accessSql(req.user, 'items', { includeOffloaded: true })}
    `, [seriesName, ...scope.params, userId]);

  const snap = await snapshotProgress(db, userId, items.map((i) => i.id));
  for (const item of items) {
    await db.run(`
        INSERT INTO user_progress
          (user_id, item_id, current_page, total_pages, progress_percent, is_finished, updated_at)
        VALUES (?, ?, 0, ?, 0, 0, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id, item_id) DO UPDATE SET
          current_page = 0,
          progress_percent = 0,
          is_finished = 0,
          is_skipped = 0,
          updated_at = CURRENT_TIMESTAMP
      `, [userId, item.id, item.total_pages || 0]);
  }

  await recordProgressChanges(db, snap, { source: 'manual' });
  res.json({ message: 'Marked all volumes as unread', count: items.length });
}));

// Folder hierarchy view.
router.get('/folders', handle(async (req, res) => {
  const userId = req.user.id;
  const db = await getDb();
  const items = await db.all(`
      SELECT i.id, i.title, i.author, i.path, i.media_type, l.name as library_name, l.path as library_path
      FROM items i
      JOIN libraries l ON i.library_id = l.id
      -- Extras belong on their film's page, not in the folder list (like the other listings).
      WHERE i.extra_type IS NULL AND i.media_type != 'music'
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
      ORDER BY i.path ASC
    `, [userId]);

  const foldersMap = {};
  for (const item of items) {
    const dir = path.dirname(item.path);
    const relative = path.relative(item.library_path, dir) || 'Root';
    const key = `${item.library_name} / ${relative}`;

    if (!foldersMap[key]) {
      foldersMap[key] = {
        folderName: key,
        libraryName: item.library_name,
        relativePath: relative,
        itemCount: 0,
        sampleItemId: item.id
      };
    }
    foldersMap[key].itemCount++;
  }

  res.json({ folders: Object.values(foldersMap) });
}));

router.get('/hidden', handle(async (req, res) => {
  const userId = req.user.id;
  const db = await getDb();
  const hidden = await db.all(`
      SELECT i.*, v.user_id, v.hidden_by, v.created_at as hidden_at
      FROM item_visibility v
      JOIN items i ON v.item_id = i.id
      WHERE (v.user_id = ? OR (? = 'admin' AND v.user_id IS NULL))${knownSql(req.user, 'i')}
      ORDER BY v.created_at DESC
    `, [userId, req.user.role]);
  await shapeItems(db, hidden, req.user);

  res.json({ hiddenItems: hidden });
}));

// For the current user, or for everyone when an admin sends global=true.
router.post('/:id/hide', handle(async (req, res) => {
  const userId = req.user.id;
  const itemId = req.params.id;
  const isGlobal = req.body.global === true && req.user.role === 'admin';

  const db = await getDb();
  // Only titles this account may see, or the Hidden list would reveal restricted ones.
  const allowed = await db.get(`SELECT 1 FROM items i WHERE i.id = ?${knownSql(req.user, 'i')}`, [itemId]);
  if (!allowed) return res.status(404).json({ error: 'Item not found' });
  await db.run(
    `INSERT INTO item_visibility (item_id, user_id, hidden_by, created_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(item_id, user_id) DO NOTHING`,
    [itemId, isGlobal ? null : userId, userId]
  );

  res.json({ message: 'Item hidden from shelf' });
}));

router.post('/:id/unhide', handle(async (req, res) => {
  const userId = req.user.id;
  const itemId = req.params.id;

  const db = await getDb();
  if (req.user.role === 'admin' && req.body.global) {
    await db.run('DELETE FROM item_visibility WHERE item_id = ? AND user_id IS NULL', [itemId]);
  } else {
    await db.run('DELETE FROM item_visibility WHERE item_id = ? AND user_id = ?', [itemId, userId]);
  }

  res.json({ message: 'Item restored to shelf' });
}));

// A film's extras (trailers, featurettes…), for its title page.
router.get('/:id/extras', handle(async (req, res) => {
  if (!ITEM_ID_RE.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid item id' });
  }
  const db = await getDb();
  // Same answer as a missing id for a film this account can't open; offloaded ones still list.
  const film = await db.get(
    `SELECT i.id FROM items i WHERE i.id = ?
       AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))${accessSql(req.user, 'i', { includeOffloaded: true })}`,
    [req.params.id, req.user.id]
  );
  if (!film) return res.status(404).json({ error: 'Item not found' });
  const extras = await db.all(`
      SELECT i.*, p.current_time, p.progress_percent, p.is_finished
      FROM items i
      LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
      WHERE i.extra_of = ?
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
      ORDER BY i.extra_type ASC, i.title ASC
    `, [req.user.id, req.params.id, req.user.id]);
  await shapeItems(db, extras, req.user);
  res.json({ extras });
}));

// Cast, crew and studios for a movie or show (an episode gets its show's). Looked up from
// TMDB on first open and cached on the item; `credits: null` when there are none.
router.get('/:id/credits', handle(async (req, res) => {
  if (!ITEM_ID_RE.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid item id' });
  }
  const db = await getDb();
  const item = await db.get('SELECT * FROM items WHERE id = ?', [req.params.id]);
  if (!item || await isItemHiddenForUser(db, item.id, req.user)) {
    return res.status(404).json({ error: 'Item not found' });
  }
  res.json({ credits: await ensureCredits(db, item) });
}));

// Every film in a movie's TMDB collection — the library's copies and (unless the admin
// turned it off) the ones it doesn't have. `collection: null` when it isn't in one.
router.get('/:id/collection', handle(async (req, res) => {
  if (!ITEM_ID_RE.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid item id' });
  }
  const db = await getDb();
  const item = await db.get('SELECT * FROM items WHERE id = ?', [req.params.id]);
  if (!item || await isItemHiddenForUser(db, item.id, req.user)) {
    return res.status(404).json({ error: 'Item not found' });
  }
  res.json({ collection: await getFilmCollection(db, item, req.user) });
}));

// Embedded chapters, probed once and cached with the file size so a replaced file re-probes.
router.get('/:id/chapters', handle(async (req, res) => {
  if (!ITEM_ID_RE.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid item id' });
  }
  const db = await getDb();
  const item = await db.get('SELECT id, path, file_size, chapters_json, chapters_override, audio_parts FROM items WHERE id = ?', [req.params.id]);
  if (!item || await isItemHiddenForUser(db, item.id, req.user)) {
    return res.status(404).json({ error: 'Item not found' });
  }

  // Chapters an editor fixed (by hand or from Audible) win over the file's.
  try {
    const override = item.chapters_override ? JSON.parse(item.chapters_override) : null;
    if (Array.isArray(override?.chapters)) {
      return res.json({ chapters: override.chapters, source: override.source || 'manual', asin: override.asin || null });
    }
  } catch (e) {
    // Unreadable override: use the file's.
  }

  try {
    const cached = item.chapters_json ? JSON.parse(item.chapters_json) : null;
    if (cached && cached.fileSize === item.file_size && Array.isArray(cached.chapters)) {
      return res.json({ chapters: cached.chapters, source: 'file' });
    }
  } catch (e) {
    // Corrupt cache: re-probe.
  }

  // A book in parts has a chapter per part in its joined copy.
  const chapters = await probeChapters(joinedFileFor(item) || item.path);
  await db.run('UPDATE items SET chapters_json = ? WHERE id = ?', [
    JSON.stringify({ fileSize: item.file_size, chapters }),
    item.id
  ]);
  res.json({ chapters, source: 'file' });
}));

router.get('/:id', handle(async (req, res) => {
  const userId = req.user.id;
  const db = await getDb();
  const item = await db.get(`
      SELECT
        i.*,
        p.current_time,
        p.current_page,
        p.progress_percent,
        p.is_finished,
        p.cfi as current_page_cfi,
        r.rating as user_rating
      FROM items i
      LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
      LEFT JOIN user_ratings r ON i.id = r.item_id AND r.user_id = ?
      WHERE i.id = ?
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i', { includeOffloaded: true })}
    `, [userId, userId, req.params.id, userId]);

  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  await shapeItem(db, item, req.user);
  delete item.chapters_override;
  // The linked ebook or audiobook edition, if this person can see it.
  const companionId = await companionIdFor(db, item.id);
  const companion = companionId ? await visibleItem(db, companionId, req.user) : null;
  item.companion = companion ? { id: companion.id, title: companion.title, media_type: companion.media_type, format: companion.format, duration: companion.duration } : null;
  try {
    item.custom_fields = item.custom_fields ? JSON.parse(item.custom_fields) : [];
  } catch (e) {
    item.custom_fields = [];
  }
  res.json({ item });
}));

export default router;
