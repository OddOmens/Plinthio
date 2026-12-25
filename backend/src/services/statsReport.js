// Builds the Recap / stats report from play_hours and play_finishes (services/playHistory.js)
// for one account, a set of accounts, or the whole server, over a period in the viewer's
// local time. Hours are stored in UTC; `tz` (minutes east of UTC) shifts them to local.

import { WATCH_TYPES, LISTEN_TYPES, READ_TYPES } from './playHistory.js';

export const MEDIA_TYPES = ['movie', 'show', 'anime', 'audiobook', 'podcast', 'music', 'book', 'manga'];
// A song's finishes are its plays (routes/music.js): counted apart from titles finished, which
// a few albums would otherwise outnumber.
const PLAY_TYPES = new Set(['music']);
const CATEGORY = Object.fromEntries([
  ...WATCH_TYPES.map((t) => [t, 'watch']),
  ...LISTEN_TYPES.map((t) => [t, 'listen']),
  ...READ_TYPES.map((t) => [t, 'read'])
]);

const pad = (n) => String(n).padStart(2, '0');

export function clampTz(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(-14 * 60, Math.min(14 * 60, n)) : 0;
}

// Local wall-clock boundaries → UTC strings comparable with play_hours.hour.
function localToUtc(y, m, d, tz) {
  const ms = Date.UTC(y, m - 1, d) - tz * 60000;
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// 'YYYY-MM-DD' → [y, m, d] for a real calendar date, else null.
function parseDate(value) {
  const m = DATE_RE.exec(String(value || ''));
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1970 || t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return [y, mo, d];
}
const isoDate = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
// The longest custom range: about ten years.
const MAX_RANGE_DAYS = 3700;

// period: 'year' | 'month' | 'day' | 'range' | 'all'. Returns null for a malformed request.
//   day: year, month, day; range: start and end ('YYYY-MM-DD', local, both included).
// Every kind carries fromDate/toDate (local, inclusive) except 'all'.
export function resolvePeriod({ period = 'year', year, month, day, start, end, tz = 0 } = {}, now = new Date()) {
  const localNow = new Date(now.getTime() + tz * 60000);
  const thisYear = localNow.getUTCFullYear();
  if (period === 'all') {
    return { kind: 'all', from: '0000-01-01 00:00:00', to: '9999-12-31 23:59:59', label: 'all' };
  }
  if (period === 'range') {
    const a = parseDate(start);
    const b = parseDate(end);
    if (!a || !b) return null;
    const days = (Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000;
    if (days < 0 || days > MAX_RANGE_DAYS) return null;
    return {
      kind: 'range', fromDate: isoDate(...a), toDate: isoDate(...b), days: days + 1,
      from: localToUtc(a[0], a[1], a[2], tz), to: localToUtc(b[0], b[1], b[2] + 1, tz),
      label: `${isoDate(...a)}..${isoDate(...b)}`
    };
  }
  const y = year === undefined || year === '' ? thisYear : Number(year);
  if (!Number.isInteger(y) || y < 1970 || y > 9999) return null;
  if (period === 'month' || period === 'day') {
    const m = month === undefined || month === '' ? localNow.getUTCMonth() + 1 : Number(month);
    if (!Number.isInteger(m) || m < 1 || m > 12) return null;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (period === 'day') {
      const d = day === undefined || day === '' ? localNow.getUTCDate() : Number(day);
      if (!Number.isInteger(d) || d < 1 || d > last) return null;
      const date = isoDate(y, m, d);
      return { kind: 'day', year: y, month: m, day: d, fromDate: date, toDate: date, days: 1, from: localToUtc(y, m, d, tz), to: localToUtc(y, m, d + 1, tz), label: date };
    }
    return {
      kind: 'month', year: y, month: m, fromDate: isoDate(y, m, 1), toDate: isoDate(y, m, last), days: last,
      from: localToUtc(y, m, 1, tz), to: localToUtc(y, m + 1, 1, tz), label: `${y}-${pad(m)}`
    };
  }
  if (period !== 'year') return null;
  const days = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86400000;
  return { kind: 'year', year: y, fromDate: `${y}-01-01`, toDate: `${y}-12-31`, days, from: localToUtc(y, 1, 1, tz), to: localToUtc(y + 1, 1, 1, tz), label: String(y) };
}

function userFilter(userIds, alias) {
  if (!userIds) return { sql: '', params: [] };
  if (!userIds.length) return { sql: ' AND 0', params: [] };
  return { sql: ` AND ${alias}.user_id IN (${userIds.map(() => '?').join(',')})`, params: userIds };
}

const emptyCats = () => ({ watch: 0, listen: 0, read: 0 });

// Longest run of consecutive local days with any play, and the run ending today/yesterday.
function streaks(days, todayLocal) {
  const sorted = [...days].sort();
  let longest = { length: 0, from: null, to: null };
  let runStart = null;
  let prev = null;
  let runLen = 0;
  const dayMs = 86400000;
  for (const d of sorted) {
    const t = Date.parse(`${d}T00:00:00Z`);
    if (prev !== null && t - prev === dayMs) {
      runLen++;
    } else {
      runLen = 1;
      runStart = d;
    }
    if (runLen > longest.length) longest = { length: runLen, from: runStart, to: d };
    prev = t;
  }
  let current = 0;
  if (sorted.length && todayLocal) {
    const last = Date.parse(`${sorted[sorted.length - 1]}T00:00:00Z`);
    const today = Date.parse(`${todayLocal}T00:00:00Z`);
    if (today - last <= dayMs) {
      current = 1;
      for (let i = sorted.length - 1; i > 0; i--) {
        if (Date.parse(`${sorted[i]}T00:00:00Z`) - Date.parse(`${sorted[i - 1]}T00:00:00Z`) === dayMs) current++;
        else break;
      }
    }
  }
  return { longest: longest.length, longestFrom: longest.from, longestTo: longest.to, current };
}

function splitList(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

// Ranked list of { key, title, itemId, updatedAt, mediaType, seconds, pages, finishes } from
// per-item rows, grouped by `keyOf` (null skips the row). updatedAt is the cover title's, so
// its cover URL carries a real version.
function rank(rows, keyOf, titleOf, limit = 5) {
  const groups = new Map();
  for (const r of rows) {
    const keys = [].concat(keyOf(r) || []);
    for (const key of keys) {
      if (!groups.has(key)) {
        groups.set(key, { key, title: titleOf(r, key), itemId: r.item_id, updatedAt: r.updated_at || null, mediaType: r.media_type, seconds: 0, pages: 0, finishes: 0, titles: 0, best: -1 });
      }
      const g = groups.get(key);
      g.seconds += r.seconds;
      g.pages += r.pages;
      g.finishes += r.finishes;
      g.titles++;
      // The cover is the most-played title in the group.
      if (r.seconds > g.best) { g.best = r.seconds; g.itemId = r.item_id; g.updatedAt = r.updated_at || null; }
    }
  }
  return [...groups.values()]
    // Under a minute with no pages is a brush past, not a pick.
    // (A song is short, so one counted play is enough.)
    .filter((g) => g.seconds >= 60 || g.pages > 0 || (g.mediaType === 'music' && g.finishes > 0))
    .sort((a, b) => b.seconds - a.seconds || b.pages - a.pages || b.finishes - a.finishes)
    .slice(0, limit)
    .map(({ best, ...g }) => ({ ...g, seconds: Math.round(g.seconds) }));
}

// options:
//   userIds: array of account ids, or null for every account
//   period:  from resolvePeriod
//   tz:      minutes east of UTC
//   titleFilter: SQL fragment on items alias `i` limiting which titles may be named (the
//            viewer's access), or '' for no limit. Totals always count everything.
//   detail:  false for totals only (server figures shown to non-admins)
export async function buildReport(db, { userIds = null, period, tz = 0, titleFilter = '', detail = true, now = new Date() }) {
  const shift = `${tz >= 0 ? '+' : ''}${tz} minutes`;
  const users = userFilter(userIds, 'h');
  const range = [period.from, period.to];

  const byTypeRows = await db.all(`
    SELECT h.media_type, SUM(h.seconds) AS seconds, SUM(h.pages) AS pages,
           SUM(CASE WHEN h.estimated = 1 THEN h.seconds ELSE 0 END) AS est_seconds,
           COUNT(DISTINCT h.item_id) AS titles
    FROM play_hours h
    WHERE h.hour >= ? AND h.hour < ?${users.sql}
    GROUP BY h.media_type
  `, [...range, ...users.params]);

  const fUsers = userFilter(userIds, 'f');
  const finishRows = await db.all(`
    SELECT f.media_type, COUNT(*) AS finishes, COUNT(DISTINCT f.item_id) AS titles
    FROM play_finishes f
    WHERE f.finished_at >= ? AND f.finished_at < ?${fUsers.sql}
    GROUP BY f.media_type
  `, [...range, ...fUsers.params]);

  const byType = Object.fromEntries(MEDIA_TYPES.map((t) => [t, { seconds: 0, pages: 0, finishes: 0, titles: 0, finishedTitles: 0 }]));
  const totals = { seconds: 0, pages: 0, finishes: 0, plays: 0, titles: 0, estimatedSeconds: 0, ...Object.fromEntries(Object.entries(emptyCats()).map(([k]) => [`${k}Seconds`, 0])) };
  for (const r of byTypeRows) {
    const t = byType[r.media_type];
    if (!t) continue;
    t.seconds = Math.round(r.seconds || 0);
    t.pages = r.pages || 0;
    t.titles = r.titles || 0;
    totals.seconds += t.seconds;
    totals.pages += t.pages;
    totals.titles += t.titles;
    totals.estimatedSeconds += r.est_seconds || 0;
    totals[`${CATEGORY[r.media_type]}Seconds`] += t.seconds;
  }
  for (const r of finishRows) {
    const t = byType[r.media_type];
    if (!t) continue;
    t.finishes = r.finishes || 0;
    t.finishedTitles = r.titles || 0;
    if (PLAY_TYPES.has(r.media_type)) totals.plays += t.finishes;
    else totals.finishes += t.finishes;
  }
  totals.estimatedSeconds = Math.round(totals.estimatedSeconds);
  totals.estimatedShare = totals.seconds > 0 ? Math.round((totals.estimatedSeconds / totals.seconds) * 100) / 100 : 0;

  const activeUsers = await db.get(`
    SELECT COUNT(DISTINCT h.user_id) AS n FROM play_hours h
    WHERE h.hour >= ? AND h.hour < ?${users.sql}
  `, [...range, ...users.params]);

  const dayRows = await db.all(`
    SELECT date(h.hour, ?) AS day, h.media_type, SUM(h.seconds) AS seconds, SUM(h.pages) AS pages
    FROM play_hours h
    WHERE h.hour >= ? AND h.hour < ?${users.sql}
    GROUP BY day, h.media_type
  `, [shift, ...range, ...users.params]);

  const dayMap = new Map();
  const monthMap = new Map();
  for (const r of dayRows) {
    const cat = CATEGORY[r.media_type];
    if (!cat) continue;
    if (!dayMap.has(r.day)) dayMap.set(r.day, { date: r.day, seconds: 0, pages: 0, ...emptyCats() });
    const d = dayMap.get(r.day);
    d.seconds += r.seconds || 0;
    d.pages += r.pages || 0;
    d[cat] += r.seconds || 0;
    const m = r.day.slice(0, 7);
    if (!monthMap.has(m)) monthMap.set(m, { month: m, ...emptyCats(), pages: 0 });
    const mm = monthMap.get(m);
    mm[cat] += r.seconds || 0;
    mm.pages += r.pages || 0;
  }
  const days = [...dayMap.values()]
    .map((d) => ({ ...d, seconds: Math.round(d.seconds), watch: Math.round(d.watch), listen: Math.round(d.listen), read: Math.round(d.read) })).sort((a, b) => a.date.localeCompare(b.date));

  let months;
  if (period.kind === 'year') {
    months = Array.from({ length: 12 }, (_, i) => {
      const key = `${period.year}-${pad(i + 1)}`;
      return monthMap.get(key) || { month: key, ...emptyCats(), pages: 0 };
    });
  } else {
    months = [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month));
  }
  months = months.map((m) => ({ ...m, watch: Math.round(m.watch), listen: Math.round(m.listen), read: Math.round(m.read) }));

  const localNow = new Date(now.getTime() + tz * 60000).toISOString().slice(0, 10);
  const streak = streaks(days.filter((d) => d.seconds > 0 || d.pages > 0).map((d) => d.date), localNow);
  const biggestDay = days.reduce((best, d) => (!best || d.seconds > best.seconds ? d : best), null);

  const report = {
    period,
    tz,
    totals,
    byType,
    activeUsers: activeUsers?.n || 0,
    activeDays: days.length,
    months,
    streak,
    biggestDay: biggestDay && biggestDay.seconds > 0 ? { date: biggestDay.date, seconds: biggestDay.seconds } : null
  };
  if (!detail) return report;

  const clockRows = await db.all(`
    SELECT CAST(strftime('%w', h.hour, ?) AS INTEGER) AS weekday, CAST(strftime('%H', h.hour, ?) AS INTEGER) AS hr,
           SUM(h.seconds) AS seconds
    FROM play_hours h
    WHERE h.hour >= ? AND h.hour < ?${users.sql}
    GROUP BY weekday, hr
  `, [shift, shift, ...range, ...users.params]);
  const weekdays = Array(7).fill(0);
  const hours = Array(24).fill(0);
  for (const r of clockRows) {
    weekdays[r.weekday] += r.seconds || 0;
    hours[r.hr] += r.seconds || 0;
  }
  report.weekdays = weekdays.map(Math.round);
  report.hours = hours.map(Math.round);
  report.days = days;

  // Per-title figures, only for titles the viewer may know about.
  const itemRows = await db.all(`
    SELECT h.item_id, MAX(h.media_type) AS media_type, SUM(h.seconds) AS seconds, SUM(h.pages) AS pages,
           i.title, i.series, i.author, i.genres, i.extra_type, i.updated_at, i.album_id, i.artists,
           (SELECT COUNT(*) FROM play_finishes f WHERE f.item_id = h.item_id AND f.finished_at >= ? AND f.finished_at < ?${fUsers.sql}) AS finishes
    FROM play_hours h
    JOIN items i ON i.id = h.item_id
    WHERE h.hour >= ? AND h.hour < ?${users.sql}${titleFilter}
    GROUP BY h.item_id
  `, [...range, ...fUsers.params, ...range, ...users.params]);

  const allRows = itemRows.filter((r) => !r.extra_type).map((r) => ({ ...r, seconds: r.seconds || 0, pages: r.pages || 0 }));
  // Songs have their own section below; the title, genre and replay lists are about titles.
  const rows = allRows.filter((r) => !PLAY_TYPES.has(r.media_type));
  const songRows = allRows.filter((r) => r.media_type === 'music');
  const ofTypes = (types) => rows.filter((r) => types.includes(r.media_type));
  const byTitle = (r) => r.item_id;
  const titleName = (r) => r.title;
  const bySeries = (r) => r.series || `item:${r.item_id}`;
  const seriesName = (r) => r.series || r.title;

  report.top = {
    titles: rank(rows, byTitle, titleName, 10),
    movies: rank(ofTypes(['movie']), byTitle, titleName),
    shows: rank(ofTypes(['show', 'anime']), bySeries, seriesName),
    audiobooks: rank(ofTypes(['audiobook']), bySeries, seriesName),
    books: rank(ofTypes(['book']), bySeries, seriesName),
    manga: rank(ofTypes(['manga']), bySeries, seriesName),
    authors: rank(ofTypes(['audiobook', 'book', 'manga']), (r) => splitList(r.author).slice(0, 2), (r, key) => key),
    genres: rank(rows, (r) => splitList(r.genres).slice(0, 4).map((g) => g.toLowerCase()), (r, key) => splitList(r.genres).find((g) => g.toLowerCase() === key) || key, 8)
  };

  const replays = await db.all(`
    SELECT f.item_id, MAX(f.media_type) AS media_type, COUNT(*) AS finishes, i.title, i.updated_at
    FROM play_finishes f
    JOIN items i ON i.id = f.item_id
    WHERE f.finished_at >= ? AND f.finished_at < ?${fUsers.sql}${titleFilter} AND f.media_type != 'music'
    GROUP BY f.item_id
    HAVING COUNT(*) > 1
    ORDER BY finishes DESC, MAX(f.finished_at) DESC
    LIMIT 5
  `, [...range, ...fUsers.params]);
  report.replays = replays.map((r) => ({ itemId: r.item_id, updatedAt: r.updated_at || null, title: r.title, mediaType: r.media_type, finishes: r.finishes }));

  const first = await db.get(`
    SELECT h.item_id, h.media_type, h.hour, i.title, i.updated_at FROM play_hours h
    JOIN items i ON i.id = h.item_id
    WHERE h.hour >= ? AND h.hour < ?${users.sql}${titleFilter} AND i.extra_type IS NULL
    ORDER BY h.hour ASC LIMIT 1
  `, [...range, ...users.params]);
  report.first = first ? { itemId: first.item_id, updatedAt: first.updated_at || null, title: first.title, mediaType: first.media_type, at: first.hour } : null;

  report.music = musicSection(songRows, byType.music);
  return report;
}

// Recap's music: time and plays, how many songs, artists and albums, and the top of each.
// An artist is a track's own artist (the featured one too), so a compilation credits the
// people on it, not "Various Artists".
function musicSection(songRows, totals) {
  const artistsOf = (r) => {
    const names = splitList(r.artists);
    return (names.length ? names : splitList(r.author)).slice(0, 3);
  };
  const artistSet = new Set();
  const albumSet = new Set();
  for (const r of songRows) {
    for (const a of artistsOf(r)) artistSet.add(a.toLowerCase());
    if (r.album_id) albumSet.add(r.album_id);
  }
  // Music is ranked by plays (time only breaks ties): a long song isn't a favourite for being long.
  const byPlays = (list, limit) => list.sort((a, b) => b.finishes - a.finishes || b.seconds - a.seconds).slice(0, limit);
  const songs = byPlays(rank(songRows, (r) => r.item_id, (r) => r.title, Infinity), 10)
    .map((g) => {
      const r = songRows.find((x) => x.item_id === g.key);
      return { ...g, artist: r ? (artistsOf(r)[0] || null) : null, album: r?.series || null };
    });
  const albums = byPlays(rank(songRows.filter((r) => r.album_id), (r) => r.album_id, (r) => r.series || r.title, Infinity), 5)
    .map((g) => {
      const r = songRows.find((x) => x.album_id === g.key);
      return { ...g, albumId: g.key, artist: r?.author || null };
    });
  const artists = byPlays(rank(songRows, (r) => artistsOf(r).map((a) => a.toLowerCase()), (r, key) => artistsOf(r).find((a) => a.toLowerCase() === key) || key, Infinity), 5);
  const genres = rank(songRows, (r) => splitList(r.genres).slice(0, 4).map((g) => g.toLowerCase()), (r, key) => splitList(r.genres).find((g) => g.toLowerCase() === key) || key, 5);
  const mostPlayed = [...songRows].sort((a, b) => b.finishes - a.finishes || b.seconds - a.seconds)[0];
  return {
    seconds: totals?.seconds || 0,
    plays: totals?.finishes || 0,
    songs: songRows.length,
    artists: artistSet.size,
    albums: albumSet.size,
    mostPlayed: mostPlayed && mostPlayed.finishes > 1
      ? { itemId: mostPlayed.item_id, title: mostPlayed.title, artist: artistsOf(mostPlayed)[0] || null, plays: mostPlayed.finishes }
      : null,
    top: { songs, albums, artists, genres }
  };
}

// One row per account with play in the period: totals by category, pages and finishes.
export async function perUserRows(db, { period, userIds = null }) {
  const users = userFilter(userIds, 'h');
  const hours = await db.all(`
    SELECT h.user_id, h.media_type, SUM(h.seconds) AS seconds, SUM(h.pages) AS pages
    FROM play_hours h
    WHERE h.hour >= ? AND h.hour < ?${users.sql}
    GROUP BY h.user_id, h.media_type
  `, [period.from, period.to, ...users.params]);
  const fUsers = userFilter(userIds, 'f');
  const finishes = await db.all(`
    SELECT f.user_id, SUM(CASE WHEN f.media_type = 'music' THEN 0 ELSE 1 END) AS finishes,
           SUM(CASE WHEN f.media_type = 'music' THEN 1 ELSE 0 END) AS plays
    FROM play_finishes f
    WHERE f.finished_at >= ? AND f.finished_at < ?${fUsers.sql}
    GROUP BY f.user_id
  `, [period.from, period.to, ...fUsers.params]);

  const map = new Map();
  const row = (id) => {
    if (!map.has(id)) map.set(id, { userId: id, seconds: 0, watchSeconds: 0, listenSeconds: 0, readSeconds: 0, musicSeconds: 0, pages: 0, finishes: 0, plays: 0 });
    return map.get(id);
  };
  for (const r of hours) {
    const cat = CATEGORY[r.media_type];
    if (!cat) continue;
    const u = row(r.user_id);
    u[`${cat}Seconds`] += r.seconds || 0;
    if (r.media_type === 'music') u.musicSeconds += r.seconds || 0;
    u.seconds += r.seconds || 0;
    u.pages += r.pages || 0;
  }
  for (const r of finishes) Object.assign(row(r.user_id), { finishes: r.finishes || 0, plays: r.plays || 0 });
  if (map.size) {
    const ids = [...map.keys()];
    const names = await db.all(`SELECT id, username, avatar FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    for (const n of names) Object.assign(map.get(n.id), { username: n.username, hasAvatar: !!n.avatar });
  }
  return [...map.values()]
    .filter((u) => u.username)
    .map((u) => ({ ...u, seconds: Math.round(u.seconds), watchSeconds: Math.round(u.watchSeconds), listenSeconds: Math.round(u.listenSeconds), readSeconds: Math.round(u.readSeconds), musicSeconds: Math.round(u.musicSeconds) }))
    .sort((a, b) => b.seconds - a.seconds || b.pages - a.pages);
}

// Years (local) with any play, newest first.
export async function yearsWithPlay(db, { userIds = null, tz = 0 }) {
  const users = userFilter(userIds, 'h');
  const shift = `${tz >= 0 ? '+' : ''}${tz} minutes`;
  const rows = await db.all(`
    SELECT DISTINCT strftime('%Y', h.hour, ?) AS y FROM play_hours h WHERE 1${users.sql} ORDER BY y DESC
  `, [shift, ...users.params]);
  return rows.map((r) => Number(r.y)).filter(Number.isFinite);
}

// ─── Breakdown: the history as a table ─────────────────────────────────────────────────────

// Shows store an episode as volume = season + episode / 1000 (1.003 → S01E03).
function episodeCode(x) {
  if (!['show', 'anime'].includes(x.mediaType) || !(Number(x.volume) > 0)) return null;
  const v = Number(x.volume);
  const season = Math.floor(v);
  const episode = Math.round((v - season) * 1000);
  if (!episode) return null;
  return `S${pad(season)}E${pad(episode)}`;
}

// album and artist are for music: an album by its id, an artist by a track's own artists.
export const BREAKDOWN_GROUPS = ['title', 'series', 'author', 'genre', 'type', 'user', 'album', 'artist'];

// One row per title (or series, author, genre, media type, account) with time, pages,
// finishes, days played and first/last played. Titles gone from the library still count,
// under the name they had when finished (or "deleted"), unless titleFilter limits them.
//   group: one of BREAKDOWN_GROUPS; type: a media type or ''; q: search text
function trackArtists(x) {
  const names = splitList(x.artists);
  return names.length ? names : splitList(x.author);
}

export async function buildBreakdown(db, { userIds = null, period, tz = 0, titleFilter = '', group = 'title', type = '', q = '' }) {
  const shift = `${tz >= 0 ? '+' : ''}${tz} minutes`;
  const users = userFilter(userIds, 'h');
  const fUsers = userFilter(userIds, 'f');
  const range = [period.from, period.to];
  const typeSql = MEDIA_TYPES.includes(type) ? ' AND h.media_type = ?' : '';
  const fTypeSql = MEDIA_TYPES.includes(type) ? ' AND f.media_type = ?' : '';
  const typeParam = typeSql ? [type] : [];
  // With a title filter, only titles still in the library (and allowed) are listed.
  const join = titleFilter ? 'JOIN items i ON i.id = x.item_id' : 'LEFT JOIN items i ON i.id = x.item_id';

  const hours = await db.all(`
    SELECT x.*, i.title, i.series, i.author, i.genres, i.extra_type, i.volume, i.updated_at, i.album_id, i.artists FROM (
      SELECT h.user_id, h.item_id, MAX(h.media_type) AS media_type, SUM(h.seconds) AS seconds, SUM(h.pages) AS pages,
             MIN(h.hour) AS first_at, MAX(h.hour) AS last_at,
             GROUP_CONCAT(DISTINCT date(h.hour, ?)) AS days
      FROM play_hours h
      WHERE h.hour >= ? AND h.hour < ?${users.sql}${typeSql}
      GROUP BY h.user_id, h.item_id
    ) x ${join}
    WHERE 1${titleFilter}
  `, [shift, ...range, ...users.params, ...typeParam]);

  const finishes = await db.all(`
    SELECT x.*, i.title, i.series, i.author, i.genres, i.extra_type, i.volume, i.updated_at, i.album_id, i.artists FROM (
      SELECT f.user_id, f.item_id, MAX(f.media_type) AS media_type, COUNT(*) AS finishes,
             MAX(f.item_title) AS snapshot_title, MIN(f.finished_at) AS first_at, MAX(f.finished_at) AS last_at
      FROM play_finishes f
      WHERE f.finished_at >= ? AND f.finished_at < ?${fUsers.sql}${fTypeSql}
      GROUP BY f.user_id, f.item_id
    ) x ${join}
    WHERE 1${titleFilter}
  `, [...range, ...fUsers.params, ...typeParam]);

  // Merge into one record per (user, title).
  const recs = new Map();
  const rec = (r) => {
    const k = `${r.user_id}|${r.item_id}`;
    if (!recs.has(k)) {
      recs.set(k, {
        userId: r.user_id, itemId: r.item_id, mediaType: r.media_type, title: r.title || r.snapshot_title || null,
        series: r.series, author: r.author, genres: r.genres, extra: !!r.extra_type, inLibrary: r.title != null, volume: r.volume, updatedAt: r.updated_at || null,
        albumId: r.album_id || null, artists: r.artists || null,
        seconds: 0, pages: 0, finishes: 0, days: new Set(), firstAt: null, lastAt: null
      });
    }
    const x = recs.get(k);
    if (!x.title && (r.title || r.snapshot_title)) x.title = r.title || r.snapshot_title;
    if (r.first_at && (!x.firstAt || r.first_at < x.firstAt)) x.firstAt = r.first_at;
    if (r.last_at && (!x.lastAt || r.last_at > x.lastAt)) x.lastAt = r.last_at;
    return x;
  };
  for (const r of hours) {
    const x = rec(r);
    x.seconds += r.seconds || 0;
    x.pages += r.pages || 0;
    for (const d of String(r.days || '').split(',').filter(Boolean)) x.days.add(d);
  }
  for (const r of finishes) rec(r).finishes += r.finishes || 0;

  let list = [...recs.values()].filter((x) => !x.extra);
  const needle = String(q || '').trim().toLowerCase().slice(0, 100);
  if (needle) {
    list = list.filter((x) => [x.title, x.series, x.author].some((v) => v && String(v).toLowerCase().includes(needle)));
  }

  let names = new Map();
  if (group === 'user' && list.length) {
    const ids = [...new Set(list.map((x) => x.userId))];
    const rows = await db.all(`SELECT id, username FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    names = new Map(rows.map((r) => [r.id, r.username]));
  }

  const keysOf = (x) => {
    switch (group) {
      case 'series': return [x.series ? `s:${x.series}` : `i:${x.itemId}`];
      case 'author': return splitList(x.author).map((a) => `a:${a.toLowerCase()}`);
      case 'genre': return splitList(x.genres).map((g) => `g:${g.toLowerCase()}`);
      case 'type': return [`t:${x.mediaType}`];
      case 'user': return [`u:${x.userId}`];
      case 'album': return x.albumId ? [`al:${x.albumId}`] : (x.series ? [`s:${x.series}`] : []);
      case 'artist': return trackArtists(x).map((a) => `ar:${a.toLowerCase()}`);
      default: return [`i:${x.itemId}`];
    }
  };
  const labelOf = (x, key) => {
    switch (group) {
      case 'series': return x.series || x.title;
      case 'author': return splitList(x.author).find((a) => `a:${a.toLowerCase()}` === key);
      case 'genre': return splitList(x.genres).find((g) => `g:${g.toLowerCase()}` === key);
      case 'type': return x.mediaType;
      case 'user': return names.get(x.userId) || null;
      case 'album': return x.series || x.title;
      case 'artist': return trackArtists(x).find((a) => `ar:${a.toLowerCase()}` === key);
      default: return x.title;
    }
  };

  const groups = new Map();
  for (const x of list) {
    for (const key of keysOf(x)) {
      if (!groups.has(key)) {
        groups.set(key, {
          key, name: labelOf(x, key), itemId: group === 'title' ? x.itemId : null, mediaTypes: new Set(),
          episode: group === 'title' ? episodeCode(x) : null,
          inLibrary: x.inLibrary, seconds: 0, pages: 0, finishes: 0, days: new Set(), titles: new Set(),
          people: new Set(), firstAt: null, lastAt: null, best: -1
        });
      }
      const g = groups.get(key);
      g.mediaTypes.add(x.mediaType);
      g.seconds += x.seconds;
      g.pages += x.pages;
      g.finishes += x.finishes;
      for (const d of x.days) g.days.add(d);
      g.titles.add(x.itemId);
      g.people.add(x.userId);
      if (x.firstAt && (!g.firstAt || x.firstAt < g.firstAt)) g.firstAt = x.firstAt;
      if (x.lastAt && (!g.lastAt || x.lastAt > g.lastAt)) g.lastAt = x.lastAt;
      // A group's cover is its most-played title still in the library.
      if (x.inLibrary && x.seconds > g.best) { g.best = x.seconds; g.coverId = x.itemId; g.coverUpdatedAt = x.updatedAt; }
    }
  }

  const rows = [...groups.values()].filter((g) => g.name).map((g) => ({
    key: g.key,
    name: g.name,
    itemId: g.itemId,
    episode: g.episode,
    coverId: g.coverId || null,
    coverUpdatedAt: g.coverUpdatedAt || null,
    inLibrary: g.inLibrary,
    mediaTypes: [...g.mediaTypes],
    seconds: Math.round(g.seconds),
    pages: g.pages,
    finishes: g.finishes,
    days: g.days.size,
    titles: g.titles.size,
    people: g.people.size,
    firstAt: g.firstAt,
    lastAt: g.lastAt
  }));
  return rows;
}
