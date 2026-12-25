// Play history behind Recap and stats (routes/stats.js, services/statsReport.js).
//
// user_progress holds only the latest position. Every writer of it (players, readers,
// KOReader, Mihon, the mark buttons) takes a snapshot first and calls recordProgressChanges
// after, and the forward step between the two is added to play_hours:
//   - audio/video: the position gain, divided by playback speed, so it's time spent. A gain
//     bigger than the wall time since the last save allows is a seek and isn't counted.
//   - reading: pages turned, plus the time since the last save (capped, so a reader left
//     open overnight isn't counted as a night of reading).
// Finishing a title (not-finished → finished) adds a play_finishes row, so a rewatch counts
// again. This module never imports config/database.js (that module imports this one).

import { VIDEO_MEDIA_TYPES } from '../config/mediaTypes.js';

export const WATCH_TYPES = VIDEO_MEDIA_TYPES;
// Music counts as listening; its plays come from routes/music.js, not user_progress.
export const LISTEN_TYPES = ['audiobook', 'podcast', 'music'];
export const READ_TYPES = ['book', 'manga'];
const TIMED = new Set([...WATCH_TYPES, ...LISTEN_TYPES]);

// Players save about every 15 seconds; anything this long after the last save is a new
// sitting, so only this much of the gap can count.
const MAX_GAP_SECONDS = 10 * 60;
// A step this small always counts (queued offline saves arrive back to back).
const FREE_STEP_SECONDS = 20;
// First save on a title with no earlier row.
const FIRST_STEP_SECONDS = 120;
// Reading: the most time one page-turn save can add, and per-page guesses for syncs that
// report pages but no time (KOReader, Mihon).
const MAX_READ_GAP_SECONDS = 5 * 60;
const SECONDS_PER_PAGE = { manga: 15, book: 90 };
// A book with no known page count: pages a 1% step stands for, for the time guess only.
const PAGES_PER_PERCENT_GUESS = 3;
const MAX_PAGES_PER_STEP = 400;
const FIRST_STEP_PAGES = 30;

export function hourKey(ms = Date.now()) {
  return `${new Date(ms).toISOString().slice(0, 13).replace('T', ' ')}:00:00`;
}

// SQLite CURRENT_TIMESTAMP is UTC without a marker.
export function parseSqlTime(value) {
  if (!value) return NaN;
  const s = String(value);
  return new Date(s.includes('T') || s.endsWith('Z') ? s : `${s.replace(' ', 'T')}Z`).getTime();
}

const PROGRESS_COLS = 'item_id, "current_time", duration, current_page, total_pages, progress_percent, is_finished, playback_rate, updated_at';

async function progressRows(db, userId, itemIds) {
  const map = new Map();
  const ids = [...new Set(itemIds)].filter(Boolean);
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = await db.all(
      `SELECT ${PROGRESS_COLS} FROM user_progress WHERE user_id = ? AND item_id IN (${chunk.map(() => '?').join(',')})`,
      [userId, ...chunk]
    );
    for (const r of rows) map.set(r.item_id, r);
  }
  return map;
}

// Call before writing user_progress. Returns what recordProgressChanges needs.
export async function snapshotProgress(db, userId, itemIds) {
  const ids = Array.isArray(itemIds) ? itemIds : [itemIds];
  return { userId, ids, before: await progressRows(db, userId, ids), at: Date.now() };
}

async function addHour(db, userId, itemId, mediaType, seconds, pages, hour, estimated = 0) {
  const s = Math.max(0, Number(seconds) || 0);
  const p = Math.max(0, Math.round(Number(pages) || 0));
  if (s <= 0 && p <= 0) return;
  await db.run(`
    INSERT INTO play_hours (user_id, item_id, hour, media_type, seconds, pages, estimated)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, item_id, hour, estimated) DO UPDATE SET
      seconds = play_hours.seconds + excluded.seconds,
      pages = play_hours.pages + excluded.pages
  `, [userId, itemId, hour, mediaType, s, p, estimated]);
}

