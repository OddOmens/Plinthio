import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { getDb } from '../config/database.js';
import { VIDEO_MEDIA_TYPES } from '../config/mediaTypes.js';
import { authenticateToken, requireEditor, canEditLibrary } from '../middleware/auth.js';
import {
  fetchTmdbEpisode,
  fetchMangaDexVolumeCovers,
  fetchBookDetails,
  fetchResultDetails,
  searchMetadata
} from '../services/externalMetadata.js';
import { AUDIBLE_REGIONS } from '../services/audible.js';
import { normalizeIsbn, normalizeLanguage } from '../services/bookMetadata.js';
import { downloadCoverBuffer, coverJpeg, writeCoverFile, stageCoverFile, commitCoverFile, discardCoverFile } from '../services/artwork.js';
import { parseMediaTitle, suggestCleanTitle } from '../services/titleCleaner.js';
import { isMetadataIgnored } from '../services/metadataGaps.js';
import { logger, oneLine, oneLineError } from '../services/logger.js';
import { shapeItems, shapeItem } from '../services/itemView.js';
import { handle, serverError } from '../utils/http.js';
import { sendError } from '../errors.js';
import { AGE_RATINGS, ratingRank, isLimitedAccount, accessSql } from '../services/visibility.js';
import { resetCredits } from '../services/credits.js';
import { rememberAniListIds } from '../services/anilist.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { matchItemMetadata, seasonEpisodeFromVolume } from '../services/metadataMatch.js';
import { renameAccessSeries, expandAccessSeries } from '../services/folderAccess.js';
import {
  mergeLocks, serializeLocks, readLockRequest, isLocked, addLockSql, unlessLocked, coverProtected, METADATA_STAMP, newestMetadataStamp
} from '../services/metadataLocks.js';

const router = express.Router();

// Cover uploads are re-encoded to JPEG in memory, which also strips any smuggled non-image payload.
const coverUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype)) {
      return cb(new Error('Only image files can be used as cover art'));
    }
    cb(null, true);
  }
});

// An uploaded cover counts as chosen by a person: it's marked 'upload' and locked, so scans
// and matches keep it.
const UPLOADED_COVER_SQL = `cover_path = ?, cover_source = 'upload', ${addLockSql('cover')},
  metadata_updated_at = ${METADATA_STAMP}, updated_at = CURRENT_TIMESTAMP`;

router.use(authenticateToken);

router.post('/cover/:itemId', requireEditor, coverUpload.single('cover'), async (req, res) => {
  const { itemId } = req.params;
  if (!ITEM_ID_RE.test(itemId)) {
    return res.status(400).json({ error: 'Invalid item id' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'No image uploaded' });
  }

  try {
    const db = await getDb();
    const item = await db.get('SELECT id FROM items WHERE id = ?', [itemId]);
    if (!item) return res.status(404).json({ error: 'Item not found' });

    const coverFilename = writeCoverFile(itemId, await coverJpeg(req.file.buffer));
    await db.run(`UPDATE items SET ${UPLOADED_COVER_SQL} WHERE id = ?`, [coverFilename, itemId]);

    logger.info('media', `Cover art replaced for item ${itemId} by ${req.user.username}`);
    const updated = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
    res.json({ message: 'Cover art updated', item: await shapeItem(db, updated, req.user) });
  } catch (err) {
    logger.error('metadata', `Cover upload failed: ${oneLineError(err)}`);
    res.status(500).json({ error: 'Could not process that image' });
  }
});

// Series cover, applied to every volume so the shelf, series card and volumes agree.
router.post('/series-cover', requireEditor, coverUpload.single('cover'), async (req, res) => {
  const seriesName = (req.body.series || '').trim();
  if (!seriesName) return res.status(400).json({ error: 'Series name is required' });
  if (!req.file) return res.status(400).json({ error: 'No image uploaded' });

  // Scoped to library/media type so a same-named series elsewhere is untouched.
  let where = 'series = ?';
  const params = [seriesName];
  if (req.body.libraryId) { where += ' AND library_id = ?'; params.push(String(req.body.libraryId)); }
  if (req.body.mediaType) { where += ' AND media_type = ?'; params.push(String(req.body.mediaType)); }

  try {
    const db = await getDb();
    const items = await db.all(`SELECT id FROM items WHERE ${where}`, params);
    if (items.length === 0) return res.status(404).json({ error: 'Series not found' });

    const jpeg = await coverJpeg(req.file.buffer);
    for (const item of items) {
      const coverFilename = writeCoverFile(item.id, jpeg);
      await db.run(`UPDATE items SET ${UPLOADED_COVER_SQL} WHERE id = ?`, [coverFilename, item.id]);
    }

    logger.info('media', `Cover art replaced for series "${seriesName}" (${items.length} items) by ${req.user.username}`);
    res.json({ message: `Cover art updated for ${items.length} item(s)`, count: items.length });
  } catch (err) {
    logger.error('metadata', `Series cover upload failed: ${oneLineError(err)}`);
    res.status(500).json({ error: 'Could not process that image' });
  }
});

