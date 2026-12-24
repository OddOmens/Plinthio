import path from 'path';
import {
  searchExternalMetadata,
  fetchTmdbEpisode,
  fetchMangaDexVolumeCovers,
  findBookMatches,
  fetchBookDetails,
  fetchResultDetails,
  fetchComicIssueCovers,
  fetchShowEpisodes,
  searchMetadata,
  rankBookResults
} from './externalMetadata.js';
import { downloadCover } from './artwork.js';
import { parseMediaTitle } from './titleCleaner.js';
import { logger } from './logger.js';
import { resetCredits } from './credits.js';
import { rememberAniListIds } from './anilist.js';
import { unlessLocked, coverProtected, coverProtectedNow, METADATA_STAMP } from './metadataLocks.js';

// Media types a metadata provider exists for (see services/externalMetadata.js).
const MATCHABLE_TYPES = new Set(['manga', 'book', 'audiobook', 'movie', 'show', 'anime']);

// Minimum title (and author) overlap for an unattended book match.
const BOOK_MATCH_MIN_SCORE = 35;

function noMatch(message, cleanTitle, year, code = 'NO_METADATA_FOUND') {
  const err = new Error(message);
  err.code = code;
  err.cleanTitle = cleanTitle;
  err.year = year;
  return err;
}

// Episodes are stored as season + episode/1000 (S02E05 = 2.005).
export function seasonEpisodeFromVolume(volume) {
  if (volume == null) return null;
  const season = Math.floor(volume);
  const episode = Math.round((volume - season) * 1000);
  return episode > 0 ? { season, episode } : null;
}

// A frame grab is a stand-in, so it's replaced even without overwriteCover. Art a person
// uploaded or locked never is.
function shouldReplaceCover(item, overwriteCover, coverUrl) {
  return !!coverUrl && !coverProtected(item) && (!item.cover_path || overwriteCover || item.cover_source === 'frame');
}

async function replaceCover(db, item, coverUrl) {
  try {
    // Checked again after the download, in case someone uploaded art meanwhile.
    return await downloadCover(coverUrl, item.id, { keep: () => coverProtectedNow(db, item.id) });
  } catch (e) {
    logger.warn('metadata', `Cover download failed for ${item.id}: ${e.message}`);
    return null;
  }
}

