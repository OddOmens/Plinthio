// Music: albums, artists, songs and genres of the music libraries, album and artist pages,
// search, Instant Mix, a Home feed, and play logging (services/music.js has the model).
//
// Every listing goes through the same access rules as the rest of the library
// (services/visibility.js): missing files, Kids Mode, content limits and hidden titles.

import express from 'express';
import crypto from 'crypto';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { accessSql, isItemHiddenForUser } from '../services/visibility.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { sendError } from '../errors.js';
import { TRACK_COLS, trackOut, albumOut, artistOut } from '../services/music.js';
import { recordListenSeconds, recordPlay, parseSqlTime } from '../services/playHistory.js';

const router = express.Router();
router.use(authenticateToken);

const ALBUM_ID_RE = /^al[a-f0-9]{22}$/;
const ARTIST_ID_RE = /^ar[a-f0-9]{22}$/;
const MAX_LIMIT = 2000;

const quote = (v) => `'${String(v).replace(/'/g, "''")}'`;

// Tracks this account may see. No bind parameters, so it drops into any query.
function visibleSql(user, alias = 'i') {
  return ` AND ${alias}.media_type = 'music' AND ${alias}.extra_type IS NULL
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = ${alias}.id AND (v.user_id = ${quote(user.id)} OR v.user_id IS NULL))
    ${accessSql(user, alias)}`;
}

// The account's own play counts, joined on as `pc`.
function playsJoin(user, alias = 'i') {
  return `LEFT JOIN (
      SELECT item_id, COUNT(*) AS play_count, MAX(last_at) AS last_played_at
      FROM music_plays WHERE user_id = ${quote(user.id)} AND counted = 1 GROUP BY item_id
    ) pc ON pc.item_id = ${alias}.id`;
}

function paging(q, fallback = 200) {
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || fallback, 1), MAX_LIMIT);
  const offset = Math.max(parseInt(q.offset, 10) || 0, 0);
  return { limit, offset };
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Shared filters: library, search, genre, artist, album.
function filters(q, { search = ['i.title', 'i.series', 'i.author', 'i.artists'] } = {}) {
  let sql = '';
  const params = [];
  const libraryId = str(q.libraryId || q.library);
  if (libraryId) { sql += ' AND i.library_id = ?'; params.push(libraryId); }
  const text = str(q.q || q.search).slice(0, 200);
  if (text) {
    sql += ` AND (${search.map((f) => `${f} LIKE ?`).join(' OR ')})`;
    params.push(...search.map(() => `%${text}%`));
  }
  const genre = str(q.genre).slice(0, 100);
  if (genre) {
    sql += " AND (', ' || LOWER(COALESCE(i.genres, '')) || ',') LIKE ?";
    params.push(`%, ${genre.toLowerCase()},%`);
  }
  const artistId = str(q.artistId);
  if (ARTIST_ID_RE.test(artistId)) {
    const role = q.role === 'album' ? " AND ta.role = 'album'" : '';
    sql += ` AND i.id IN (SELECT ta.item_id FROM music_track_artists ta WHERE ta.artist_id = ?${role})`;
    params.push(artistId);
  }
  const albumId = str(q.albumId);
  if (ALBUM_ID_RE.test(albumId)) { sql += ' AND i.album_id = ?'; params.push(albumId); }
  return { sql, params };
}

// ─── Albums ───────────────────────────────────────────────────────────────────────────────

const ALBUM_SELECT = (user) => `
  SELECT i.album_id, MIN(i.library_id) AS library_id, MAX(i.series) AS album, MAX(i.author) AS album_artist,
         MAX(i.release_date) AS year, GROUP_CONCAT(DISTINCT i.genres) AS genres, COUNT(*) AS track_count,
         SUM(i.duration) AS duration, MAX(i.created_at) AS added_at,
         COALESCE(SUM(pc.play_count), 0) AS play_count, MAX(pc.last_played_at) AS last_played_at,
         (SELECT c.id FROM items c WHERE c.album_id = i.album_id AND c.cover_path IS NOT NULL
          ORDER BY c.volume, c.title LIMIT 1) AS cover_id
  FROM items i ${playsJoin(user)}
  WHERE i.album_id IS NOT NULL${visibleSql(user)}`;