// Turn multer rejections (too big, not an image) into proper errors instead of a generic 500.
router.use((err, req, res, next) => {
  if (!err) return next();
  const tooLarge = err.code === 'LIMIT_FILE_SIZE';
  res.status(400).json({
    error: tooLarge ? 'That image is too large (15MB max)' : (err.message || 'Upload failed')
  });
});

// ─── Looking titles up outside the library ───────────────────────────────────────────────
// Used by editors to fix metadata and by everyone for Requests and lists. Results are the
// outside catalogue, so for non-editors:
//   - Kids Mode accounts get no search (it would bypass Kids Mode)
//   - age-limited accounts never get adult or over-limit results
//   - searches are rate-limited per account, to protect the server's provider quota
function isEditorAccount(user) {
  return canEditLibrary(user);
}

function noKidsAccounts(req, res, next) {
  if (req.user.kids_mode === 1 || req.user.kids_mode === true) {
    return sendError(req, res, 'P003', { message: 'Searching outside the library is not available in Kids Mode' });
  }
  next();
}

const perAccount = (max) => rateLimit({
  windowMs: 60 * 1000,
  max,
  keyGenerator: (req) => `metadata:${req.user.id}`,
  // Matching a library by hand is many searches in a row, and editors are trusted with more.
  skip: (req) => isEditorAccount(req.user),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many searches. Wait a minute and try again.', code: 'P005' }
});
const searchLimiter = perAccount(30);
const detailsLimiter = perAccount(60);

const ADULT_CONTENT_RATINGS = new Set(['erotica', 'pornographic', 'explicit', 'adult', 'nc-17', 'x', 'xxx']);

// Whether an account with an age limit may be shown this search result.
function resultAllowedFor(user, result) {
  if (!isLimitedAccount(user) || !result || typeof result !== 'object') return true;
  if (result.adult === true || result.isAdult === true || result.is_adult === true) return false;
  const marked = String(result.contentRating ?? result.content_rating ?? '').trim().toLowerCase();
  if (ADULT_CONTENT_RATINGS.has(marked)) return false;
  const rank = ratingRank(result.ageRating ?? result.age_rating);
  const max = ratingRank(user.max_age_rating);
  return rank === null || max === null || rank <= max;
}

router.get('/search', noKidsAccounts, searchLimiter, async (req, res) => {
  const { mediaType, query, year, language } = req.query;

  if (!mediaType || !query) {
    return res.status(400).json({ error: 'mediaType and query are required' });
  }

  try {
    // Strip filename year/scene tags from video titles, as the scanner does.
    const parsed = VIDEO_MEDIA_TYPES.includes(mediaType) ? parseMediaTitle(query) : null;
    const searchQuery = parsed ? (parsed.cleanTitle || query.trim()) : query.trim();
    const searchYear = year || (parsed?.year ?? null);

    // Report sources that didn't answer (`notices`), so silence isn't read as "no results".
    const found = await searchMetadata(mediaType, searchQuery, { year: searchYear, language: normalizeLanguage(language) });
    const unavailable = found.unavailable;
    const results = (found.results || []).filter((result) => resultAllowedFor(req.user, result));
    res.json({ results, notices: unavailable, searchedAs: searchQuery !== query.trim() ? searchQuery : undefined, year: searchYear });
  } catch (err) {
    if (err.code === 'MISSING_API_KEY') {
      return sendError(req, res, 'P400', err.provider ? { message: err.message } : {});
    }
    if (err.code === 'PROVIDER_OFF') {
      return sendError(req, res, 'P404');
    }
    // One line, so request text can't fake a log line.
    logger.error('metadata', `Search failed for mediaType="${oneLine(mediaType)}" query="${oneLine(query)}": ${oneLineError(err)}`);

    if (err.status === 401 || err.status === 403) {
      return sendError(req, res, 'P401', {
        message: 'The metadata provider rejected the configured API key. For TMDB, copy either the "API Key" or the "API Read Access Token" from your TMDB account settings into Admin → Metadata. The server reached the provider fine, so this is the credential, not the network.'
      });
    }
    if (err.status === 429) {
      return sendError(req, res, 'P402');
    }

    const hint = err.name === 'AbortError'
      ? 'Request timed out: the server could not reach the metadata provider in time.'
      : 'Could not reach the external metadata provider from the server. Check the container has outbound internet access.';
    sendError(req, res, 'P403', { message: `${hint} (${err.message || 'unknown error'})` });
  }
});

// Fuller details for a search result whose source's search omits fields.
const DETAIL_IDS = {
  'open-library': /^\/works\/OL\d+W$/,
  'google-books': /^[\w-]{1,40}$/,
  audible: /^[A-Z0-9]{10}$/,
  comicvine: /^\d{1,10}$/
};
router.get('/details', noKidsAccounts, detailsLimiter, async (req, res) => {
  const { source, externalId, region } = req.query;
  if (!DETAIL_IDS[source]?.test(String(externalId || ''))) {
    return res.status(400).json({ error: 'A search result from Open Library, Google Books, Audible or Comic Vine is required' });
  }
  const details = await fetchResultDetails({
    source,
    externalId,
    isbn: normalizeIsbn(req.query.isbn),
    region: AUDIBLE_REGIONS[region] ? region : undefined
  });
  res.json({ details });
});

