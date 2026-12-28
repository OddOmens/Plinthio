// Tracked titles: a film, show or book that was watched or read but isn't on the server (any
// more). It gets a row like a title kept as history (offloaded_at), with no file behind it, so
// its page, progress, ratings and libraries work as for any other offloaded title. A real file
// for it later takes the row over, history and all (services/scanner.js).

import crypto from 'crypto';
import path from 'path';
import { fetchTmdbSummary, fetchTmdbSeason, getTmdbApiKey } from './externalMetadata.js';
import { coverJpeg, downloadCoverBuffer, writeCoverFile } from './artwork.js';
import { logger } from './logger.js';
import { oneLine } from '../utils/oneLine.js';

// Media type → the kind of media folder it goes in.
export const TRACKED_LIBRARY_TYPES = {
  movie: 'movies',
  show: 'shows',
  anime: 'anime',
  book: 'books',
  audiobook: 'audiobooks',
  manga: 'manga'
};
// What its row says it was; never opened, since there's no file.
const FORMATS = { movie: 'mp4', show: 'mp4', anime: 'mp4', book: 'epub', audiobook: 'm4b', manga: 'cbz' };
const EPISODE_TYPES = ['show', 'anime'];
const MAX_EPISODES = 2000;
const MAX_SEASONS = 60;

export class TrackError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const clip = (value, max) => (value === undefined || value === null || value === '' ? null : String(value).slice(0, max));
// One line, so control characters can't reach the log.
const line = (value, max) => clip(value, max)?.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim() || null;
const fileSafe = (value) => String(value).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
const idFor = (filePath) => crypto.createHash('md5').update(filePath).digest('hex');

// The media folder a tracked title goes in: the one asked for when it fits, else the first of
// its kind by name.
export async function trackedLibrary(db, mediaType, libraryId = null) {
  const type = TRACKED_LIBRARY_TYPES[mediaType];
  if (!type) throw new TrackError('This kind of title cannot be tracked');
  if (libraryId) {
    const lib = await db.get('SELECT id, name, path, type FROM libraries WHERE id = ?', [libraryId]);
    if (!lib || lib.type !== type) throw new TrackError('That media folder does not hold this kind of title');
    return lib;
  }
  const lib = await db.get('SELECT id, name, path, type FROM libraries WHERE type = ? ORDER BY name COLLATE NOCASE LIMIT 1', [type]);
  if (!lib) throw new TrackError(`Add a ${type} media folder first, so there is somewhere to keep it`, 409);
  return lib;
}

// A title already on the server (or kept as history) that this is. Films and shows by TMDB id,
// books by title and author.
async function existingRows(db, lib, mediaType, input) {
  if (input.source === 'tmdb' && ['movie', ...EPISODE_TYPES].includes(mediaType)) {
    const types = mediaType === 'movie' ? ['movie'] : EPISODE_TYPES;
    return db.all(
      `SELECT * FROM items WHERE tmdb_id = ? AND media_type IN (${types.map(() => '?').join(', ')}) AND extra_type IS NULL
       ORDER BY offloaded_at IS NOT NULL, volume, title`,
      [String(input.externalId), ...types]
    );
  }
  return db.all(
    `SELECT * FROM items WHERE media_type = ? AND LOWER(title) = LOWER(?) AND extra_type IS NULL
       AND (? IS NULL OR LOWER(COALESCE(author, '')) = LOWER(?))
     ORDER BY offloaded_at IS NOT NULL, title`,
    [mediaType, input.title, input.author || null, input.author || null]
  );
}