const ALBUM_SORTS = {
  title: 'LOWER(album) ASC, LOWER(album_artist) ASC',
  artist: 'LOWER(album_artist) ASC, year ASC, LOWER(album) ASC',
  added: 'added_at DESC, LOWER(album) ASC',
  released: "CASE WHEN year IS NULL OR year = '' THEN 1 ELSE 0 END, year DESC, LOWER(album) ASC",
  played: 'CASE WHEN last_played_at IS NULL THEN 1 ELSE 0 END, last_played_at DESC, LOWER(album) ASC',
  plays: 'play_count DESC, LOWER(album) ASC',
  random: 'RANDOM()'
};

async function listAlbums(db, user, q, { limit, offset }) {
  const f = filters(q);
  const sort = Object.hasOwn(ALBUM_SORTS, q.sort) ? q.sort : 'title';
  const rows = await db.all(
    `${ALBUM_SELECT(user)}${f.sql} GROUP BY i.album_id ORDER BY ${ALBUM_SORTS[sort]}, i.album_id LIMIT ? OFFSET ?`,
    [...f.params, limit + 1, offset]
  );
  return { items: rows.slice(0, limit).map(albumOut), hasMore: rows.length > limit };
}

router.get('/albums', handle(async (req, res) => {
  const db = await getDb();
  res.json(await listAlbums(db, req.user, req.query, paging(req.query)));
}));

// An album and its tracks in order. Given a track id instead, that track's album.
router.get('/albums/:id', handle(async (req, res) => {
  const db = await getDb();
  let albumId = req.params.id;
  if (ITEM_ID_RE.test(albumId)) {
    const row = await db.get(`SELECT i.album_id FROM items i WHERE i.id = ?${visibleSql(req.user)}`, [albumId]);
    albumId = row?.album_id;
  }
  if (!albumId || !ALBUM_ID_RE.test(albumId)) return sendError(req, res, 'P300');
  const head = await db.get(`${ALBUM_SELECT(req.user)} AND i.album_id = ? GROUP BY i.album_id`, [albumId]);
  if (!head) return sendError(req, res, 'P300');
  const tracks = await db.all(
    `SELECT ${TRACK_COLS}, pc.play_count, pc.last_played_at FROM items i ${playsJoin(req.user)}
     WHERE i.album_id = ?${visibleSql(req.user)} ORDER BY i.volume IS NULL, i.volume, LOWER(i.title)`,
    [albumId]
  );
  // An album's description, if an editor wrote one on any of its tracks.
  const about = await db.get('SELECT description FROM items WHERE album_id = ? AND description IS NOT NULL LIMIT 1', [albumId]);
  res.json({ album: { ...albumOut(head), description: about?.description || null }, tracks: tracks.map((t) => trackOut(t)) });
}));

// ─── Artists ──────────────────────────────────────────────────────────────────────────────

const ARTIST_SORTS = {
  title: 'a.sort_name ASC',
  added: 'added_at DESC, a.sort_name ASC',
  plays: 'play_count DESC, a.sort_name ASC',
  random: 'RANDOM()'
};

function artistSelect(user, roleSql) {
  return `
    SELECT a.id, a.name, a.sort_name, COUNT(DISTINCT i.album_id) AS album_count, COUNT(DISTINCT i.id) AS track_count,
           GROUP_CONCAT(DISTINCT i.genres) AS genres, MAX(i.created_at) AS added_at,
           COALESCE(SUM(pc.play_count), 0) AS play_count,
           MAX(CASE WHEN i.cover_path IS NOT NULL THEN i.id END) AS cover_id
    FROM music_artists a
    JOIN music_track_artists ta ON ta.artist_id = a.id${roleSql}
    JOIN items i ON i.id = ta.item_id
    ${playsJoin(user)}
    WHERE 1${visibleSql(user)}`;
}