// Items for title cleanup and metadata inspection.
const ADMIN_ITEM_ORDER = {
  title: 'i.title COLLATE NOCASE ASC, i.id',
  added: 'i.created_at DESC, i.id',
  edited: 'i.metadata_updated_at IS NULL, i.metadata_updated_at DESC, i.id'
};

router.get('/admin/items', requireEditor, async (req, res) => {
  const { libraryId, mediaType, filter = 'all', search = '', limit = 100, offset = 0 } = req.query;
  const sort = Object.hasOwn(ADMIN_ITEM_ORDER, req.query.sort) ? req.query.sort : 'title';

  try {
    const db = await getDb();
    const conditions = [];
    const params = [];

    if (libraryId) {
      conditions.push('i.library_id = ?');
      params.push(libraryId);
    }
    if (mediaType) {
      conditions.push('i.media_type = ?');
      params.push(mediaType);
    }
    // Only admins search the full path; others could probe server folder names.
    const isAdmin = req.user.role === 'admin';
    const searchText = typeof search === 'string' ? search.trim() : '';
    if (searchText && isAdmin) {
      conditions.push('(i.title LIKE ? OR i.path LIKE ?)');
      params.push(`%${searchText}%`, `%${searchText}%`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT i.id, i.library_id, i.title, i.author, i.series, i.volume, i.path,
             i.cover_path, i.cover_source, i.media_type, i.duration, i.file_size,
             i.format, i.description, i.release_date, i.genres, i.artists, i.updated_at,
             i.themes, i.publisher, i.status, i.age_rating, i.metadata_ignored,
             i.locked_fields, i.metadata_updated_at, i.created_at,
             l.name as library_name, l.type as library_type, l.ignore_missing_metadata
      FROM items i
      LEFT JOIN libraries l ON i.library_id = l.id
      ${whereClause}
      ORDER BY ${ADMIN_ITEM_ORDER[sort]}
    `;

    let allRows = await db.all(sql, params);
    if (searchText && !isAdmin) {
      // Case-insensitive, as LIKE is for plain letters.
      const needle = searchText.toLowerCase();
      allRows = allRows.filter((row) => String(row.title || '').toLowerCase().includes(needle)
        || path.basename(row.path || '').toLowerCase().includes(needle));
    }

    let totalDirty = 0;
    let totalMissingCover = 0;
    let totalMissingMeta = 0;
    let totalIgnored = 0;

    const enriched = allRows.map((item) => {
      const filename = path.basename(item.path);
      // The same suggestion the cleanup applies, so a cleaned title stops showing as dirty.
      const suggestion = suggestCleanTitle(item);
      const cleanTitle = suggestion?.title || item.title;
      const detectedYear = suggestion?.year || (item.release_date ? item.release_date.slice(0, 4) : null);

      const isFrame = item.cover_source === 'frame';
      const hasCover = !!item.cover_path && !isFrame;
      const hasDescription = !!(item.description && item.description.trim());
      const hasReleaseDate = !!item.release_date;

      const isDirty = !!suggestion;
      // Ignored titles aren't counted as missing anything (services/metadataGaps.js).
      const metadataIgnored = isMetadataIgnored(item);
      const missingCover = !hasCover && !metadataIgnored;
      const missingMeta = (!hasDescription || !hasReleaseDate) && !metadataIgnored;

      if (isDirty) totalDirty++;
      if (missingCover) totalMissingCover++;
      if (missingMeta) totalMissingMeta++;
      if (metadataIgnored) totalIgnored++;

      return {
        ...item,
        filename,
        cleanTitle,
        detectedYear,
        isTv: parseMediaTitle(filename).isTv,
        hasCover,
        isFrame,
        hasDescription,
        hasReleaseDate,
        isDirty,
        metadataIgnored,
        // Ignored by the library's switch, so it can't be un-ignored title by title.
        ignoredByLibrary: item.ignore_missing_metadata === 1,
        missingCover,
        missingMeta
      };
    });

    let filtered = enriched;
    if (filter === 'dirty') {
      filtered = enriched.filter((i) => i.isDirty);
    } else if (filter === 'missing_cover') {
      filtered = enriched.filter((i) => i.missingCover);
    } else if (filter === 'missing_meta') {
      filtered = enriched.filter((i) => i.missingMeta);
    } else if (filter === 'ignored') {
      filtered = enriched.filter((i) => i.metadataIgnored);
    }

    const total = filtered.length;
    const paginated = filtered.slice(Number(offset), Number(offset) + Number(limit));
    // Absolute paths are for admins; everyone else gets `folder` (relative to the library).
    await shapeItems(db, paginated, req.user);

    res.json({
      items: paginated,
      total,
      totalAll: allRows.length,
      totalDirty,
      totalMissingCover,
      totalMissingMeta,
      totalIgnored,
      sort
    });
  } catch (err) {
    serverError(req, res, err);
  }
});

// Stop (or resume) flagging missing metadata for the selected titles.
router.post('/admin/ignore-missing', requireEditor, handle(async (req, res) => {
  const { itemIds, ignored } = req.body;
  if (!Array.isArray(itemIds) || itemIds.length === 0 || itemIds.length > 5000 || !itemIds.every((id) => typeof id === 'string')) {
    return res.status(400).json({ error: 'itemIds array is required' });
  }
  if (typeof ignored !== 'boolean') {
    return res.status(400).json({ error: 'ignored must be true or false' });
  }
  const db = await getDb();
  let updated = 0;
  for (let i = 0; i < itemIds.length; i += 500) {
    const batch = itemIds.slice(i, i + 500);
    const result = await db.run(
      `UPDATE items SET metadata_ignored = ? WHERE id IN (${batch.map(() => '?').join(', ')})`,
      [ignored ? 1 : 0, ...batch]
    );
    updated += result.changes || 0;
  }
  logger.info('metadata', `${req.user.username} ${ignored ? 'ignored' : 'stopped ignoring'} missing metadata on ${updated} title(s)`);
  res.json({ updated, ignored });
}));

router.post('/admin/batch-clean-titles', requireEditor, async (req, res) => {
  const { itemIds } = req.body;
  if (!Array.isArray(itemIds) || itemIds.length === 0) {
    return res.status(400).json({ error: 'itemIds array is required' });
  }

  try {
    const db = await getDb();
    let updatedCount = 0;
    const results = [];

    for (const id of itemIds) {
      const item = await db.get('SELECT id, title, path, series, release_date, locked_fields FROM items WHERE id = ?', [id]);
      // A title someone typed and locked isn't tidied.
      if (!item || isLocked(item, 'title')) continue;

      const suggestion = suggestCleanTitle(item);
      const cleanTitle = suggestion?.title;
      const detectedYear = suggestion?.year;

      if (cleanTitle && cleanTitle !== item.title) {
        // A date someone cleared and locked stays empty.
        let releaseDate = item.release_date;
        if (!releaseDate && detectedYear && !isLocked(item, 'release_date')) {
          releaseDate = String(detectedYear);
        }

        await db.run(
          `UPDATE items SET ${unlessLocked('title', '?')}, ${unlessLocked('release_date', '?')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [cleanTitle, releaseDate, id]
        );
        updatedCount++;
        results.push({ id, oldTitle: item.title, newTitle: cleanTitle, year: detectedYear });
      }
    }

    logger.info('metadata', `Batch cleaned titles for ${updatedCount} item(s) by ${req.user.username}`);
    res.json({ message: `Cleaned ${updatedCount} title(s)`, updatedCount, results });
  } catch (err) {
    serverError(req, res, err);
  }
});

