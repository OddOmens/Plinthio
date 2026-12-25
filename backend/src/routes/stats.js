import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { knownSql } from '../services/visibility.js';
import { buildReport, perUserRows, resolvePeriod, yearsWithPlay, clampTz, buildBreakdown, BREAKDOWN_GROUPS } from '../services/statsReport.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/me', handle(async (req, res) => {
  const userId = req.user.id;

  const db = await getDb();

  // Excludes items hidden from this user, so a count can't reveal a hidden item.
  const statsRow = await db.get(`
      SELECT
        COALESCE(SUM(p.current_time), 0) as total_seconds_listened,
        COALESCE(SUM(p.current_page), 0) as total_pages_read,
        COUNT(CASE WHEN p.is_finished = 1 THEN 1 END) as completed_count,
        COUNT(CASE WHEN p.is_finished = 0 AND p.progress_percent > 0 THEN 1 END) as in_progress_count
      FROM user_progress p
      WHERE p.user_id = ?
      AND p.item_id NOT IN (
        SELECT item_id FROM item_visibility
        WHERE user_id = ? OR user_id IS NULL
      )
    `, [userId, userId]);

  const typeBreakdown = await db.all(`
      SELECT i.media_type, COUNT(p.item_id) as count
      FROM user_progress p
      JOIN items i ON p.item_id = i.id
      WHERE p.user_id = ?
      AND p.item_id NOT IN (
        SELECT item_id FROM item_visibility
        WHERE user_id = ? OR user_id IS NULL
      )
      GROUP BY i.media_type
    `, [userId, userId]);

  const userBreakdownMap = {
    audiobook: { media_type: 'audiobook', count: 0 },
    manga: { media_type: 'manga', count: 0 },
    book: { media_type: 'book', count: 0 },
    movie: { media_type: 'movie', count: 0 },
    show: { media_type: 'show', count: 0 },
    anime: { media_type: 'anime', count: 0 },
    podcast: { media_type: 'podcast', count: 0 },
    music: { media_type: 'music', count: 0 }
  };
  for (const row of typeBreakdown) {
    if (userBreakdownMap[row.media_type]) {
      userBreakdownMap[row.media_type].count = row.count;
    }
  }

  // Songs keep no position (routes/music.js): the count is songs played, and their time is
  // added to the listening total.
  const music = await db.get(`
      SELECT COUNT(DISTINCT mp.item_id) AS songs, COALESCE(SUM(mp.listened), 0) AS seconds,
             SUM(CASE WHEN mp.counted = 1 THEN 1 ELSE 0 END) AS plays
      FROM music_plays mp
      WHERE mp.user_id = ? AND mp.counted = 1
      AND mp.item_id NOT IN (SELECT item_id FROM item_visibility WHERE user_id = ? OR user_id IS NULL)
    `, [userId, userId]);
  userBreakdownMap.music.count = music?.songs || 0;

  res.json({
    stats: {
      totalSecondsListened: statsRow.total_seconds_listened + (music?.seconds || 0),
      totalPagesRead: statsRow.total_pages_read,
      completedCount: statsRow.completed_count,
      inProgressCount: statsRow.in_progress_count,
      musicPlays: music?.plays || 0,
      mediaBreakdown: Object.values(userBreakdownMap)
    }
  });
}));