async function addFinish(db, userId, item, at, estimated = 0) {
  await db.run(
    `INSERT INTO play_finishes (user_id, item_id, media_type, item_title, finished_at, estimated)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, item.id, item.media_type, item.title || null, at, estimated]
  );
}

// The step one save made. Pure, so tests can drive it directly.
//   prev/next: user_progress rows (prev may be null); item: { media_type, total_pages }
//   elapsed: seconds since prev was saved (null without prev); source: see below
//   span: for a save made offline and sent later, the seconds between the first and last
//         offline save (only the last is kept), so the whole stretch can count; else null
export function measureStep(prev, next, item, elapsed, source = 'player', span = null) {
  const type = item.media_type;
  const out = { seconds: 0, pages: 0, finished: false };

  const wasFinished = prev?.is_finished === 1;
  if (next.is_finished === 1 && !wasFinished) {
    // A mark button only counts when the title was at least half done (finishing the last
    // few minutes); marking a back catalogue read isn't play.
    out.finished = source !== 'manual' || donePercent(prev) >= 50;
  }
  if (source === 'manual' || source === 'finish-only') return out;

  const gap = elapsed == null ? null : Math.max(0, elapsed);

  if (TIMED.has(type)) {
    const gain = (Number(next.current_time) || 0) - (Number(prev?.current_time) || 0);
    if (gain <= 0) return out;
    const rate = LISTEN_TYPES.includes(type) ? (Number(next.playback_rate) || 1) : 1;
    const fastest = Math.max(1, rate, LISTEN_TYPES.includes(type) ? Number(prev?.playback_rate) || 1 : 1);
    const extra = span == null ? 0 : span;
    const allowed = gap == null
      ? (FIRST_STEP_SECONDS + extra) * fastest
      : Math.max(FREE_STEP_SECONDS * fastest, Math.min(gap, MAX_GAP_SECONDS + extra) * fastest + 5);
    if (gain <= allowed) out.seconds = gain / rate;
    return out;
  }

  if (!READ_TYPES.includes(type)) return out;

  const realTotal = Number(item.total_pages) || 0;
  const pctGain = (Number(next.progress_percent) || 0) - (Number(prev?.progress_percent) || 0);
  let pages = 0;
  let pageEquivalent = 0;
  if (realTotal > 0 && Number(next.total_pages) === realTotal) {
    pages = (Number(next.current_page) || 0) - (Number(prev?.current_page) || 0);
    pageEquivalent = pages;
  } else if (pctGain > 0) {
    // EPUBs save a percentage as the page (out of 100); KOReader EPUBs send only a percentage.
    pages = realTotal > 0 ? Math.round((pctGain / 100) * realTotal) : 0;
    pageEquivalent = realTotal > 0 ? pages : pctGain * PAGES_PER_PERCENT_GUESS;
  }
  if (pages < 0) pages = 0;
  if (pageEquivalent <= 0) return out;

  const perPage = SECONDS_PER_PAGE[type] || 60;
  if (source === 'sync') {
    // KOReader / Mihon: no time comes with the sync, so it's guessed from pages, never more
    // than the time since the last sync.
    const cap = gap == null ? pageEquivalent * perPage : Math.min(gap, pageEquivalent * perPage);
    if (pages > MAX_PAGES_PER_STEP) return out;
    out.pages = pages;
    out.seconds = cap;
    return out;
  }

  if (gap == null && span == null && pageEquivalent > FIRST_STEP_PAGES) return out;
  if (pages > MAX_PAGES_PER_STEP) return out;
  // The readers save on every page turn, so a big step in a few seconds is a jump.
  if (gap != null && pageEquivalent > gap + 5) return out;
  out.pages = pages;
  const readCap = MAX_READ_GAP_SECONDS + (span || 0);
  out.seconds = gap == null ? Math.min(pageEquivalent * perPage, readCap) : Math.min(gap, readCap);
  return out;
}

// How far through a title a progress row was, from its percent or, for audio and video, its
// position (older audio saves left the percent at 0).
function donePercent(row) {
  if (!row) return 0;
  const pct = Number(row.progress_percent) || 0;
  const dur = Number(row.duration) || 0;
  const byTime = dur > 0 ? ((Number(row.current_time) || 0) / dur) * 100 : 0;
  return Math.max(pct, byTime);
}

// Spreads an amount over the UTC hours between two times by how much of each hour falls
// inside, so an evening listened offline lands in the evening, not when it was sent.
function spreadHours(fromMs, toMs, seconds, pages) {
  if (!(toMs > fromMs)) return [{ hour: hourKey(toMs), seconds, pages }];
  const out = [];
  const total = toMs - fromMs;
  let t = fromMs;
  let pagesLeft = Math.round(pages);
  while (t < toMs) {
    const hourEnd = Math.min(toMs, Math.floor(t / 3600000) * 3600000 + 3600000);
    const share = (hourEnd - t) / total;
    const last = hourEnd >= toMs;
    const p = last ? pagesLeft : Math.min(pagesLeft, Math.round(pages * share));
    pagesLeft -= p;
    out.push({ hour: hourKey(t), seconds: seconds * share, pages: p });
    t = hourEnd;
  }
  return out;
}

// source: 'player' (the apps' own players and readers), 'sync' (KOReader, Mihon),
// 'manual' (mark finished / unread buttons), 'finish-only' (a sync that marks a long run
// read: finishes count, pages and time don't). Never throws: stats must not break saving.
//   played: { from, to } (ms) for a save made offline and sent later: when it was played.
export async function recordProgressChanges(db, snapshot, { source = 'player', played = null } = {}) {
  try {
    const { userId, ids, before, at } = snapshot;
    if (!ids.length) return;
    const after = await progressRows(db, userId, ids);
    const items = new Map();
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = await db.all(
        `SELECT id, title, media_type, total_pages FROM items WHERE id IN (${chunk.map(() => '?').join(',')})`,
        chunk
      );
      for (const r of rows) items.set(r.id, r);
    }
    const hour = hourKey(at);
    const endAt = played ? played.to : at;
    const nowSql = new Date(endAt).toISOString().slice(0, 19).replace('T', ' ');
    for (const id of new Set(ids)) {
      const item = items.get(id);
      const next = after.get(id);
      if (!item || !next) continue;
      const prev = before.get(id) || null;
      const prevAt = prev ? parseSqlTime(prev.updated_at) : NaN;
      const span = played ? (played.to - played.from) / 1000 : null;
      let elapsed = Number.isFinite(prevAt) ? Math.max(0, endAt - prevAt) / 1000 : null;
      // Another device may have saved since; the offline stretch itself still took its time.
      if (played && elapsed != null) elapsed = Math.max(elapsed, span);
      const step = measureStep(prev, next, item, elapsed, source, span);
      if (played && (step.seconds > 0 || step.pages > 0)) {
        // The play ran up to the last offline save, from (at the earliest) the first one or
        // the save before going offline, whichever is later.
        const startAt = Math.max(Number.isFinite(prevAt) && prevAt < played.from ? prevAt : -Infinity, played.to - step.seconds * 1000, played.from - 60000);
        for (const h of spreadHours(Math.min(startAt, played.to), played.to, step.seconds, step.pages)) {
          await addHour(db, userId, id, item.media_type, h.seconds, h.pages, h.hour);
        }
      } else {
        await addHour(db, userId, id, item.media_type, step.seconds, step.pages, hour);
      }
      if (step.finished) await addFinish(db, userId, item, nowSql);
    }
  } catch (err) {
    console.warn(`Play history not recorded: ${err.message}`);
  }
}

// Music (routes/music.js): listening time from a play's position steps, put in the hour it was
// heard, and a play_finishes row when a play reaches the scrobble rule, so a song's plays are
// its finishes in Recap and the history table.
export async function recordListenSeconds(db, userId, item, seconds, atMs = Date.now()) {
  if (!(seconds > 0)) return;
  await addHour(db, userId, item.id, item.media_type, seconds, 0, hourKey(atMs));
}

export async function recordPlay(db, userId, item, atMs = Date.now()) {
  const at = new Date(atMs).toISOString().slice(0, 19).replace('T', ' ');
  await addFinish(db, userId, item, at);
}

// One time, when the tables are new: rebuild an estimate from what older versions kept.
// Each title's amount comes from its saved position (or the whole runtime / page count if
// finished), spread over its viewing sessions by their length, or put at the last save
// when it has none. A title finished with no session at all (e.g. marked read) gets its
// finish but no time, so a marked back catalogue doesn't become hours of play.
export async function backfillPlayHistory(db) {
  const done = await db.get("SELECT value FROM settings WHERE key = 'play_history_backfill'");
  if (done) return;
  const existing = await db.get('SELECT 1 FROM play_hours LIMIT 1');
  const existingFinish = await db.get('SELECT 1 FROM play_finishes LIMIT 1');
  if (existing || existingFinish) {
    await db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('play_history_backfill', 'skipped')");
    return;
  }

  const rows = await db.all(`
    SELECT p.user_id, p.item_id, p."current_time" AS current_time, p.current_page, p.total_pages AS p_total,
           p.progress_percent, p.is_finished, p.updated_at,
           i.id, i.title, i.media_type, i.duration, i.total_pages
    FROM user_progress p
    JOIN items i ON i.id = p.item_id
    JOIN users u ON u.id = p.user_id
    WHERE p.is_finished = 1 OR p.progress_percent > 0 OR p."current_time" > 0 OR p.current_page > 0
  `);
  const sessions = await db.all(`
    SELECT user_id, item_id, started_at, duration_seconds FROM view_sessions
    WHERE duration_seconds > 0
  `);
  const byKey = new Map();
  for (const s of sessions) {
    const k = `${s.user_id}|${s.item_id}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(s);
  }

  let titles = 0;
  await db.run('BEGIN TRANSACTION');
  try {
    for (const r of rows) {
      const type = r.media_type;
      const finished = r.is_finished === 1;
      let seconds = 0;
      let pages = 0;
      if (TIMED.has(type)) {
        seconds = finished ? Number(r.duration) || Number(r.current_time) || 0 : Number(r.current_time) || 0;
      } else if (READ_TYPES.includes(type)) {
        const total = Number(r.total_pages) || 0;
        const pct = finished ? 100 : Number(r.progress_percent) || 0;
        if (total > 0) pages = finished ? total : (Number(r.p_total) === total ? Number(r.current_page) || 0 : Math.round(pct / 100 * total));
        const equivalent = total > 0 ? pages : pct * PAGES_PER_PERCENT_GUESS;
        seconds = equivalent * (SECONDS_PER_PAGE[type] || 60);
      }

      const own = byKey.get(`${r.user_id}|${r.item_id}`) || [];
      if (own.length) {
        const wall = own.reduce((a, s) => a + s.duration_seconds, 0);
        for (const s of own) {
          const share = s.duration_seconds / wall;
          const t = parseSqlTime(s.started_at);
          if (!Number.isFinite(t)) continue;
          // Never more than the session lasted (its wall time includes pauses, so it's a ceiling).
          const secs = Math.min(seconds * share, s.duration_seconds);
          await addHour(db, r.user_id, r.item_id, type, secs, pages * share, hourKey(t), 1);
        }
      } else if (!finished) {
        const t = parseSqlTime(r.updated_at);
        if (Number.isFinite(t)) await addHour(db, r.user_id, r.item_id, type, seconds, pages, hourKey(t), 1);
      }
      if (finished) await addFinish(db, r.user_id, r, r.updated_at, 1);
      titles++;
    }
    await db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('play_history_backfill', ?)", [new Date().toISOString()]);
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    console.warn(`Play history estimate from older data failed (will retry next start): ${err.message}`);
    return;
  }
  if (titles) console.log(`Estimated play history for ${titles} title(s) from older progress and viewing sessions.`);
}