// Auto-match already has the TMDB result, so store its score as the world rating.
async function saveMatchedRating(db, itemId, result) {
  if (result?.source !== 'tmdb' || result.rating == null) return;
  await db.run(
    `UPDATE items SET external_rating = ?, external_rating_votes = ?, external_rating_source = 'tmdb',
       external_rating_checked_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [result.rating, result.ratingVotes ?? null, itemId]
  );
}

function matchResult(item, updated, { cleanTitle, year, best, posterUpdated }) {
  return {
    success: true,
    id: item.id,
    originalTitle: item.title,
    cleanTitle,
    matchedTitle: updated?.title ?? item.title,
    year: best.releaseDate ? best.releaseDate.slice(0, 4) : year,
    posterUpdated,
    item: updated,
    matched: best
  };
}

/**
 * Matches an item against external providers and updates its fields, cover, credits and rating:
 * movies as a movie, shows/anime per episode (keeping the series name), manga per volume.
 * Fields a person locked are left as they are, and so is art they uploaded or locked.
 */
export async function matchItemMetadata(db, item, {
  overwriteCover = false,
  useCanonicalTitle = true,
  tmdbSeasonCache = null,
  mangaDexCoverCache = null
} = {}) {
  const filename = path.basename(item.path);
  const parsedPath = parseMediaTitle(filename);
  const parsedTitle = parseMediaTitle(item.title);
  const cleanTitle = parsedPath.cleanTitle || parsedTitle.cleanTitle || item.title;
  const year = parsedPath.year || parsedTitle.year || (item.release_date ? item.release_date.slice(0, 4) : null);

  if (!MATCHABLE_TYPES.has(item.media_type)) {
    throw noMatch(`No metadata source for ${item.media_type}s yet`, cleanTitle, year, 'UNMATCHABLE_TYPE');
  }

  if (item.media_type === 'book') {
    return matchBookMetadata(db, item, { overwriteCover, useCanonicalTitle, cleanTitle, year });
  }
  if (item.media_type === 'audiobook') {
    return matchAudiobookMetadata(db, item, { overwriteCover, useCanonicalTitle, cleanTitle, year });
  }

  const isTv = parsedPath.isTv || item.media_type === 'show' || item.media_type === 'anime';
  let season = parsedPath.season;
  let episode = parsedPath.episode;
  if (isTv && (season == null || episode == null)) {
    const stored = seasonEpisodeFromVolume(item.volume);
    if (stored) ({ season, episode } = stored);
  }

  let queryTitle = cleanTitle;
  if (isTv) {
    queryTitle = parsedPath.series || item.series || cleanTitle;
  } else if (item.media_type === 'manga') {
    queryTitle = item.series || cleanTitle.replace(/v(?:ol(?:ume)?)?\s*(\d+(?:\.\d+)?)/i, '').replace(/ch(?:apter)?\s*(\d+(?:\.\d+)?)/i, '').replace(/#\s*(\d+(?:\.\d+)?)/i, '').trim();
  }

  const searchResults = await searchExternalMetadata(item.media_type, queryTitle, year);

  if (!searchResults || searchResults.length === 0) {
    throw noMatch('No metadata found on external provider', cleanTitle, year);
  }

  const best = (year && searchResults.find((r) => (r.releaseDate || '').startsWith(String(year)))) || searchResults[0];

  let newTitle = (useCanonicalTitle && best.title) ? best.title : cleanTitle;
  let newOverview = best.overview || item.description;
  let newReleaseDate = best.releaseDate || (year ? String(year) : item.release_date);
  let newAuthor = best.author || item.author;
  let newArtists = best.artists || item.artists;
  let newSeries = item.series;
  let newVolume = item.volume;
  let targetCoverUrl = best.coverUrl;
  let matchedRating = best;

  if (isTv) {
    newSeries = best.title || item.series;
    if (best.source === 'tmdb' && season != null && episode != null) {
      const found = await fetchTmdbEpisode(best.externalId, season, episode, null, tmdbSeasonCache);
      if (found) {
        if (useCanonicalTitle && found.name) {
          newTitle = found.name;
        } else if (parsedPath.episodeTitle) {
          newTitle = parsedPath.episodeTitle;
        }
        if (found.overview) newOverview = found.overview;
        if (found.airDate) newReleaseDate = found.airDate;
        if (found.stillUrl) targetCoverUrl = found.stillUrl;
        if (found.director) newAuthor = found.director;
        if (found.cast) newArtists = found.cast;
        if (found.rating != null) {
          matchedRating = { source: 'tmdb', rating: found.rating, ratingVotes: found.ratingVotes };
        }
      }
    } else if (best.source === 'tvmaze' && season != null && episode != null) {
      const found = (await fetchShowEpisodes(best.externalId)).get(`${Number(season)}x${Number(episode)}`);
      if (found) {
        newTitle = useCanonicalTitle && found.name ? found.name : (parsedPath.episodeTitle || cleanTitle);
        if (found.overview) newOverview = found.overview;
        if (found.airdate) newReleaseDate = found.airdate;
        if (found.stillUrl) targetCoverUrl = found.stillUrl;
      } else {
        newTitle = parsedPath.episodeTitle || cleanTitle;
      }
    } else {
      newTitle = parsedPath.episodeTitle || cleanTitle;
    }
    if (newVolume == null && season != null && episode != null) {
      newVolume = parseInt(season, 10) + parseInt(episode, 10) / 1000;
    }
  } else if (item.media_type === 'manga') {
    newSeries = best.title || item.series;
    let vol = item.volume;
    if (vol == null) {
      const volMatch = filename.match(/v(?:ol(?:ume)?)?\s*(\d+(?:\.\d+)?)/i)
        || filename.match(/ch(?:apter)?\s*(\d+(?:\.\d+)?)/i)
        || filename.match(/#\s*(\d+(?:\.\d+)?)/i)
        || item.title.match(/v(?:ol(?:ume)?)?\s*(\d+(?:\.\d+)?)/i);
      if (volMatch) vol = parseFloat(volMatch[1]);
    }
    if (vol != null) {
      newVolume = vol;
      newTitle = useCanonicalTitle ? `${best.title}, Vol. ${vol}` : item.title;
      // MangaDex has a cover per volume, Comic Vine one per issue.
      if ((best.source === 'mangadex' || best.source === 'comicvine') && best.externalId) {
        const cacheKey = `${best.source}:${best.externalId}`;
        let volumeCovers = null;
        if (mangaDexCoverCache?.has(cacheKey)) {
          volumeCovers = mangaDexCoverCache.get(cacheKey);
        } else {
          volumeCovers = best.source === 'mangadex'
            ? await fetchMangaDexVolumeCovers(best.externalId)
            : await fetchComicIssueCovers(best.externalId);
          if (mangaDexCoverCache) mangaDexCoverCache.set(cacheKey, volumeCovers);
        }
        if (volumeCovers) {
          const volKey = String(vol);
          const volKeyInt = String(Math.floor(vol));
          const volKeyPad = String(vol).padStart(2, '0');
          const volCover = volumeCovers.get(volKey) || volumeCovers.get(volKeyInt) || volumeCovers.get(volKeyPad);
          if (volCover) targetCoverUrl = volCover;
        }
      }
    } else {
      newTitle = (useCanonicalTitle && best.title) ? best.title : cleanTitle;
    }
  }

  const newCoverPath = shouldReplaceCover(item, overwriteCover, targetCoverUrl)
    ? await replaceCover(db, item, targetCoverUrl)
    : null;
  const newGenres = Array.isArray(best.genres) ? best.genres.join(', ') : (best.genres || item.genres);

  await db.run(
    `UPDATE items SET
      ${unlessLocked('title', '?')}, ${unlessLocked('description', '?')}, ${unlessLocked('release_date', '?')},
      ${unlessLocked('author', '?')}, ${unlessLocked('artists', '?')},
      ${unlessLocked('series', 'COALESCE(?, series)')}, ${unlessLocked('volume', 'COALESCE(?, volume)')},
      ${unlessLocked('genres', '?')},
      cover_path = COALESCE(?, cover_path), cover_source = CASE WHEN ? IS NULL THEN cover_source ELSE ? END,
      ${newCoverPath ? `metadata_updated_at = ${METADATA_STAMP},` : ''}
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      newTitle,
      newOverview,
      newReleaseDate,
      newAuthor,
      newArtists,
      newSeries || null,
      newVolume != null ? newVolume : null,
      newGenres,
      newCoverPath,
      newCoverPath,
      best.source || 'provider',
      item.id
    ]
  );

  await saveMatchedRating(db, item.id, matchedRating);
  if (best.source === 'tmdb') {
    await resetCredits(db, item, best.externalId);
  } else if (best.source === 'anilist') {
    // Read back, so a show or series is found under the name the match just gave it.
    await rememberAniListIds(db, await db.get('SELECT * FROM items WHERE id = ?', [item.id]), best.externalId, best.malId);
  }

  const updated = await db.get('SELECT * FROM items WHERE id = ?', [item.id]);
  return matchResult(item, updated, { cleanTitle, year, best, posterUpdated: !!newCoverPath });
}