router.get('/admin', requireAdmin, handle(async (req, res) => {
  const db = await getDb();

  const totals = await db.get(`
      SELECT
        COUNT(id) as total_items,
        COALESCE(SUM(file_size), 0) as total_bytes,
        COALESCE(SUM(duration), 0) as total_duration
      FROM items
    `);

  const usersCount = await db.get('SELECT COUNT(id) as count FROM users');
  const librariesCount = await db.get('SELECT COUNT(id) as count FROM libraries');

  const detailedByType = await db.all(`
      SELECT
        media_type,
        COUNT(id) as count,
        COALESCE(SUM(file_size), 0) as bytes,
        COALESCE(SUM(duration), 0) as duration,
        COALESCE(SUM(total_pages), 0) as pages,
        COUNT(DISTINCT author) as unique_authors,
        COUNT(DISTINCT series) as unique_series
      FROM items
      GROUP BY media_type
    `);

  const totalBytes = totals.total_bytes || 0;
  const typeMap = {
    audiobook: {
      media_type: 'audiobook',
      count: 0,
      bytes: 0,
      duration: 0,
      pages: 0,
      unique_authors: 0,
      unique_series: 0,
      percentage_of_storage: '0.0',
      avg_bytes: 0
    },
    manga: {
      media_type: 'manga',
      count: 0,
      bytes: 0,
      duration: 0,
      pages: 0,
      unique_authors: 0,
      unique_series: 0,
      percentage_of_storage: '0.0',
      avg_bytes: 0
    },
    book: {
      media_type: 'book',
      count: 0,
      bytes: 0,
      duration: 0,
      pages: 0,
      unique_authors: 0,
      unique_series: 0,
      percentage_of_storage: '0.0',
      avg_bytes: 0
    },
    movie: {
      media_type: 'movie',
      count: 0,
      bytes: 0,
      duration: 0,
      pages: 0,
      unique_authors: 0,
      unique_series: 0,
      percentage_of_storage: '0.0',
      avg_bytes: 0
    },
    show: {
      media_type: 'show',
      count: 0,
      bytes: 0,
      duration: 0,
      pages: 0,
      unique_authors: 0,
      unique_series: 0,
      percentage_of_storage: '0.0',
      avg_bytes: 0
    },
    anime: {
      media_type: 'anime',
      count: 0,
      bytes: 0,
      duration: 0,
      pages: 0,
      unique_authors: 0,
      unique_series: 0,
      percentage_of_storage: '0.0',
      avg_bytes: 0
    }
  };
  typeMap.podcast = { ...typeMap.audiobook, media_type: 'podcast' };
  typeMap.music = { ...typeMap.audiobook, media_type: 'music' };

  for (const row of detailedByType) {
    if (typeMap[row.media_type]) {
      const count = row.count || 0;
      const bytes = row.bytes || 0;
      typeMap[row.media_type] = {
        media_type: row.media_type,
        count,
        bytes,
        duration: row.duration || 0,
        pages: row.pages || 0,
        unique_authors: row.unique_authors || 0,
        unique_series: row.unique_series || 0,
        percentage_of_storage: totalBytes > 0 ? ((bytes / totalBytes) * 100).toFixed(1) : '0.0',
        avg_bytes: count > 0 ? Math.round(bytes / count) : 0
      };
    }
  }

  res.json({
    totalItems: totals.total_items || 0,
    totalBytes: totals.total_bytes || 0,
    totalAudioDuration: totals.total_duration || 0,
    totalUsers: usersCount.count,
    totalLibraries: librariesCount.count,
    byType: Object.values(typeMap)
  });
}));

// ─── Recap (play history: services/playHistory.js, services/statsReport.js) ───────────────
// Query: period=day|month|year|range|all, year, month, day, start + end (range, YYYY-MM-DD),
// tz (minutes east of UTC, the viewer's offset).

// Titles a report may name for this viewer: what they may know about, minus their own hides.
function titleFilterFor(user) {
  if (user.role === 'admin') return '';
  return `${knownSql(user, 'i')} AND NOT EXISTS (SELECT 1 FROM item_visibility pv WHERE pv.item_id = i.id AND pv.user_id = '${String(user.id).replace(/'/g, "''")}')`;
}

function readPeriod(req, res) {
  const tz = clampTz(req.query.tz);
  const q = req.query;
  const str = (v) => (typeof v === 'string' ? v : undefined);
  const period = resolvePeriod({
    period: str(q.period) || 'year', year: str(q.year), month: str(q.month), day: str(q.day), start: str(q.start), end: str(q.end), tz
  });
  if (!period) {
    res.status(400).json({ error: 'period must be day, month, year, range or all, with a valid date' });
    return null;
  }
  return { tz, period };
}