router.post('/admin/batch-match', requireEditor, async (req, res) => {
  const { itemIds, overwriteCovers = false, useCanonicalTitle = true } = req.body;
  if (!Array.isArray(itemIds) || itemIds.length === 0) {
    return res.status(400).json({ error: 'itemIds array is required' });
  }

  try {
    const db = await getDb();
    let matchedCount = 0;
    let skippedCount = 0;
    const results = [];
    const tmdbSeasonCache = new Map();
    const mangaDexCoverCache = new Map();

    for (const id of itemIds) {
      const item = await db.get('SELECT * FROM items WHERE id = ?', [id]);
      if (!item) {
        skippedCount++;
        continue;
      }

      try {
        const result = await matchItemMetadata(db, item, {
          overwriteCover: overwriteCovers,
          useCanonicalTitle,
          tmdbSeasonCache,
          mangaDexCoverCache
        });
        matchedCount++;
        results.push(result);
        await new Promise((resolve) => setTimeout(resolve, 100));
      } catch (err) {
        skippedCount++;
        results.push({
          id,
          originalTitle: item.title,
          cleanTitle: err.cleanTitle || item.title,
          success: false,
          reason: err.message
        });
      }
    }

    await shapeItems(db, results.map((r) => r.item).filter(Boolean), req.user);
    logger.info('metadata', `Batch metadata match finished: ${matchedCount} matched, ${skippedCount} skipped by ${req.user.username}`);
    res.json({
      message: `Matched ${matchedCount} of ${itemIds.length} item(s)`,
      total: itemIds.length,
      matched: matchedCount,
      skipped: skippedCount,
      results
    });
  } catch (err) {
    serverError(req, res, err);
  }
});

router.post('/admin/match-single/:itemId', requireEditor, handle(async (req, res) => {
  const { itemId } = req.params;
  const { overwriteCover = false, useCanonicalTitle = true } = req.body;

  const db = await getDb();
  const item = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  try {
    const result = await matchItemMetadata(db, item, {
      overwriteCover,
      useCanonicalTitle
    });
    res.json({ message: 'Item matched and updated', item: await shapeItem(db, result.item, req.user), matched: result.matched });
  } catch (err) {
    if (err.code === 'MISSING_API_KEY') {
      return sendError(req, res, 'P400', err.provider ? { message: err.message } : {});
    }
    if (err.code === 'PROVIDER_OFF') {
      return sendError(req, res, 'P404');
    }
    if (err.code === 'UNMATCHABLE_TYPE' || err.code === 'NO_METADATA_FOUND') {
      return res.status(404).json({ error: err.message, cleanTitle: err.cleanTitle, year: err.year });
    }
    throw err;
  }
}));

