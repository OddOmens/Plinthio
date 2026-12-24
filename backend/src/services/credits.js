import { getDb } from '../config/database.js';
import { fetchTmdbDetails, findTmdbId, findTmdbIdByExternalId, getTmdbApiKey } from './externalMetadata.js';
import { cleanSearchTitle, parseMediaTitle } from './titleCleaner.js';
import { logger } from './logger.js';
import { VIDEO_MEDIA_TYPES } from '../config/mediaTypes.js';
import { isLocked, lockedSql } from './metadataLocks.js';

// Cast, crew and studios from TMDB, fetched on first page open and cached on the item for a
// month. Misses are cached too, so unknown titles aren't searched on every open.
export const CREDIT_TYPES = new Set(VIDEO_MEDIA_TYPES);
const CREDITS_MAX_AGE_DAYS = 30;
// Cached credits missing a newer field count as stale (json_type is NULL for a missing key,
// 'null' for a known-empty one).
const HAS_COLLECTION_FIELD = `(media_type != 'movie' OR credits_json IS NULL OR json_type(credits_json, '$.collectionId') IS NOT NULL)`;
const HAS_FACTS_FIELD = `(credits_json IS NULL OR json_type(credits_json, '$.keywords') IS NOT NULL)`;
const HAS_SEASONS_FIELD = `(media_type = 'movie' OR credits_json IS NULL OR json_type(credits_json, '$.seasons') IS NOT NULL)`;
const HAS_ARTWORK_FIELD = `(credits_json IS NULL OR json_type(credits_json, '$.backdropPath') IS NOT NULL)`;

// Episodes share their show's credits, so concurrent opens collapse into one lookup.
const inFlight = new Map();

