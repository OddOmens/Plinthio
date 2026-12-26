// Plinthio's own collections (config/featuredCollections.js): which are on, which are in
// season, and each one's titles for an account — the ones the server has, and the rest as
// suggestions to request.
//
// Titles are looked up on TMDB once and kept in featured_titles, refreshed after a month. A
// lookup that fails keeps the copy already there, so a TMDB outage never empties a row.

import { FEATURED_COLLECTIONS } from '../config/featuredCollections.js';
import { fetchTmdbSummary, findTmdbTitle, getTmdbApiKey } from './externalMetadata.js';
import { latestRequestStatuses } from './listMatching.js';
import { accessSql } from './visibility.js';
import { getSetting, setSetting } from './settings.js';
import { logger } from './logger.js';
import { oneLine } from '../utils/oneLine.js';

const SETTINGS_KEY = 'featured_collections';
const FRESH_DAYS = 30;
// A title TMDB couldn't find is tried again after a day, not on every page load.
const RETRY_MISSES_DAYS = 1;
const LOOKUPS_AT_ONCE = 4;
const inFlight = new Map();

const byId = new Map(FEATURED_COLLECTIONS.map((c) => [c.id, c]));
export const featuredDefinition = (id) => byId.get(id) || null;

// ─── Settings ───────────────────────────────────────────────────────────────
// enabled: the feature at all. suggestions: titles the server doesn't have are shown (to
// request); off, only owned ones are. off: collection ids an admin switched off.
const DEFAULTS = { enabled: true, suggestions: true, off: [] };

export async function getFeaturedSettings(db) {
  let stored = {};
  try {
    stored = JSON.parse(await getSetting(db, SETTINGS_KEY) || '{}') || {};
  } catch (e) {
    stored = {};
  }
  return {
    enabled: typeof stored.enabled === 'boolean' ? stored.enabled : DEFAULTS.enabled,
    suggestions: typeof stored.suggestions === 'boolean' ? stored.suggestions : DEFAULTS.suggestions,
    off: Array.isArray(stored.off) ? stored.off.filter((id) => byId.has(id)) : []
  };
}

export async function saveFeaturedSettings(db, patch) {
  const current = await getFeaturedSettings(db);
  const next = { ...current };
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (typeof patch.suggestions === 'boolean') next.suggestions = patch.suggestions;
  if (Array.isArray(patch.off)) next.off = [...new Set(patch.off.filter((id) => byId.has(id)))];
  await setSetting(db, SETTINGS_KEY, JSON.stringify(next));
  return next;
}

// ─── Seasons ────────────────────────────────────────────────────────────────
const monthDay = ([m, d]) => m * 100 + d;

// Whether `date` falls in the season; a season like Dec 26 – Jan 2 runs over New Year.
export function inSeason(def, date = new Date()) {
  if (!def.season) return false;
  const today = (date.getMonth() + 1) * 100 + date.getDate();
  const from = monthDay(def.season.from);
  const to = monthDay(def.season.to);
  return from <= to ? today >= from && today <= to : today >= from || today <= to;
}

// The season as ISO dates for this year's (or the coming) run, for "Back on 15 Nov".
function seasonWindow(def, date = new Date()) {
  if (!def.season) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (year, [m, d]) => `${year}-${pad(m)}-${pad(d)}`;
  const year = date.getFullYear();
  const wraps = monthDay(def.season.from) > monthDay(def.season.to);
  const today = (date.getMonth() + 1) * 100 + date.getDate();
  // In a wrapping season's January part, it started last year.
  const startYear = wraps && today <= monthDay(def.season.to) ? year - 1 : year;
  let start = iso(startYear, def.season.from);
  let end = iso(wraps ? startYear + 1 : startYear, def.season.to);
  // Over for this year: the next run.
  if (!inSeason(def, date) && end < iso(year, [date.getMonth() + 1, date.getDate()])) {
    start = iso(startYear + 1, def.season.from);
    end = iso(wraps ? startYear + 2 : startYear + 1, def.season.to);
  }
  return { start, end };
}

// ─── TMDB lookups ───────────────────────────────────────────────────────────
async function lookup(kind, title, year, tmdbId) {
  const mediaType = kind === 'show' ? 'show' : 'movie';
  const found = tmdbId ? await fetchTmdbSummary(tmdbId, mediaType) : await findTmdbTitle(mediaType, title, year);
  if (!found) return null;
  return {
    tmdb_id: String(found.externalId),
    title: found.title || title,
    release_date: found.releaseDate || null,
    overview: found.overview || null,
    poster_url: found.coverUrl || null
  };
}

async function runLimited(tasks, limit) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const task = tasks[next++];
      await task();
    }
  });
  await Promise.all(workers);
}