// ─── Saving edits ────────────────────────────────────────────────────────────────────────
// Both editors write only the fields a request carries, so a partial save leaves the rest
// alone. Every field written is locked, so a rescan or auto-match can't undo it; `locks`
// ({ title: false }) locks or unlocks fields explicitly. `expectedUpdatedAt` is the
// metadata_updated_at the editor loaded: if the title changed since, nothing is written and
// the answer is P407 with the current values.

const COVER_FAILED = 'The cover could not be downloaded, so the old one was kept.';

// Checked before anything is written: a refused save mustn't leave half its changes (or a
// new cover) behind. `single`: the fields only /apply takes.
function readEdit(body, { single = false } = {}) {
  const { volume, isbn, language, ageRating, expectedUpdatedAt } = body;
  let number = null;
  let isbnValue = null;
  if (single) {
    number = volume === undefined || volume === null || volume === '' ? null : Number(volume);
    if (number !== null && !(Number.isFinite(number) && number >= 0 && number < 100000)) {
      return { error: 'The number in the series must be a positive number' };
    }
    isbnValue = isbn ? normalizeIsbn(isbn) : null;
    if (isbn && !isbnValue) return { error: 'That ISBN is not valid. Check the digits (10 or 13).' };
  }
  const languageValue = language ? normalizeLanguage(language) : null;
  if (language && !languageValue) return { error: 'Language must be a language code such as "en" or "pt-BR".' };
  if (ageRating && !AGE_RATINGS.includes(ageRating)) {
    return { error: `Age rating must be one of: ${AGE_RATINGS.join(', ')}` };
  }
  if (expectedUpdatedAt != null && typeof expectedUpdatedAt !== 'string') {
    return { error: 'expectedUpdatedAt must be the metadata_updated_at the item was loaded with' };
  }
  const locks = readLockRequest(body.locks);
  if (locks.error) return { error: locks.error };
  // An empty stamp is a client that has none, not one that matches nothing.
  return { number, isbnValue, languageValue, locks, expected: expectedUpdatedAt || null };
}

const joinList = (value) => (Array.isArray(value) ? value.join(', ') : (value || null));

// [column, value] for each field present; column names are also the lock names.
function editColumns(values, edit) {
  const columns = [];
  if (values.title) columns.push(['title', values.title]);
  if (values.author !== undefined) columns.push(['author', values.author || null]);
  if (values.artists !== undefined) columns.push(['artists', values.artists || null]);
  if (values.series !== undefined) columns.push(['series', values.series || null]);
  if (values.volume !== undefined) columns.push(['volume', edit.number]);
  if (values.description !== undefined) columns.push(['description', values.description || null]);
  if (values.releaseDate !== undefined) columns.push(['release_date', values.releaseDate || null]);
  if (values.genres !== undefined) columns.push(['genres', joinList(values.genres)]);
  if (values.themes !== undefined) columns.push(['themes', joinList(values.themes)]);
  if (values.publisher !== undefined) columns.push(['publisher', values.publisher || null]);
  if (values.status !== undefined) columns.push(['status', values.status || null]);
  if (values.isbn !== undefined) columns.push(['isbn', edit.isbnValue]);
  if (values.language !== undefined) columns.push(['language', edit.languageValue]);
  if (values.ageRating !== undefined) columns.push(['age_rating', values.ageRating || null]);
  return columns;
}

// A TMDB result's score, kept as the world rating.
function tmdbRating(source, rating, votes) {
  if (source !== 'tmdb' || typeof rating !== 'number' || rating < 0 || rating > 10) return null;
  return { rating, votes: Number.isInteger(votes) ? votes : null };
}

function hasChanges({ columns, cover, rating }, locks) {
  return columns.length > 0 || !!cover || !!rating || locks.add.length > 0 || locks.remove.length > 0;
}

/**
 * One UPDATE for an edit: its columns, cover and rating, and the fields it locks. With
 * `expected`, only written if the row is still the one the editor loaded; returns whether
 * it was.
 */
async function writeEdit(db, item, { columns, cover, rating }, locks, expected = null) {
  const sets = columns.map(([column]) => `${column} = ?`);
  const params = columns.map(([, value]) => value);
  // An 'upload' cover is protected even without its lock, so unlocking the cover also drops
  // that mark ('provider': real art, but replaceable), or nothing could replace it again.
  const unlockCover = locks.remove.includes('cover');
  if (cover) {
    sets.push('cover_path = ?', 'cover_source = ?');
    params.push(cover.path, unlockCover && cover.source === 'upload' ? 'provider' : cover.source);
  } else if (unlockCover) {
    sets.push("cover_source = CASE WHEN cover_source = 'upload' THEN 'provider' ELSE cover_source END");
  }
  if (rating) {
    sets.push('external_rating = ?', 'external_rating_votes = ?', "external_rating_source = 'tmdb'", 'external_rating_checked_at = CURRENT_TIMESTAMP');
    params.push(rating.rating, rating.votes);
  }
  const written = columns.map(([column]) => column);
  if (cover?.lock) written.push('cover');
  sets.push('locked_fields = ?');
  params.push(serializeLocks(mergeLocks(item.locked_fields, { add: [...written, ...locks.add], remove: locks.remove })));
  sets.push(`metadata_updated_at = ${METADATA_STAMP}`, 'updated_at = CURRENT_TIMESTAMP');

  let where = 'id = ?';
  params.push(item.id);
  if (expected != null) {
    where += ' AND (metadata_updated_at IS ? OR updated_at IS ?)';
    params.push(expected, expected);
  }
  const result = await db.run(`UPDATE items SET ${sets.join(', ')} WHERE ${where}`, params);
  return result.changes > 0;
}