function prefsOf(row) {
  try {
    const p = row?.preferences ? JSON.parse(row.preferences) : {};
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

// Accounts that chose to appear in comparisons (preferences.shareStats).
async function sharingUserIds(db) {
  const rows = await db.all('SELECT id, preferences FROM users');
  return rows.filter((r) => prefsOf(r).shareStats === true).map((r) => r.id);
}

// Own Recap, the whole server's (counts only, titles limited to what this account may see)
// and, when this account shares, the comparison with others who share.
router.get('/recap', handle(async (req, res) => {
  const p = readPeriod(req, res);
  if (!p) return;
  const db = await getDb();
  const filter = titleFilterFor(req.user);
  const me = await buildReport(db, { userIds: [req.user.id], ...p, titleFilter: filter });
  // Server figures are totals only: on a small server, named titles or days would say what
  // someone else played.
  const server = await buildReport(db, { userIds: null, ...p, detail: false });
  delete server.months;
  delete server.streak;
  delete server.biggestDay;

  const row = await db.get('SELECT preferences FROM users WHERE id = ?', [req.user.id]);
  const sharing = prefsOf(row).shareStats === true;
  let compare = null;
  if (sharing) {
    const ids = await sharingUserIds(db);
    compare = await perUserRows(db, { period: p.period, userIds: ids });
  }
  const years = await yearsWithPlay(db, { userIds: [req.user.id], tz: p.tz });
  res.json({ me, server, sharing, compare, years });
}));

// Admin: the whole server's Recap (or one account's with ?userId=) and every account's totals.
router.get('/recap/admin', requireAdmin, handle(async (req, res) => {
  const p = readPeriod(req, res);
  if (!p) return;
  const db = await getDb();
  const userId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : null;
  if (userId && !(await db.get('SELECT 1 FROM users WHERE id = ?', [userId]))) {
    return res.status(404).json({ error: 'User not found' });
  }
  const report = await buildReport(db, { userIds: userId ? [userId] : null, ...p });
  const users = await perUserRows(db, { period: p.period });
  const sharing = new Set(await sharingUserIds(db));
  for (const u of users) u.sharing = sharing.has(u.userId);
  const years = await yearsWithPlay(db, { userIds: userId ? [userId] : null, tz: p.tz });
  res.json({ report, users, years });
}));

// The history as a table: one row per title (or series, author, genre, media type, and for
// admins account), sortable and paged. Everyone gets their own; admins get everyone's, or
// one account's with ?userId=.
//   group, type, q, sort (name|seconds|pages|finishes|days|titles|people|lastAt|firstAt),
//   dir (asc|desc), offset, limit (≤ 5000, for a CSV of the whole list)
const SORTS = ['name', 'seconds', 'pages', 'finishes', 'days', 'titles', 'people', 'lastAt', 'firstAt'];
router.get('/breakdown', handle(async (req, res) => {
  const p = readPeriod(req, res);
  if (!p) return;
  const isAdmin = req.user.role === 'admin';
  const group = BREAKDOWN_GROUPS.includes(req.query.group) ? req.query.group : 'title';
  if (group === 'user' && !isAdmin) return res.status(403).json({ error: 'Only admins can list by person' });

  const db = await getDb();
  let userIds = [req.user.id];
  if (isAdmin) {
    const wanted = typeof req.query.userId === 'string' ? req.query.userId : '';
    if (wanted === 'me') userIds = [req.user.id];
    else if (wanted) {
      if (!(await db.get('SELECT 1 FROM users WHERE id = ?', [wanted]))) return res.status(404).json({ error: 'User not found' });
      userIds = [wanted];
    } else {
      userIds = null;
    }
  }

  const all = await buildBreakdown(db, {
    userIds, ...p, group,
    titleFilter: titleFilterFor(req.user),
    type: typeof req.query.type === 'string' ? req.query.type : '',
    q: typeof req.query.q === 'string' ? req.query.q : ''
  });

  const sort = SORTS.includes(req.query.sort) ? req.query.sort : 'seconds';
  const dir = req.query.dir === 'asc' ? 1 : -1;
  all.sort((a, b) => {
    const x = a[sort];
    const y = b[sort];
    const c = typeof x === 'string' || typeof y === 'string'
      ? String(x || '').localeCompare(String(y || ''), undefined, { sensitivity: 'base', numeric: true })
      : (x || 0) - (y || 0);
    return c * dir || b.seconds - a.seconds || String(a.name).localeCompare(String(b.name));
  });

  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 5000);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const totals = all.reduce((t, r) => ({
    seconds: t.seconds + r.seconds, pages: t.pages + r.pages, finishes: t.finishes + r.finishes
  }), { seconds: 0, pages: 0, finishes: 0 });
  res.json({ rows: all.slice(offset, offset + limit), total: all.length, totals, group, sort, dir: dir === 1 ? 'asc' : 'desc' });
}));

export default router;