function parse(json) {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

// The item's credits, refreshed if missing or stale. Never throws; null when there are none.
export async function ensureCredits(db, item) {
  if (!CREDIT_TYPES.has(item.media_type)) return null;

  const fresh = await db.get(
    `SELECT 1 FROM items WHERE id = ? AND credits_checked_at > datetime('now', ?) AND ${HAS_COLLECTION_FIELD} AND ${HAS_FACTS_FIELD} AND ${HAS_SEASONS_FIELD} AND ${HAS_ARTWORK_FIELD}`,
    [item.id, `-${CREDITS_MAX_AGE_DAYS} days`]
  );
  if (fresh) return withCollection(db, item, parse(item.credits_json));

  const isEpisode = item.media_type !== 'movie' && item.series;
  const key = `${item.media_type}:${isEpisode ? `series:${item.library_id}:${item.series}` : item.id}`;
  if (!inFlight.has(key)) {
    inFlight.set(key, (async () => {
      let tmdbId = item.tmdb_id;
      // Ids read from the files (folder tags, .nfo) when there's no TMDB one among them.
      let external = { imdbId: item.imdb_id || null, tvdbId: item.tvdb_id || null };
      if (!tmdbId && isEpisode) {
        // Another episode may already know which show this is (a match sets it on one).
        const known = await db.get(
          `SELECT tmdb_id, imdb_id, tvdb_id FROM items
           WHERE media_type = ? AND library_id = ? AND series = ?
             AND (tmdb_id IS NOT NULL OR imdb_id IS NOT NULL OR tvdb_id IS NOT NULL)
           ORDER BY tmdb_id IS NULL LIMIT 1`,
          [item.media_type, item.library_id, item.series]
        );
        tmdbId = known?.tmdb_id || null;
        if (known && !external.imdbId && !external.tvdbId) external = { imdbId: known.imdb_id, tvdbId: known.tvdb_id };
      }

      let details = null;
      try {
        if (!tmdbId && (external.imdbId || external.tvdbId)) {
          tmdbId = await findTmdbIdByExternalId(item.media_type, external);
        }
        if (!tmdbId) {
          const rawTitle = isEpisode ? item.series : item.title;
          const query = cleanSearchTitle(rawTitle);
          if (!query) return;
          const year = isEpisode ? null : (item.release_date ? item.release_date.slice(0, 4) : parseMediaTitle(rawTitle).year);
          tmdbId = await findTmdbId(item.media_type, query, year);
        }
        if (tmdbId) details = await fetchTmdbDetails(tmdbId, item.media_type);
      } catch (err) {
        // No key, or TMDB unreachable: leave checked_at alone so a later open retries.
        if (err.code !== 'MISSING_API_KEY') {
          logger.warn('media', `TMDB credits lookup failed for "${item.series || item.title}": ${err.message}`);
        }
        return;
      }

      const params = [details ? JSON.stringify(details) : null, details?.tmdbId || tmdbId || null];
      if (isEpisode) {
        await db.run(
          `UPDATE items SET credits_json = ?, tmdb_id = ?, credits_checked_at = CURRENT_TIMESTAMP
           WHERE media_type = ? AND library_id = ? AND series = ?`,
          [...params, item.media_type, item.library_id, item.series]
        );
      } else {
        await db.run(
          `UPDATE items SET credits_json = ?, tmdb_id = ?, credits_checked_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [...params, item.id]
        );
      }
    })().finally(() => inFlight.delete(key)));
  }
  await inFlight.get(key);

  const row = await db.get('SELECT credits_json FROM items WHERE id = ?', [item.id]);
  return withCollection(db, item, parse(row?.credits_json));
}

// A film not yet in a collection joins its TMDB one (if the library has two of it). One whose
// collection was set or cleared by hand (a locked series) keeps it.
async function withCollection(db, item, credits) {
  if (item.media_type === 'movie' && !item.series && !isLocked(item, 'series') && credits?.collection) {
    await assignCollection(db, item.library_id, credits.collection);
  }
  return credits;
}

// Groups a library's films into their TMDB collection once it holds at least two. Films
// already in a collection, or taken out of one by hand, are left alone.
export async function assignCollection(db, libraryId, collection) {
  const films = await db.all(
    `SELECT id, series, locked_fields FROM items
     WHERE library_id = ? AND media_type = 'movie' AND extra_type IS NULL
       AND json_extract(credits_json, '$.collection') = ?`,
    [libraryId, collection]
  );
  const optedOut = (f) => !f.series && isLocked(f, 'series');
  if (films.filter((f) => !optedOut(f)).length < 2) return;
  const loose = films.filter((f) => !f.series && !optedOut(f)).map((f) => f.id);
  if (!loose.length) return;
  await db.run(
    `UPDATE items SET series = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id IN (${loose.map(() => '?').join(', ')}) AND series IS NULL AND NOT ${lockedSql('series')}`,
    [collection, ...loose]
  );
  logger.info('metadata', `Grouped ${loose.length} film(s) into "${collection}"`);
}

// Fills in film credits (and so collections) after startup and each scan, one spaced lookup at a time.
const BACKFILL_SPACING_MS = 400;
let backfillRunning = false;

export async function backfillMovieCredits() {
  if (backfillRunning) return;
  backfillRunning = true;
  try {
    if (!await getTmdbApiKey()) return;
    const db = await getDb();
    const films = await db.all(
      `SELECT * FROM items WHERE media_type = 'movie' AND extra_type IS NULL
         AND (credits_checked_at IS NULL OR NOT ${HAS_COLLECTION_FIELD})`
    );
    for (const film of films) {
      await ensureCredits(db, film);
      await new Promise((resolve) => setTimeout(resolve, BACKFILL_SPACING_MS));
    }
    if (films.length) logger.info('metadata', `Looked up credits for ${films.length} film(s)`);
  } catch (err) {
    logger.warn('metadata', `Credits backfill stopped: ${err.message}`);
  } finally {
    backfillRunning = false;
  }
}

// After a metadata match: store the TMDB id and force a credits refetch (whole show for episodes).
export async function resetCredits(db, item, tmdbId) {
  if (!CREDIT_TYPES.has(item.media_type) || !tmdbId) return;
  const isEpisode = item.media_type !== 'movie' && item.series;
  if (isEpisode) {
    await db.run(
      `UPDATE items SET tmdb_id = ?, credits_checked_at = NULL WHERE media_type = ? AND library_id = ? AND series = ?`,
      [String(tmdbId), item.media_type, item.library_id, item.series]
    );
  } else {
    await db.run('UPDATE items SET tmdb_id = ?, credits_checked_at = NULL WHERE id = ?', [String(tmdbId), item.id]);
  }
}