// The editor's copy is out of date. Either stamp is accepted, so a client that only knows
// updated_at still works (it may see a conflict for a chapter edit or rescan as well).
function changedSince(item, expected) {
  return expected != null && expected !== item.metadata_updated_at && expected !== item.updated_at;
}

async function sendConflict(req, res, db, itemId) {
  const current = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
  return sendError(req, res, 'P407', { extra: { item: current ? await shapeItem(db, current, req.user) : null } });
}

async function fetchCoverJpeg(url) {
  return coverJpeg(await downloadCoverBuffer(url));
}

// A new cover is staged beside the one in use and only put in place once the save is written,
// so a refused or failed save leaves the cover on disk as it was.
function stageCover(itemId, jpeg, source, lock) {
  try {
    const staged = stageCoverFile(itemId, jpeg);
    return { staged, path: staged.filename, source, lock };
  } catch (err) {
    logger.warn('metadata', `Could not save the cover for ${itemId}: ${oneLine(err.message)}`);
    return null;
  }
}

function placeCover(plan) {
  const staged = plan.cover?.staged;
  if (!staged) return;
  plan.cover.staged = null;
  try {
    commitCoverFile(staged);
  } catch (err) {
    logger.warn('metadata', `Could not save the cover for ${staged.itemId}: ${oneLine(err.message)}`);
    plan.coverError = true;
  }
}

function dropCover(plan) {
  discardCoverFile(plan.cover?.staged);
  if (plan.cover) plan.cover.staged = null;
}

router.post('/apply/:itemId', requireEditor, handle(async (req, res) => {
  const { itemId } = req.params;
  const body = req.body || {};
  const { coverUrl, source, rating, externalId } = body;

  const edit = readEdit(body, { single: true });
  if (edit.error) return res.status(400).json({ error: edit.error });
  const plan = { columns: editColumns(body, edit), cover: null, rating: tmdbRating(source, rating, body.ratingVotes) };
  if (!coverUrl && !hasChanges(plan, edit.locks)) {
    return res.status(400).json({ error: 'No metadata fields provided to apply' });
  }

  const db = await getDb();
  let item = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  if (changedSince(item, edit.expected)) return sendConflict(req, res, db, itemId);

  if (coverUrl) {
    try {
      // Google Books search results only link a thumbnail; the full record has larger sizes.
      const full = source === 'google-books' && externalId
        ? await fetchBookDetails({ source, externalId, coverUrl })
        : null;
      plan.cover = { jpeg: await fetchCoverJpeg(full?.coverUrl || coverUrl), source: 'upload', lock: true };
    } catch (err) {
      logger.warn('metadata', `Cover for item ${itemId} could not be downloaded: ${oneLine(err.message)}`);
      plan.coverError = true;
    }
  }

  // The download takes a while; read the row again so a save made meanwhile is seen.
  item = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
  if (!item) return res.status(404).json({ error: 'Item not found' });
  if (changedSince(item, edit.expected)) return sendConflict(req, res, db, itemId);

  if (hasChanges(plan, edit.locks)) {
    if (plan.cover) {
      plan.cover = stageCover(itemId, plan.cover.jpeg, plan.cover.source, plan.cover.lock);
      if (!plan.cover) plan.coverError = true;
    }
    let saved = false;
    try {
      saved = await writeEdit(db, item, plan, edit.locks, edit.expected);
    } finally {
      if (!saved) dropCover(plan);
    }
    if (!saved) return sendConflict(req, res, db, itemId);
    placeCover(plan);
  }

  const updated = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
  // A TMDB pick: the title page's cast and crew follow the title that was chosen.
  if (source === 'tmdb' && externalId) await resetCredits(db, updated, externalId);
  if (source === 'anilist' && externalId) await rememberAniListIds(db, updated, externalId, body.malId);
  const answer = { message: 'Metadata updated', item: await shapeItem(db, updated, req.user) };
  if (plan.coverError) answer.coverError = COVER_FAILED;
  res.json(answer);
}));

async function loadItems(db, ids) {
  const rows = [];
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500);
    rows.push(...await db.all(`SELECT * FROM items WHERE id IN (${batch.map(() => '?').join(', ')})`, batch));
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return [...new Set(ids)].map((id) => byId.get(id)).filter(Boolean);
}

// A series editor loads every entry; any of them saved since (a newer stamp than the newest
// it saw) is a conflict.
function seriesChangedSince(items, expected) {
  return expected != null && items.some((item) => (item.metadata_updated_at || '') > expected);
}

function sendSeriesConflict(req, res, items) {
  return sendError(req, res, 'P407', { extra: { metadata_updated_at: newestMetadataStamp(items) } });
}