// The collection's rows, looked up where missing or old. Never throws.
async function loadTitles(db, def) {
  const rows = await db.all('SELECT * FROM featured_titles WHERE collection_id = ?', [def.id]);
  const byKey = new Map(rows.map((r) => [r.position, r]));
  const now = Date.now();
  const stale = (row) => {
    if (!row) return true;
    const age = (now - Date.parse(`${row.resolved_at}Z`)) / 86400000;
    return row.tmdb_id ? age > FRESH_DAYS : age > RETRY_MISSES_DAYS;
  };
  const todo = def.titles.map((t, position) => ({ t, position })).filter(({ t, position }) => {
    const row = byKey.get(position);
    // A definition edited since (another title at this place) is looked up again.
    const changed = row && (row.query_title !== t[1] || row.query_year !== t[2] || row.kind !== t[0] ||
      (t[3] && row.tmdb_id !== String(t[3])));
    return changed || stale(row);
  });

  if (todo.length && await getTmdbApiKey()) {
    const key = def.id;
    if (!inFlight.has(key)) {
      inFlight.set(key, (async () => {
        let failures = 0;
        await runLimited(todo.map(({ t, position }) => async () => {
          const [kind, title, year, tmdbId] = t;
          let found;
          try {
            found = await lookup(kind, title, year, tmdbId);
          } catch (err) {
            failures++;
            // Keep what's there; try again next time.
            if (byKey.get(position)?.query_title === title) return;
            found = null;
          }
          await db.run(
            `INSERT INTO featured_titles (collection_id, position, kind, query_title, query_year, tmdb_id, title, release_date, overview, poster_url, resolved_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(collection_id, position) DO UPDATE SET
               kind = excluded.kind, query_title = excluded.query_title, query_year = excluded.query_year,
               tmdb_id = excluded.tmdb_id, title = excluded.title, release_date = excluded.release_date,
               overview = excluded.overview, poster_url = excluded.poster_url, resolved_at = CURRENT_TIMESTAMP`,
            [def.id, position, kind, title, year, found?.tmdb_id || null, found?.title || title,
              found?.release_date || null, found?.overview || null, found?.poster_url || null]
          );
        }), LOOKUPS_AT_ONCE);
        if (failures) logger.warn('metadata', `${failures} title(s) in the "${def.id}" collection could not be looked up on TMDB; trying again later`);
      })().catch((err) => {
        logger.warn('metadata', `The "${def.id}" collection could not be looked up: ${oneLine(err.message)}`);
      }).finally(() => inFlight.delete(key)));
    }
    await inFlight.get(key);
  }

  const fresh = await db.all('SELECT * FROM featured_titles WHERE collection_id = ? AND position < ? ORDER BY position', [def.id, def.titles.length]);
  // Rows for titles TMDB has never found have nothing to show.
  return fresh.filter((r) => r.tmdb_id && r.query_title === def.titles[r.position]?.[1]);
}