// Album artists by default; ?all=1 adds everyone who performs on a track.
router.get('/artists', handle(async (req, res) => {
  const db = await getDb();
  const { limit, offset } = paging(req.query);
  const f = filters({ ...req.query, q: '' });
  const text = str(req.query.q || req.query.search).slice(0, 200);
  const roleSql = req.query.all === '1' ? '' : " AND ta.role = 'album'";
  const sort = Object.hasOwn(ARTIST_SORTS, req.query.sort) ? req.query.sort : 'title';
  const rows = await db.all(
    `${artistSelect(req.user, roleSql)}${f.sql}${text ? ' AND a.name LIKE ?' : ''}
     GROUP BY a.id ORDER BY ${ARTIST_SORTS[sort]}, a.id LIMIT ? OFFSET ?`,
    [...f.params, ...(text ? [`%${text}%`] : []), limit + 1, offset]
  );
  res.json({ items: rows.slice(0, limit).map(artistOut), hasMore: rows.length > limit });
}));

async function findArtist(db, user, id) {
  if (!ARTIST_ID_RE.test(id)) return null;
  return db.get(`${artistSelect(user, '')} AND a.id = ? GROUP BY a.id`, [id]);
}

// An artist's page: their albums, albums they appear on, and their most played songs.
// Also accepts ?name= instead of an id (a song lists its artists by name).
router.get('/artists/:id', handle(async (req, res) => {
  const db = await getDb();
  let id = req.params.id;
  if (id === 'by-name') {
    const name = str(req.query.name);
    const row = name ? await db.get('SELECT id FROM music_artists WHERE LOWER(name) = LOWER(?)', [name]) : null;
    id = row?.id;
  }
  const artist = id ? await findArtist(db, req.user, id) : null;
  if (!artist) return sendError(req, res, 'P300');

  const own = await db.all(
    `${ALBUM_SELECT(req.user)} AND i.album_id IN (
       SELECT x.album_id FROM items x JOIN music_track_artists ta ON ta.item_id = x.id
       WHERE ta.artist_id = ? AND ta.role = 'album')
     GROUP BY i.album_id ORDER BY year DESC, LOWER(album)`,
    [artist.id]
  );
  const ownIds = new Set(own.map((a) => a.album_id));
  const featured = await db.all(
    `${ALBUM_SELECT(req.user)} AND i.album_id IN (
       SELECT x.album_id FROM items x JOIN music_track_artists ta ON ta.item_id = x.id
       WHERE ta.artist_id = ? AND ta.role = 'track')
     GROUP BY i.album_id ORDER BY year DESC, LOWER(album)`,
    [artist.id]
  );
  // Most played by this account, then by everyone, then album order.
  const top = await db.all(
    `SELECT ${TRACK_COLS}, pc.play_count, pc.last_played_at,
            (SELECT COUNT(*) FROM music_plays mp WHERE mp.item_id = i.id AND mp.counted = 1) AS all_plays
     FROM items i ${playsJoin(req.user)}
     WHERE i.id IN (SELECT item_id FROM music_track_artists WHERE artist_id = ?)${visibleSql(req.user)}
     ORDER BY COALESCE(pc.play_count, 0) DESC, all_plays DESC, i.release_date DESC, i.volume LIMIT 10`,
    [artist.id]
  );
  res.json({
    artist: artistOut(artist),
    albums: own.map(albumOut),
    appearsOn: featured.filter((a) => !ownIds.has(a.album_id)).map(albumOut),
    topTracks: top.map((t) => trackOut(t))
  });
}));

// Every song by an artist, album by album (Play and Shuffle on their page).
router.get('/artists/:id/tracks', handle(async (req, res) => {
  const db = await getDb();
  if (!ARTIST_ID_RE.test(req.params.id)) return sendError(req, res, 'P300');
  const rows = await db.all(
    `SELECT ${TRACK_COLS}, pc.play_count, pc.last_played_at FROM items i ${playsJoin(req.user)}
     WHERE i.id IN (SELECT item_id FROM music_track_artists WHERE artist_id = ?)${visibleSql(req.user)}
     ORDER BY i.release_date, LOWER(i.series), i.volume, LOWER(i.title) LIMIT ${MAX_LIMIT}`,
    [req.params.id]
  );
  res.json({ tracks: rows.map((t) => trackOut(t)) });
}));

// ─── Songs ────────────────────────────────────────────────────────────────────────────────