// Ids one series save can take; each may download a cover.
const MAX_SERIES_IDS = 5000;

/**
 * A new series name sent with every entry the series editor lists (GET /items/series/:name)
 * renames the whole series: its extras and the entries hidden from the editor follow, and so
 * do its settings, Kids Mode allowance and people's hide rules. A set of titles picked from a
 * longer series only renames those titles.
 */
async function wholeSeriesRename(db, user, items, body) {
  if (body.series === undefined || !items.length) return null;
  const newName = body.series || null;
  if (newName !== null && typeof newName !== 'string') return null;
  const { series: oldName, library_id: libraryId, media_type: mediaType } = items[0];
  if (!oldName || newName === oldName) return null;
  if (!items.every((i) => i.series === oldName && i.library_id === libraryId && i.media_type === mediaType)) return null;
  const listed = await db.all(
    `SELECT i.id FROM items i
      WHERE i.series = ? AND i.library_id = ? AND i.media_type = ? AND i.extra_type IS NULL
        AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
        ${accessSql(user, 'i', { includeOffloaded: true })}`,
    [oldName, libraryId, mediaType, user.id]
  );
  const sent = new Set(items.map((i) => i.id));
  const whole = listed.length === sent.size && listed.every((r) => sent.has(r.id));
  return whole ? { oldName, newName, libraryId, mediaType } : null;
}

async function renameWholeSeries(db, { oldName, newName, libraryId, mediaType }) {
  // Clearing the name: titles an admin chose by this series stay chosen one by one.
  if (!newName) await expandAccessSeries(db, { libraryId, mediaType, name: oldName });
  await db.run(
    `UPDATE items SET series = ?, ${addLockSql('series')}, metadata_updated_at = ${METADATA_STAMP}, updated_at = CURRENT_TIMESTAMP
      WHERE library_id = ? AND media_type = ? AND series = ?`,
    [newName, libraryId, mediaType, oldName]
  );
  if (newName) {
    // Where the new name already has settings or an allowance of its own, those are kept.
    await db.run('UPDATE OR IGNORE series_settings SET series_name = ?, title_override = NULL WHERE library_id = ? AND series_name = ?', [newName, libraryId, oldName]);
    await db.run('UPDATE OR IGNORE kids_titles SET series = ? WHERE library_id = ? AND series = ?', [newName, libraryId, oldName]);
    await db.run(
      "UPDATE OR IGNORE user_hidden_rules SET value = ? WHERE kind = 'series' AND library_id = ? AND value = ? COLLATE NOCASE",
      [newName, libraryId, oldName]
    );
    await db.run(
      "DELETE FROM user_hidden_rules WHERE kind = 'series' AND library_id = ? AND value = ? COLLATE NOCASE AND value != ?",
      [libraryId, oldName, newName]
    );
    // A rule for every library still names the old spelling, which other libraries may use, so
    // this library gets a rule of its own for the new name.
    const everywhere = await db.all(
      `SELECT user_id FROM user_hidden_rules
        WHERE kind = 'series' AND library_id = '' AND value = ? COLLATE NOCASE AND NOT (? = ? COLLATE NOCASE)`,
      [oldName, newName, oldName]
    );
    for (const { user_id: userId } of everywhere) {
      await db.run(
        "INSERT OR IGNORE INTO user_hidden_rules (id, user_id, kind, library_id, value) VALUES (?, ?, 'series', ?, ?)",
        [crypto.randomUUID(), userId, libraryId, newName]
      );
    }
  }
  await db.run('DELETE FROM series_settings WHERE library_id = ? AND series_name = ?', [libraryId, oldName]);
  await db.run('DELETE FROM kids_titles WHERE library_id = ? AND series = ?', [libraryId, oldName]);
  await renameAccessSeries(db, libraryId, oldName, newName);
}