// Kids Mode and content limits: only titles the account may already see, never suggestions
// (TMDB's search results carry no rating to check them by).
function restricted(user) {
  if (!user || user.role === 'admin') return false;
  return user.kids_mode === 1 || user.kids_mode === true || !!user.max_age_rating;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const year = (d) => (d || '').slice(0, 4);

// Library titles for these rows: films by TMDB id, then title + year; shows by TMDB id, then
// series name. Returns Map(position → item). A copy on the server beats an offloaded one.
async function ownedFor(db, user, rows) {
  const owned = new Map();
  if (!rows.length) return owned;
  const visible = `AND i.extra_type IS NULL AND NOT EXISTS (
      SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
    )${accessSql(user, 'i', { includeOffloaded: true })}`;
  const better = (a, b) => !b || (!!b.offloaded_at && !a.offloaded_at);

  const films = rows.filter((r) => r.kind === 'movie');
  if (films.length) {
    const ids = films.map((r) => r.tmdb_id);
    const titles = [...new Set(films.map((r) => r.title.toLowerCase()))];
    const found = await db.all(
      `SELECT i.id, i.title, i.release_date, i.tmdb_id, i.library_id, i.media_type, i.cover_path, i.updated_at, i.offloaded_at,
         COALESCE(p.is_finished, 0) AS is_finished
       FROM items i LEFT JOIN user_progress p ON p.item_id = i.id AND p.user_id = ?
       WHERE i.media_type = 'movie' AND (i.tmdb_id IN (${ids.map(() => '?').join(', ')}) OR LOWER(i.title) IN (${titles.map(() => '?').join(', ')}))
       ${visible}`,
      [user.id, ...ids, ...titles, user.id]
    );
    for (const r of films) {
      for (const it of found) {
        const same = (it.tmdb_id && it.tmdb_id === r.tmdb_id) ||
          (!it.tmdb_id && norm(it.title) === norm(r.title) && (!it.release_date || year(it.release_date) === year(r.release_date)));
        if (same && better(it, owned.get(r.position))) owned.set(r.position, it);
      }
    }
  }

  const shows = rows.filter((r) => r.kind === 'show');
  if (shows.length) {
    const ids = shows.map((r) => r.tmdb_id);
    const names = [...new Set(shows.map((r) => r.title.toLowerCase()))];
    // One row per show: its first episode stands for it.
    const found = await db.all(
      `SELECT i.id, i.series, i.title, i.tmdb_id, i.library_id, i.media_type, i.offloaded_at, MIN(i.volume) AS volume,
         SUM(CASE WHEN i.offloaded_at IS NULL THEN 1 ELSE 0 END) AS on_server
       FROM items i
       WHERE i.media_type IN ('show', 'anime') AND i.series IS NOT NULL
         AND (i.tmdb_id IN (${ids.map(() => '?').join(', ')}) OR LOWER(i.series) IN (${names.map(() => '?').join(', ')}))
       ${visible}
       GROUP BY i.library_id, i.series, i.tmdb_id`,
      [...ids, ...names, user.id]
    );
    for (const r of shows) {
      for (const it of found) {
        const same = (it.tmdb_id && it.tmdb_id === r.tmdb_id) || (!it.tmdb_id && norm(it.series) === norm(r.title));
        // A show is offloaded when none of its episodes is still on the server.
        const show = { ...it, offloaded_at: it.on_server ? null : it.offloaded_at };
        if (same && better(show, owned.get(r.position))) owned.set(r.position, show);
      }
    }
  }
  return owned;
}

function entryFor(def, row, item, status) {
  const base = {
    position: row.position,
    kind: row.kind,
    tmdbId: row.tmdb_id,
    title: row.title,
    releaseDate: row.release_date,
    overview: row.overview,
    posterUrl: row.poster_url
  };
  if (item) {
    return {
      ...base,
      item: {
        id: item.id,
        title: item.title,
        series: item.series || null,
        library_id: item.library_id,
        media_type: item.media_type,
        cover_path: item.cover_path || null,
        updated_at: item.updated_at || null,
        offloaded_at: item.offloaded_at || null,
        is_finished: !!item.is_finished
      }
    };
  }
  return { ...base, item: null, requestStatus: status || null };
}

// One collection for this account. `limit` caps the entries (Home's row); owned first, then
// suggestions, each in the list's own order.
export async function featuredCollectionFor(db, user, def, { limit = null, settings = null } = {}) {
  const config = settings || await getFeaturedSettings(db);
  const rows = await loadTitles(db, def);
  const owned = await ownedFor(db, user, rows);
  const showSuggestions = config.suggestions && !restricted(user);
  const missing = rows.filter((r) => !owned.has(r.position));
  const statuses = showSuggestions
    ? await latestRequestStatuses(db, missing.map((r) => ({ source: 'tmdb', external_id: r.tmdb_id })))
    : new Map();

  const mine = rows.filter((r) => owned.has(r.position)).map((r) => entryFor(def, r, owned.get(r.position)));
  const suggestions = showSuggestions
    ? missing.map((r) => entryFor(def, r, null, statuses.get(`tmdb:${r.tmdb_id}`)))
    : [];
  const entries = [...mine, ...suggestions];
  return {
    id: def.id,
    icon: def.icon,
    seasonal: !!def.season,
    inSeason: inSeason(def),
    season: seasonWindow(def),
    ownedCount: mine.length,
    suggestionCount: suggestions.length,
    entries: limit ? entries.slice(0, limit) : entries
  };
}

// Every collection that's on, for the Collections page: counts and a few covers.
export async function featuredIndexFor(db, user) {
  const settings = await getFeaturedSettings(db);
  if (!settings.enabled) return { enabled: false, collections: [] };
  const out = [];
  for (const def of FEATURED_COLLECTIONS) {
    if (settings.off.includes(def.id)) continue;
    const collection = await featuredCollectionFor(db, user, def, { settings });
    if (!collection.entries.length) continue;
    out.push({ ...collection, entries: collection.entries.slice(0, 4) });
  }
  // In season first, then the rest in their own order.
  out.sort((a, b) => b.inSeason - a.inSeason);
  return { enabled: true, collections: out };
}

// The collections in season now, for Home.
export async function featuredHomeFor(db, user, { limit = 20 } = {}) {
  const settings = await getFeaturedSettings(db);
  if (!settings.enabled) return [];
  const out = [];
  for (const def of FEATURED_COLLECTIONS) {
    if (settings.off.includes(def.id) || !inSeason(def)) continue;
    const collection = await featuredCollectionFor(db, user, def, { limit, settings });
    if (collection.entries.length) out.push(collection);
  }
  return out;
}