const TRACK_SORTS = {
  title: 'LOWER(i.title) ASC',
  album: 'LOWER(i.series) ASC, i.volume ASC',
  artist: 'LOWER(i.author) ASC, LOWER(i.series) ASC, i.volume ASC',
  added: 'i.created_at DESC, LOWER(i.series) ASC, i.volume ASC',
  released: 'i.release_date DESC, LOWER(i.series) ASC, i.volume ASC',
  played: 'CASE WHEN pc.last_played_at IS NULL THEN 1 ELSE 0 END, pc.last_played_at DESC',
  plays: 'COALESCE(pc.play_count, 0) DESC, LOWER(i.title) ASC',
  random: 'RANDOM()'
};

router.get('/tracks', handle(async (req, res) => {
  const db = await getDb();
  const { limit, offset } = paging(req.query);
  const f = filters(req.query);
  const sort = Object.hasOwn(TRACK_SORTS, req.query.sort) ? req.query.sort : 'title';
  const played = req.query.played === '1' ? ' AND pc.play_count > 0' : '';
  const rows = await db.all(
    `SELECT ${TRACK_COLS}, pc.play_count, pc.last_played_at FROM items i ${playsJoin(req.user)}
     WHERE 1${visibleSql(req.user)}${f.sql}${played} ORDER BY ${TRACK_SORTS[sort]}, i.id LIMIT ? OFFSET ?`,
    [...f.params, limit + 1, offset]
  );
  res.json({ items: rows.slice(0, limit).map((t) => trackOut(t)), hasMore: rows.length > limit });
}));

// ─── Genres ───────────────────────────────────────────────────────────────────────────────

router.get('/genres', handle(async (req, res) => {
  const db = await getDb();
  const f = filters({ libraryId: req.query.libraryId || req.query.library });
  const rows = await db.all(
    `SELECT i.genres, COUNT(*) AS n, COUNT(DISTINCT i.album_id) AS albums,
            MAX(CASE WHEN i.cover_path IS NOT NULL THEN i.id END) AS cover_id
     FROM items i WHERE i.genres IS NOT NULL${visibleSql(req.user)}${f.sql} GROUP BY i.genres`,
    f.params
  );
  const counts = new Map();
  for (const r of rows) {
    for (const g of String(r.genres).split(',').map((s) => s.trim()).filter(Boolean)) {
      const key = g.toLowerCase();
      const c = counts.get(key) || { name: g, count: 0, albums: 0, coverId: null };
      c.count += r.n;
      c.albums += r.albums;
      c.coverId = c.coverId || r.cover_id;
      counts.set(key, c);
    }
  }
  res.json({ genres: [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)) });
}));

// ─── Search ───────────────────────────────────────────────────────────────────────────────

router.get('/search', handle(async (req, res) => {
  const db = await getDb();
  const text = str(req.query.q).slice(0, 200);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  if (!text) return res.json({ artists: [], albums: [], tracks: [] });
  const like = `%${text}%`;
  const artists = await db.all(
    `${artistSelect(req.user, '')} AND a.name LIKE ? GROUP BY a.id
     ORDER BY CASE WHEN LOWER(a.name) = LOWER(?) THEN 0 WHEN a.name LIKE ? THEN 1 ELSE 2 END, a.sort_name LIMIT ?`,
    [like, text, `${text}%`, limit]
  );
  const albums = await db.all(
    `${ALBUM_SELECT(req.user)} AND (i.series LIKE ? OR i.author LIKE ?) GROUP BY i.album_id
     ORDER BY CASE WHEN LOWER(album) = LOWER(?) THEN 0 ELSE 1 END, LOWER(album) LIMIT ?`,
    [like, like, text, limit]
  );
  const tracks = await db.all(
    `SELECT ${TRACK_COLS}, pc.play_count, pc.last_played_at FROM items i ${playsJoin(req.user)}
     WHERE (i.title LIKE ? OR i.artists LIKE ?)${visibleSql(req.user)}
     ORDER BY CASE WHEN LOWER(i.title) = LOWER(?) THEN 0 ELSE 1 END, COALESCE(pc.play_count, 0) DESC, LOWER(i.title) LIMIT ?`,
    [like, like, text, limit]
  );
  res.json({ artists: artists.map(artistOut), albums: albums.map(albumOut), tracks: tracks.map((t) => trackOut(t)) });
}));

