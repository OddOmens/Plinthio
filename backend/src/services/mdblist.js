import { getDb } from '../config/database.js';
import { ensureCredits } from './credits.js';
import { providersOff } from './externalMetadata.js';
import { fetchJson } from './providerHttp.js';
import { getSetting } from './settings.js';
import { logger } from './logger.js';

// Rotten Tomatoes has no open API; MDBList carries its critic and audience scores. It needs the
// admin's own free key (1,000 requests a day). Its terms ask for titles to be looked up when
// they're opened, not on a schedule, and kept for 7 days at most, so there is no backfill and an
// older score isn't shown.
const API = 'https://api.mdblist.com';
const MAX_AGE_DAYS = 7;
const TIMEOUT_MS = 5000;

// After a failure nothing is asked for a while, so opening titles isn't slowed by a server that
// is down or a spent allowance.
const FAILURE_PAUSE_MS = 60 * 1000;
const REJECTED_PAUSE_MS = 10 * 60 * 1000;
const QUOTA_PAUSE_MS = 60 * 60 * 1000;
const MAX_PAUSE_MS = 24 * 60 * 60 * 1000;
let paused = { key: null, until: 0 };

// Dedupes concurrent lookups; a show's episodes share its scores.
const inFlight = new Map();

export async function getMdblistKeyInfo() {
  const db = await getDb();
  const key = await getSetting(db, 'mdblist_api_key');
  if (key) return { key, source: 'custom' };
  if (process.env.MDBLIST_API_KEY) return { key: process.env.MDBLIST_API_KEY, source: 'environment' };
  return { key: null, source: null };
}

function mdblistJson(path, key) {
  return fetchJson(`${API}${path}?${new URLSearchParams({ apikey: key })}`, { timeoutMs: TIMEOUT_MS });
}

export async function verifyMdblistKey(apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, reason: 'No API key provided' };
  try {
    await mdblistJson('/user', key);
    return { ok: true };
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      return { ok: false, reason: 'MDBList rejected this key. Copy it whole from Preferences → API on mdblist.com.' };
    }
    if (err.status === 429) {
      return { ok: false, reason: "This MDBList account has used up its requests for now. Try again later." };
    }
    if (err.name === 'AbortError') {
      return { ok: false, reason: 'Timed out reaching MDBList. Check the container has outbound internet access.' };
    }
    return { ok: false, reason: `Could not verify the key with MDBList (${err.message}).` };
  }
}

// 0–100, or null when there's no score. An unscored title can come back as 0 with no votes.
function percent(rating) {
  const value = rating?.value;
  if (typeof value !== 'number' || value < 0 || value > 100) return null;
  if (value === 0 && !rating.votes) return null;
  return Math.round(value);
}

/** { critics, audience } from an MDBList title. "popcorn" was once called "tomatoesaudience". */
export function readTomatoes(title) {
  const ratings = Array.isArray(title?.ratings) ? title.ratings : [];
  const from = (...names) => ratings.find((r) => names.includes(r?.source));
  return { critics: percent(from('tomatoes')), audience: percent(from('popcorn', 'tomatoesaudience')) };
}

const isEpisode = (item) => item.media_type !== 'movie' && !!item.series;

// "tmdb/movie/603", from the best id known for the film, or for the episode's show.
async function lookupPath(db, item) {
  const row = isEpisode(item)
    ? await db.get(
      `SELECT MAX(tmdb_id) AS tmdb_id, MAX(imdb_id) AS imdb_id, MAX(tvdb_id) AS tvdb_id FROM items
       WHERE media_type = ? AND library_id = ? AND series = ?`,
      [item.media_type, item.library_id, item.series]
    )
    : await db.get('SELECT tmdb_id, imdb_id, tvdb_id FROM items WHERE id = ?', [item.id]);
  const type = item.media_type === 'movie' ? 'movie' : 'show';
  for (const provider of ['tmdb', 'imdb', 'tvdb']) {
    const id = row?.[`${provider}_id`];
    if (id) return `${provider}/${type}/${encodeURIComponent(id)}`;
  }
  return null;
}

async function saved(db, item, path) {
  const row = await db.get(
    `SELECT critic_score, audience_score FROM items
     WHERE id = ? AND scores_lookup = ? AND scores_checked_at > datetime('now', ?)`,
    [item.id, path, `-${MAX_AGE_DAYS} days`]
  );
  return row ? { critics: row.critic_score, audience: row.audience_score } : null;
}

async function store(db, item, path, { critics, audience }) {
  const where = isEpisode(item) ? 'media_type = ? AND library_id = ? AND series = ?' : 'id = ?';
  const params = isEpisode(item) ? [item.media_type, item.library_id, item.series] : [item.id];
  await db.run(
    `UPDATE items SET critic_score = ?, audience_score = ?, scores_lookup = ?, scores_checked_at = CURRENT_TIMESTAMP
     WHERE ${where}`,
    [critics, audience, path, ...params]
  );
}

function pauseAfter(err, key) {
  let ms = FAILURE_PAUSE_MS;
  if (err.status === 401 || err.status === 403) ms = REJECTED_PAUSE_MS;
  if (err.status === 429) ms = Math.min(err.retryAfterMs || QUOTA_PAUSE_MS, MAX_PAUSE_MS);
  paused = { key, until: Date.now() + ms };
}

/**
 * A film's or show's Rotten Tomatoes scores, { critics, audience } in percent with null for a
 * missing one, or null when neither is known. Looked up when missing or a week old. Never throws.
 */
export async function getTomatoes(db, item) {
  if (item.extra_type) return null;
  const { key } = await getMdblistKeyInfo();
  if (!key || (await providersOff()).has('mdblist')) return null;
  // Home videos have nothing to find online.
  const library = await db.get('SELECT ignore_missing_metadata FROM libraries WHERE id = ?', [item.library_id]);
  if (library?.ignore_missing_metadata) return null;

  let path = await lookupPath(db, item);
  if (!path) {
    // The title page asks for the credits at the same moment, which finds the TMDB id.
    await ensureCredits(db, item);
    path = await lookupPath(db, item);
  }
  if (!path) return null;

  let scores = await saved(db, item, path);
  if (!scores) {
    if (paused.key === key && paused.until > Date.now()) return null;
    if (!inFlight.has(path)) {
      inFlight.set(path, (async () => {
        let found = { critics: null, audience: null };
        try {
          found = readTomatoes(await mdblistJson(`/${path}`, key));
        } catch (err) {
          // MDBList doesn't know the title: remembered like one without a score.
          if (err.status !== 404) {
            pauseAfter(err, key);
            logger.warn('media', `MDBList lookup failed for "${item.series || item.title}": ${err.message}`);
            return null;
          }
        }
        // Saved before the lookup counts as done, so the next caller finds it.
        await store(db, item, path, found);
        return found;
      })().finally(() => inFlight.delete(path)));
    }
    scores = await inFlight.get(path);
  }
  return scores && (scores.critics != null || scores.audience != null) ? scores : null;
}