// Apply a result or edited fields across every volume/episode of a series. Episode details
// from a TMDB pick, and MangaDex covers per volume, replace the shared values.
router.post('/apply-series', requireEditor, handle(async (req, res) => {
  const body = req.body || {};
  const { applyToIds, series, coverUrl, source, rating, ratingVotes, externalId, syncEpisodes = true } = body;

  if (!Array.isArray(applyToIds) || applyToIds.length === 0) {
    return res.status(400).json({ error: 'applyToIds array is required' });
  }
  if (applyToIds.length > MAX_SERIES_IDS) {
    return res.status(400).json({ error: `Apply to at most ${MAX_SERIES_IDS} items at once` });
  }
  const edit = readEdit(body);
  if (edit.error) return res.status(400).json({ error: edit.error });

  const db = await getDb();
  const ids = applyToIds.filter((id) => typeof id === 'string');
  let items = await loadItems(db, ids);
  if (seriesChangedSince(items, edit.expected)) return sendSeriesConflict(req, res, items);

  // Everything is fetched before anything is written.
  let sharedCover = null;
  if (coverUrl) {
    try {
      sharedCover = await fetchCoverJpeg(coverUrl);
    } catch (err) {
      logger.warn('metadata', `Series cover could not be downloaded: ${oneLine(err.message)}`);
    }
  }
  const volumeCovers = source === 'mangadex' && externalId ? await fetchMangaDexVolumeCovers(externalId) : null;
  const seasonCache = new Map();
  const plans = new Map();
  // Cover URL -> a file already staged from it (null when it failed), so volumes that share a
  // cover download it once and only one image is held in memory at a time.
  const fetched = new Map();
  const coverFrom = async (url, itemId, coverSource, lock) => {
    const first = fetched.get(url);
    if (first === null) return null;
    let jpeg;
    try {
      jpeg = first ? fs.readFileSync(first) : await fetchCoverJpeg(url);
    } catch (e) {
      fetched.set(url, null);
      return null;
    }
    const cover = stageCover(itemId, jpeg, coverSource, lock);
    if (!first) fetched.set(url, cover ? cover.staged.tempPath : null);
    return cover;
  };

  try {
    for (const item of items) {
      const values = { ...body, title: undefined, volume: undefined, isbn: undefined };
      const plan = { cover: null, rating: tmdbRating(source, rating, ratingVotes) };
      plans.set(item.id, plan);

      const volumeCoverUrl = volumeCovers && item.volume != null
        ? volumeCovers.get(String(item.volume)) || volumeCovers.get(String(Math.floor(item.volume)))
        : null;
      // The series cover stands in for a volume cover that fails.
      if (volumeCoverUrl) plan.cover = await coverFrom(volumeCoverUrl, item.id, 'upload', true);
      if (!plan.cover && sharedCover) plan.cover = stageCover(item.id, sharedCover, 'upload', true);
      if (!plan.cover && (coverUrl || volumeCoverUrl)) plan.coverError = true;

      const isTv = item.media_type === 'show' || item.media_type === 'anime';
      if (isTv && source === 'tmdb' && externalId && syncEpisodes) {
        let { season, episode } = parseMediaTitle(path.basename(item.path));
        if (season == null || episode == null) ({ season, episode } = seasonEpisodeFromVolume(item.volume) || {});
        const ep = season != null && episode != null
          ? await fetchTmdbEpisode(externalId, season, episode, null, seasonCache)
          : null;
        if (ep) {
          // An episode's own locked fields keep what a person set for that episode, and the series
          // value meant to be replaced by each episode's doesn't stand in for it either.
          for (const [field, key, value] of [
            ['title', 'title', ep.name], ['description', 'description', ep.overview], ['release_date', 'releaseDate', ep.airDate],
            ['author', 'author', ep.director], ['artists', 'artists', ep.cast]
          ]) {
            if (isLocked(item, field)) delete values[key];
            else if (value) values[key] = value;
          }
          if (ep.rating != null) plan.rating = tmdbRating('tmdb', ep.rating, ep.ratingVotes);
          // A still is only a stand-in, so it never replaces art a person chose for the episode.
          if (ep.stillUrl && !plan.cover && !coverProtected(item)) {
            plan.cover = await coverFrom(ep.stillUrl, item.id, 'tmdb', false);
          }
        }
      } else if (item.media_type === 'manga' && item.volume != null && series && series !== item.series) {
        // A volume title someone typed and locked stays. The generated one is locked too when
        // written, so a title still in that shape follows the new name.
        const generated = item.series ? `${item.series}, Vol. ${item.volume}` : null;
        if (!isLocked(item, 'title') || item.title === generated) values.title = `${series}, Vol. ${item.volume}`;
      }

      plan.columns = editColumns(values, edit);
    }

    // The downloads took a while; read the rows again so a save made meanwhile is seen.
    items = await loadItems(db, ids);
    if (seriesChangedSince(items, edit.expected)) return sendSeriesConflict(req, res, items);

    const changed = items.filter((item) => plans.has(item.id) && hasChanges(plans.get(item.id), edit.locks));

    await db.run('BEGIN TRANSACTION');
    try {
      const rename = await wholeSeriesRename(db, req.user, items, body);
      for (const item of changed) await writeEdit(db, item, plans.get(item.id), edit.locks);
      if (rename) await renameWholeSeries(db, rename);
      if ((source === 'tmdb' || source === 'anilist') && externalId) {
        // Read back as saved, so episodes are found under the name they have now. One reset
        // covers a whole show.
        const reset = new Set();
        for (const saved of await loadItems(db, changed.map((item) => item.id))) {
          const key = saved.media_type !== 'movie' && saved.series ? `${saved.media_type}\n${saved.library_id}\n${saved.series}` : saved.id;
          if (reset.has(key)) continue;
          reset.add(key);
          if (source === 'tmdb') await resetCredits(db, saved, externalId);
          else await rememberAniListIds(db, saved, externalId, body.malId);
        }
      }
      await db.run('COMMIT');
    } catch (err) {
      await db.run('ROLLBACK');
      throw err;
    }
    for (const item of changed) placeCover(plans.get(item.id));

    let coverErrors = 0;
    for (const plan of plans.values()) if (plan.coverError) coverErrors++;
    const updatedCount = changed.length;
    res.json({ message: `Updated ${updatedCount} items in series`, updatedCount, coverErrors });
  } finally {
    for (const plan of plans.values()) dropCover(plan);
  }
}));

export default router;