// ─── Instant Mix ──────────────────────────────────────────────────────────────────────────

// Songs like a song, album, artist or genre: the same artists and genres, weighted, a few per
// album at most, shuffled. Seeds: a track id, al…, ar…, or genre:<name>.
router.get('/mix', handle(async (req, res) => {
  const db = await getDb();
  const seed = str(req.query.seed);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 300);
  let seedTracks = [];
  let seedGenres = [];
  if (seed.startsWith('genre:')) {
    seedGenres = [seed.slice(6).toLowerCase()];
  } else if (ITEM_ID_RE.test(seed)) {
    seedTracks = await db.all(`SELECT ${TRACK_COLS} FROM items i WHERE i.id = ?${visibleSql(req.user)}`, [seed]);
  } else if (ALBUM_ID_RE.test(seed)) {
    seedTracks = await db.all(`SELECT ${TRACK_COLS} FROM items i WHERE i.album_id = ?${visibleSql(req.user)}`, [seed]);
  } else if (ARTIST_ID_RE.test(seed)) {
    seedTracks = await db.all(
      `SELECT ${TRACK_COLS} FROM items i WHERE i.id IN (SELECT item_id FROM music_track_artists WHERE artist_id = ?)${visibleSql(req.user)} LIMIT 500`,
      [seed]
    );
  } else {
    return res.status(400).json({ error: 'seed must be a track, album or artist id, or genre:<name>' });
  }
  if (!seedTracks.length && !seedGenres.length) return sendError(req, res, 'P300');

  const genreWeight = new Map();
  for (const t of seedTracks) {
    for (const g of String(t.genres || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
      genreWeight.set(g, (genreWeight.get(g) || 0) + 1);
    }
  }
  for (const g of seedGenres) genreWeight.set(g, 10);
  const seedIds = new Set(seedTracks.map((t) => t.id));
  const artistRows = seedTracks.length
    ? await db.all(
      `SELECT DISTINCT artist_id FROM music_track_artists WHERE item_id IN (${seedTracks.map(() => '?').join(',')})`,
      seedTracks.map((t) => t.id)
    )
    : [];
  const artistIds = artistRows.map((r) => r.artist_id);

  const genreList = [...genreWeight.keys()].slice(0, 12);
  const where = [];
  const params = [];
  for (const g of genreList) {
    where.push("(', ' || LOWER(COALESCE(i.genres, '')) || ',') LIKE ?");
    params.push(`%, ${g},%`);
  }
  if (artistIds.length) {
    where.push(`i.id IN (SELECT item_id FROM music_track_artists WHERE artist_id IN (${artistIds.map(() => '?').join(',')}))`);
    params.push(...artistIds);
  }
  if (!where.length) return res.json({ tracks: seedTracks.map((t) => trackOut(t)) });

  const candidates = await db.all(
    `SELECT ${TRACK_COLS}, (SELECT GROUP_CONCAT(artist_id) FROM music_track_artists WHERE item_id = i.id) AS artist_ids
     FROM items i WHERE (${where.join(' OR ')})${visibleSql(req.user)} ORDER BY RANDOM() LIMIT 3000`,
    params
  );
  const artistSet = new Set(artistIds);
  const scored = candidates.map((t) => {
    let score = Math.random() * 2;
    for (const a of String(t.artist_ids || '').split(',')) if (artistSet.has(a)) score += 3;
    for (const g of String(t.genres || '').split(',').map((s) => s.trim().toLowerCase())) score += (genreWeight.get(g) || 0) > 0 ? 2 : 0;
    // A mix from one song or album leans away from that album.
    if (seedTracks.length && seedTracks.some((s) => s.album_id === t.album_id)) score -= 2;
    return { t, score };
  }).sort((a, b) => b.score - a.score);

  const perAlbum = new Map();
  const picked = [];
  // The seed song leads its own mix.
  if (seedTracks.length === 1) picked.push(seedTracks[0]);
  for (const { t } of scored) {
    if (picked.length >= limit) break;
    if (seedIds.has(t.id)) continue;
    const n = perAlbum.get(t.album_id) || 0;
    if (n >= 3) continue;
    perAlbum.set(t.album_id, n + 1);
    picked.push(t);
  }
  // Shuffle all but the lead, so the best matches aren't always first.
  const lead = seedTracks.length === 1 ? 1 : 0;
  for (let i = picked.length - 1; i > lead; i--) {
    const j = lead + Math.floor(Math.random() * (i - lead + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  res.json({ tracks: picked.map((t) => trackOut(t)) });
}));

// ─── Home ─────────────────────────────────────────────────────────────────────────────────

// The music page's rows: recently added and recently played albums, this account's most
// played songs and artists, and songs it loved once and hasn't played in a while.
router.get('/home', handle(async (req, res) => {
  const db = await getDb();
  const user = req.user;
  const q = { libraryId: req.query.libraryId };
  const recentlyAdded = await listAlbums(db, user, { ...q, sort: 'added' }, { limit: 16, offset: 0 });
  const recentlyPlayed = await db.all(
    `${ALBUM_SELECT(user)}${filters(q).sql} AND pc.last_played_at IS NOT NULL GROUP BY i.album_id ORDER BY last_played_at DESC LIMIT 16`,
    filters(q).params
  );
  const mostPlayed = await db.all(
    `SELECT ${TRACK_COLS}, pc.play_count, pc.last_played_at FROM items i ${playsJoin(user)}
     WHERE pc.play_count > 0${visibleSql(user)}${filters(q).sql} ORDER BY pc.play_count DESC, pc.last_played_at DESC LIMIT 20`,
    filters(q).params
  );
  const rediscover = await db.all(
    `SELECT ${TRACK_COLS}, pc.play_count, pc.last_played_at FROM items i ${playsJoin(user)}
     WHERE pc.play_count >= 3 AND pc.last_played_at < datetime('now', '-60 days')${visibleSql(user)}${filters(q).sql}
     ORDER BY RANDOM() LIMIT 20`,
    filters(q).params
  );
  const topArtists = await db.all(
    `${artistSelect(user, '')}${filters(q).sql} AND pc.play_count > 0 GROUP BY a.id ORDER BY play_count DESC LIMIT 12`,
    filters(q).params
  );
  const counts = await db.get(
    `SELECT COUNT(*) AS tracks, COUNT(DISTINCT i.album_id) AS albums FROM items i WHERE 1${visibleSql(user)}${filters(q).sql}`,
    filters(q).params
  );
  res.json({
    counts: { tracks: counts?.tracks || 0, albums: counts?.albums || 0 },
    recentlyAdded: recentlyAdded.items,
    recentlyPlayed: recentlyPlayed.map(albumOut),
    mostPlayed: mostPlayed.map((t) => trackOut(t)),
    rediscover: rediscover.map((t) => trackOut(t)),
    topArtists: topArtists.map(artistOut)
  });
}));

// ─── Plays ────────────────────────────────────────────────────────────────────────────────

// A play counts (for play counts, Recap and stats) once half the song, or four minutes of it,
// has been heard: the usual scrobbling rule. Very short tracks need half.
export function playThreshold(duration) {
  const d = Number(duration) || 0;
  return d > 0 ? Math.min(240, d * 0.5) : 30;
}

// How much of a position step was really listened to: forward, and no faster than the wall
// clock (plus slack for timer jitter). Anything else was a seek.
export function listenedStep(prevPosition, position, wallSeconds) {
  const gain = (Number(position) || 0) - (Number(prevPosition) || 0);
  if (!(gain > 0)) return 0;
  const allowed = Math.max(0, Number(wallSeconds) || 0) * 1.1 + 2;
  return gain <= allowed ? gain : 0;
}

const PLAY_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_BACKDATE_MS = 30 * 24 * 3600 * 1000;
const sqlTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

// Body: { itemId, playId, event: 'start' | 'progress' | 'stop', position, at?, listened? }
//   listened: seconds heard in this play, for a play first reported from an offline queue
//           (at a minute or more old); otherwise listening is worked out from the reports.
//   playId: the client's id for this play of the song (a replay gets a new one). Without it,
//           the latest play of the song in the last quarter hour is continued.
//   at:     when the report was made (ms), for reports queued while offline; else now.
router.post('/plays', handle(async (req, res) => {
  const body = req.body || {};
  const itemId = str(body.itemId);
  if (!ITEM_ID_RE.test(itemId)) return res.status(400).json({ error: 'itemId is required' });
  const event = ['start', 'progress', 'stop'].includes(body.event) ? body.event : 'progress';
  const position = Math.max(0, Number(body.position) || 0);
  const now = Date.now();
  let at = Number(body.at);
  at = Number.isFinite(at) && at <= now + 60000 && at >= now - MAX_BACKDATE_MS ? Math.min(at, now) : now;

  const db = await getDb();
  const item = await db.get("SELECT id, title, media_type, duration FROM items WHERE id = ? AND media_type = 'music'", [itemId]);
  if (!item || await isItemHiddenForUser(db, itemId, req.user)) return sendError(req, res, 'P300');

  const userId = req.user.id;
  let playId = str(body.playId);
  let row = null;
  if (PLAY_ID_RE.test(playId)) {
    row = await db.get('SELECT * FROM music_plays WHERE id = ?', [`${userId}:${playId}`]);
    if (row && (row.user_id !== userId || row.item_id !== itemId)) {
      return res.status(409).json({ error: 'That play id belongs to another song' });
    }
  } else {
    row = await db.get(
      `SELECT * FROM music_plays WHERE user_id = ? AND item_id = ? AND last_at >= ? AND position <= ?
       ORDER BY last_at DESC LIMIT 1`,
      [userId, itemId, sqlTime(at - 15 * 60000), position + 1]
    );
    playId = row ? row.id.slice(userId.length + 1) : crypto.randomUUID().replace(/-/g, '');
  }

  const threshold = playThreshold(item.duration);
  let listened = row ? row.listened : 0;
  let step = 0;
  if (!row) {
    // A first report a little way in (no 'start' sent) still counts what came before it.
    step = event !== 'start' && position <= 15 ? position : 0;
    // A play reported later from an offline queue arrives as one report: the client's own
    // count of what was heard is taken, no more than the position and the song's length.
    const offline = now - at >= 60000;
    if (offline && event !== 'start') {
      const heard = Number(body.listened);
      step = Math.min(Number.isFinite(heard) && heard >= 0 ? heard : position, position, item.duration || position);
    }
  } else {
    const last = parseSqlTime(row.last_at);
    step = listenedStep(row.position, position, Number.isFinite(last) ? (at - last) / 1000 : 0);
  }
  listened += step;
  const counted = row?.counted === 1 || listened >= threshold;

  if (!row) {
    await db.run(
      `INSERT INTO music_plays (id, user_id, item_id, started_at, last_at, position, listened, counted, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`${userId}:${playId}`, userId, itemId, sqlTime(at - step * 1000), sqlTime(at), position, listened, counted ? 1 : 0, str(body.source).slice(0, 40) || null]
    );
  } else {
    await db.run(
      'UPDATE music_plays SET last_at = ?, position = ?, listened = ?, counted = ? WHERE id = ?',
      [sqlTime(Math.max(at, parseSqlTime(row.last_at) || 0)), position, listened, counted ? 1 : 0, row.id]
    );
  }
  await recordListenSeconds(db, userId, item, step, at);
  if (counted && row?.counted !== 1) await recordPlay(db, userId, item, at);

  const plays = await db.get('SELECT COUNT(*) AS n FROM music_plays WHERE user_id = ? AND item_id = ? AND counted = 1', [userId, itemId]);
  res.json({ playId, counted, listened: Math.round(listened), threshold: Math.round(threshold), playCount: plays.n });
}));

// Recently played songs, newest first, one entry per play.
router.get('/plays/recent', handle(async (req, res) => {
  const db = await getDb();
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 500);
  const rows = await db.all(
    `SELECT ${TRACK_COLS}, mp.last_at AS played_at FROM music_plays mp JOIN items i ON i.id = mp.item_id
     WHERE mp.user_id = ? AND mp.counted = 1${visibleSql(req.user)} ORDER BY mp.last_at DESC LIMIT ?`,
    [req.user.id, limit]
  );
  res.json({ tracks: rows.map((t) => trackOut(t, { playedAt: t.played_at })) });
}));

export default router;