// Matches a book by ISBN, else title and author. The file knows its edition best, so a match
// only fills gaps, and only renames a book still titled by its file name.
async function matchBookMetadata(db, item, { overwriteCover, useCanonicalTitle, cleanTitle, year }) {
  const fileName = path.basename(item.path, path.extname(item.path));
  const titleIsFileName = item.title === fileName;
  const ranked = await findBookMatches({ title: titleIsFileName ? cleanTitle : item.title, author: item.author, isbn: item.isbn, language: item.language });
  if (!ranked.length || ranked[0].score < BOOK_MATCH_MIN_SCORE) {
    throw noMatch(ranked.length ? 'No confident match on Google Books or Open Library' : 'No metadata found on external provider', cleanTitle, year);
  }
  const best = await fetchBookDetails(ranked[0]);
  // ISBN and publisher are edition-specific, so only stored from an ISBN match.
  const sameEdition = !!item.isbn && best.isbn === item.isbn;

  const newTitle = useCanonicalTitle && titleIsFileName && best.title
    ? (best.subtitle ? `${best.title}: ${best.subtitle}` : best.title)
    : item.title;
  const unknownAuthor = !item.author || item.author === 'Unknown Author';

  const newCoverPath = shouldReplaceCover(item, overwriteCover, best.coverUrl)
    ? await replaceCover(db, item, best.coverUrl)
    : null;

  await db.run(
    `UPDATE items SET
      ${unlessLocked('title', '?')}, ${unlessLocked('author', '?')},
      ${unlessLocked('description', 'COALESCE(description, ?)')}, ${unlessLocked('release_date', 'COALESCE(release_date, ?)')},
      ${unlessLocked('publisher', 'COALESCE(publisher, ?)')}, ${unlessLocked('genres', 'COALESCE(genres, ?)')},
      ${unlessLocked('language', 'COALESCE(language, ?)')},
      cover_path = COALESCE(?, cover_path), cover_source = CASE WHEN ? IS NULL THEN cover_source ELSE ? END,
      ${newCoverPath ? `metadata_updated_at = ${METADATA_STAMP},` : ''}
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      newTitle,
      unknownAuthor ? (best.author || item.author) : item.author,
      best.overview || null,
      best.releaseDate || null,
      sameEdition ? best.publisher || null : null,
      best.genres?.length ? best.genres.join(', ') : null,
      best.language || null,
      newCoverPath,
      newCoverPath,
      best.source,
      item.id
    ]
  );

  const updated = await db.get('SELECT * FROM items WHERE id = ?', [item.id]);
  return matchResult(item, updated, { cleanTitle, year, best, posterUpdated: !!newCoverPath });
}

// Matches an audiobook on Audible; like books, fills gaps and only renames one still titled
// by its file name.
async function matchAudiobookMetadata(db, item, { overwriteCover, useCanonicalTitle, cleanTitle, year }) {
  const fileName = path.basename(item.path, path.extname(item.path));
  const titleIsFileName = item.title === fileName;
  const title = titleIsFileName ? cleanTitle : item.title;
  const author = item.author && item.author !== 'Unknown Author' ? item.author : null;
  const mainTitle = String(title || '').split(/:|\s[-–]\s|\(/)[0].trim() || title;
  const search = async (query) => (await searchMetadata('audiobook', query, { language: item.language, firstOnly: true })).results;
  let results = await search([mainTitle, author?.split(',')[0]].filter(Boolean).join(' '));
  if (!results.length && author) results = await search(mainTitle);
  const ranked = rankBookResults(results, { title, author });
  if (!ranked.length || ranked[0].score < BOOK_MATCH_MIN_SCORE) {
    throw noMatch(ranked.length ? 'No confident match on Audible' : 'No metadata found on external provider', cleanTitle, year);
  }
  const best = await fetchResultDetails(ranked[0]);

  const newTitle = useCanonicalTitle && titleIsFileName && best.title
    ? (best.subtitle ? `${best.title}: ${best.subtitle}` : best.title)
    : item.title;
  // Only take the number if the series matches the one Audible named.
  const sameSeries = !item.series || (best.series && item.series.toLowerCase() === best.series.toLowerCase());

  const newCoverPath = shouldReplaceCover(item, overwriteCover, best.coverUrl)
    ? await replaceCover(db, item, best.coverUrl)
    : null;

  await db.run(
    `UPDATE items SET
      ${unlessLocked('title', '?')}, ${unlessLocked('author', '?')}, ${unlessLocked('artists', 'COALESCE(artists, ?)')},
      ${unlessLocked('series', 'COALESCE(series, ?)')}, ${unlessLocked('volume', 'COALESCE(volume, ?)')},
      ${unlessLocked('description', 'COALESCE(description, ?)')}, ${unlessLocked('release_date', 'COALESCE(release_date, ?)')},
      ${unlessLocked('publisher', 'COALESCE(publisher, ?)')}, ${unlessLocked('genres', 'COALESCE(genres, ?)')},
      ${unlessLocked('language', 'COALESCE(language, ?)')},
      cover_path = COALESCE(?, cover_path), cover_source = CASE WHEN ? IS NULL THEN cover_source ELSE ? END,
      ${newCoverPath ? `metadata_updated_at = ${METADATA_STAMP},` : ''}
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      newTitle,
      author || best.author || item.author,
      best.artists || null,
      best.series || null,
      sameSeries ? best.seriesNumber ?? null : null,
      best.overview || null,
      best.releaseDate || null,
      best.publisher || null,
      best.genres?.length ? best.genres.join(', ') : null,
      best.language || null,
      newCoverPath,
      newCoverPath,
      best.source,
      item.id
    ]
  );

  const updated = await db.get('SELECT * FROM items WHERE id = ?', [item.id]);
  return matchResult(item, updated, { cleanTitle, year, best, posterUpdated: !!newCoverPath });
}