async function coverFrom(url) {
  if (!url || !/^https:\/\//.test(url)) return null;
  try {
    return await coverJpeg(await downloadCoverBuffer(url));
  } catch (err) {
    logger.warn('metadata', `Cover for a tracked title could not be downloaded: ${oneLine(err.message)}`);
    return null;
  }
}

// A show's aired episodes from TMDB, specials left out: [{ season, episode, name, airDate, overview }].
async function showEpisodes(tmdbId) {
  if (!await getTmdbApiKey()) throw new TrackError('Set up a TMDB key in Admin → Metadata to track shows', 409);
  const show = await fetchTmdbSummary(tmdbId, 'show');
  if (!show) throw new TrackError('TMDB has no show with that id', 404);
  const today = new Date().toISOString().slice(0, 10);
  const episodes = [];
  for (const season of (show.seasons || []).filter((s) => s.number > 0 && s.episodeCount > 0).slice(0, MAX_SEASONS)) {
    const data = await fetchTmdbSeason(tmdbId, season.number);
    const list = data?.episodes?.length
      ? data.episodes
      : Array.from({ length: season.episodeCount }, (_, i) => ({ episode_number: i + 1 }));
    for (const ep of list) {
      if (!Number.isInteger(ep.episode_number) || ep.episode_number < 1 || ep.episode_number > 999) continue;
      if (ep.air_date && ep.air_date > today) continue;
      episodes.push({ season: season.number, episode: ep.episode_number, name: ep.name || null, airDate: ep.air_date || null, overview: ep.overview || null });
      if (episodes.length >= MAX_EPISODES) return { show, episodes };
    }
  }
  return { show, episodes };
}

/**
 * Adds a title that isn't on the server as history, and marks it finished for `userId`.
 * `input`: { mediaType, source, externalId, title, author?, releaseDate?, overview?, coverUrl?, libraryId? }.
 * Returns { itemIds, firstId, created } — created false when the server already had it.
 */
export async function trackTitle(db, userId, input) {
  const mediaType = input.mediaType;
  const lib = await trackedLibrary(db, mediaType, input.libraryId || null);
  const title = line(input.title, 300);
  if (!title || !input.source || !input.externalId) throw new TrackError('mediaType, source, externalId and title are required');
  const episodic = EPISODE_TYPES.includes(mediaType);
  if (episodic && input.source !== 'tmdb') throw new TrackError('Pick the show from the TMDB results to track it');

  const existing = await existingRows(db, lib, mediaType, { ...input, title });
  let itemIds;
  let created = false;
  if (existing.length) {
    itemIds = existing.map((r) => r.id);
  } else {
    const base = path.join(lib.path, '.plinthio-tracked', fileSafe(`${input.source}-${input.externalId}`));
    const rows = [];
    let poster = input.coverUrl;
    if (episodic) {
      const { show, episodes } = await showEpisodes(String(input.externalId));
      if (!episodes.length) throw new TrackError('TMDB lists no aired episodes for that show');
      poster = poster || show.coverUrl;
      const series = line(show.title, 300) || title;
      for (const ep of episodes) {
        const filePath = path.join(base, `S${String(ep.season).padStart(2, '0')}E${String(ep.episode).padStart(3, '0')}`);
        rows.push({
          id: idFor(filePath), path: filePath, series, volume: ep.season + ep.episode / 1000,
          title: line(ep.name, 300) || `Episode ${ep.episode}`, release_date: clip(ep.airDate, 40), description: clip(ep.overview, 4000)
        });
      }
    } else {
      rows.push({
        id: idFor(base), path: base, series: null, volume: null, title,
        release_date: clip(input.releaseDate, 40), description: clip(input.overview, 4000)
      });
    }

    const jpeg = await coverFrom(poster);
    await db.run('BEGIN TRANSACTION');
    try {
      for (const row of rows) {
        await db.run(
          `INSERT INTO items (id, library_id, title, author, series, volume, path, media_type, format, description, release_date,
             tmdb_id, cover_source, offloaded_at, missing_since)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           ON CONFLICT(id) DO NOTHING`,
          [row.id, lib.id, row.title, line(input.author, 300), row.series, row.volume, row.path, mediaType, FORMATS[mediaType],
            row.description, row.release_date, input.source === 'tmdb' ? String(input.externalId) : null, jpeg ? 'upload' : null]
        );
      }
      await db.run('COMMIT');
    } catch (err) {
      await db.run('ROLLBACK');
      throw err;
    }
    if (jpeg) {
      for (const row of rows) {
        try {
          const file = writeCoverFile(row.id, jpeg);
          if (file) await db.run('UPDATE items SET cover_path = ? WHERE id = ?', [file, row.id]);
        } catch (err) {
          logger.warn('metadata', `Cover for a tracked title could not be saved: ${oneLine(err.message)}`);
          break;
        }
      }
    }
    itemIds = rows.map((r) => r.id);
    created = true;
    logger.info('library', `"${title}" added as a tracked title (${rows.length} row${rows.length === 1 ? '' : 's'}) in "${lib.name}"`);
  }

  if (input.finished !== false) {
    // Finished, with no play history: when it was watched or read isn't known, so it isn't put
    // in today's stats.
    for (const id of itemIds) {
      await db.run(
        `INSERT INTO user_progress (user_id, item_id, current_time, current_page, progress_percent, is_finished, is_skipped, updated_at)
         VALUES (?, ?, 0, 0, 100, 1, 0, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id, item_id) DO UPDATE SET progress_percent = 100, is_finished = 1, is_skipped = 0, updated_at = CURRENT_TIMESTAMP`,
        [userId, id]
      );
    }
  }
  return { itemIds, firstId: itemIds[0], created, libraryId: lib.id };
}
