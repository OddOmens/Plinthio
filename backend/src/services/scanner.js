import fs from 'fs';
import { pdfInfo, extractPdfCover } from './pdf.js';
import path from 'path';
import crypto from 'crypto';
import { getDb } from '../config/database.js';
import { extractAudiobookMetadata, extractMangaMetadata, extractBookMetadata, extractVideoMetadata } from './metadata.js';
import { logger, oneLine } from './logger.js';
import { PlinthioError, codeForFsError } from '../errors.js';
import { config } from '../config/env.js';
import { clearCoverCaches } from './thumbnails.js';
import { fetchVideoArtwork, isVideoArtworkAvailable } from './artwork.js';
import sharp from 'sharp';
import { extractVideoFrameCover, FRAME_LEGACY_WIDTH } from './videoFrame.js';
import { placeCover } from './coverFile.js';
import { backfillMovieCredits } from './credits.js';
import { markArrivedRequests } from './requestAutomation.js';
import { findCoverInFolder, looksLikeImage } from '../utils/imageFile.js';
import { parseMediaTitle } from './titleCleaner.js';
import { classifyExtras } from './extras.js';
import { BOOK_META_VERSION, sidecarMtime } from './bookMetadata.js';
import { getLibraryRoots, realPathInRoots } from '../utils/libraryPath.js';
import { probeFormatName, isScriptFormat } from './probe.js';
import { queueNewVideos } from './compat.js';
import { findPartGroups, buildJoined, sweepJoined, joinedFileFor } from './joinedAudio.js';
import { VIDEO_EXTS } from './subtitles.js';
import { fileProviderIds, hasProviderIdTag, stripProviderIdTags } from './providerIds.js';
import { VIDEO_MEDIA_TYPES } from '../config/mediaTypes.js';
import { AUDIO_EXTS, COMIC_EXTS as MANGA_EXTS, BOOK_EXTS } from '../utils/extensions.js';
import { coverProtected, isLocked, lockedSql, unlessLocked, METADATA_STAMP, COVER_PROTECTED_SQL } from './metadataLocks.js';
import { renameAccessSeries } from './folderAccess.js';
import { MUSIC_EXTS, extractMusicMetadata, saveMusicFields, rebuildMusicIndex } from './music.js';

// Per-library lock so the same library isn't walked twice at once (double inserts, prune races).
const scanningLibraryIds = new Set();

export function isLibraryScanning(libraryId) {
  return scanningLibraryIds.has(libraryId);
}

export async function scanLibrary(libraryId) {
  if (scanningLibraryIds.has(libraryId)) {
    logger.warn('scan', `Scan already running for library ${libraryId}, skipping trigger request`);
    return { status: 'busy' };
  }

  scanningLibraryIds.add(libraryId);
  const db = await getDb();

  try {
    const library = await db.get('SELECT * FROM libraries WHERE id = ?', [libraryId]);
    if (!library) {
      throw new PlinthioError('P002', `Library ${libraryId} not found`);
    }

    logger.info('scan', `Starting scan for library "${library.name}" (${library.type})`, { path: library.path });
    if (!fs.existsSync(library.path)) {
      throw new PlinthioError('P200', `Media folder "${library.name}" does not exist: ${library.path}`);
    }
    // walkDirectory skips unreadable folders, so check the root explicitly or an unreadable
    // drive would look like an empty library.
    try {
      fs.readdirSync(library.path);
    } catch (err) {
      throw new PlinthioError(
        codeForFsError(err) || 'P000',
        `Could not read the "${library.name}" folder (${err.code || err.message}): ${library.path}`,
        { cause: err }
      );
    }

    // Symlinks are only followed into library roots (utils/libraryPath.js); read fresh.
    const roots = await getLibraryRoots({ fresh: true });
    const files = [];
    const skippedLinks = { count: 0 };
    walkDirectory(library.path, library.type, files, new Set(), roots, skippedLinks);
    logger.info('scan', `Discovered ${files.length} candidate media files in "${library.name}"`);
    if (skippedLinks.count > 0) {
      logger.warn('scan',
        `Skipped ${skippedLinks.count} symlink(s) in "${library.name}" that point outside every media folder. ` +
        'If they lead to media you keep elsewhere on purpose, add that folder as a media folder or list it in SYMLINK_ALLOWED_ROOTS.');
    }

    // Extras (trailers etc.) are catalogued but kept off the shelf.
    const extras = classifyExtras(files, library.path, library.type);

    // Snapshot to detect renamed/moved files rather than adding duplicates.
    const dbItemsBefore = await db.all(`SELECT id, path, file_size, format, total_pages, cover_path, cover_source, locked_fields, media_type,
      title, author, series, volume, offloaded_at, extra_type, book_meta_version, opf_mtime, tmdb_id, imdb_id, tvdb_id, file_ids, audio_parts
      FROM items WHERE library_id = ?`, [libraryId]);
    // An unmounted drive leaves an empty mount point; refuse rather than mark everything missing.
    if (files.length === 0 && dbItemsBefore.length > 0) {
      throw new PlinthioError(
        'P201',
        `"${library.name}" folder is empty but the catalog has ${dbItemsBefore.length} item(s) — ` +
        (skippedLinks.count > 0
          ? `${skippedLinks.count} symlink(s) in it point outside every media folder and were skipped (see SYMLINK_ALLOWED_ROOTS). `
          : 'is the drive mounted? ') +
        'Scan skipped so nothing was removed.'
      );
    }
    const dbItemsById = new Map(dbItemsBefore.map((i) => [i.id, i]));
    // Also by path: a re-linked file keeps its old id, which isn't the hash of its new path.
    const dbItemsByPath = new Map(dbItemsBefore.map((i) => [i.path, i]));
    const discoveredPathSet = new Set(files);

    // An audiobook in parts is one title: its first part stands for it and plays a joined copy
    // (services/joinedAudio.js). The other parts aren't titles, so rows they had go missing.
    // Podcast episodes are separate titles, however alike their names.
    // Music: every file is its own track (an album is many files, not one book in parts).
    const partGroups = ['podcasts', 'music'].includes(library.type) ? new Map() : await findPartGroups(files);
    const laterParts = new Set();
    for (const [first, group] of [...partGroups]) {
      try {
        group.joined = await buildJoined(group);
      } catch (err) {
        logger.warn('scan', `Could not join the parts in "${oneLine(path.dirname(first))}", so they're listed one by one: ${oneLine(err.message)}`);
        partGroups.delete(first);
        continue;
      }
      for (const part of group.parts.slice(1)) {
        laterParts.add(part.path);
        discoveredPathSet.delete(part.path);
      }
    }

    // Orphaned rows keyed by filename + size; only an unambiguous match is re-linked.
    const orphanedByKey = new Map();
    for (const item of dbItemsBefore) {
      if (!discoveredPathSet.has(item.path)) {
        const key = `${path.basename(item.path)}::${item.file_size}`;
        if (!orphanedByKey.has(key)) orphanedByKey.set(key, []);
        orphanedByKey.get(key).push(item);
      }
    }
    const claimedOrphanIds = new Set();

    // A new file matching a gone offloaded title (same episode/volume/film) takes over its row and history.
    const offloadedGone = dbItemsBefore.filter((i) => i.offloaded_at && !discoveredPathSet.has(i.path));
    const offloadedMatch = (mediaType, meta) => {
      const found = offloadedGone.filter((c) => !claimedOrphanIds.has(c.id) && c.media_type === mediaType && (
        meta.series && meta.volume != null
          ? c.series === meta.series && c.volume === meta.volume
          : mediaType === 'movie' && (c.title || '').toLowerCase() === (meta.title || '').toLowerCase()
      ));
      return found.length === 1 ? found[0] : null;
    };

    // A file that replaced a gone one under a new name and size (an upgrade by a download
    // manager) takes over its row, so edits, art and history stay. Only when exactly one gone
    // row is the same title: an episode with the same number and series (or, for a series a
    // person renamed, the same show folder), or a film with the same provider id. Ids both
    // sides know must agree.
    const goneRows = dbItemsBefore.filter((i) => !discoveredPathSet.has(i.path) && !i.extra_type);
    const showFolder = (p) => {
      const [top, ...rest] = path.relative(library.path, p).split(path.sep);
      return rest.length && top && top !== '..' ? top : null;
    };
    const upgradedMatch = (mediaType, meta, onDisk, filePath) => {
      if (!VIDEO_MEDIA_TYPES.includes(mediaType)) return null;
      const ids = onDisk?.ids() || null;
      const idsAgree = (c) => !ids || ['tmdb', 'imdb', 'tvdb'].every((kind) =>
        !ids[kind] || !c[`${kind}_id`] || String(c[`${kind}_id`]).toLowerCase() === ids[kind]);
      let same;
      if (mediaType === 'movie') {
        if (!ids?.tmdb && !ids?.imdb) return null;
        same = (c) => (ids.tmdb && String(c.tmdb_id || '') === ids.tmdb) || (ids.imdb && String(c.imdb_id || '').toLowerCase() === ids.imdb);
      } else {
        if (!meta.series || meta.volume == null) return null;
        const key = seriesKey(meta.series);
        const folder = showFolder(filePath);
        same = (c) => c.volume === meta.volume && !!c.series && (
          seriesKey(c.series) === key || (!!folder && isLocked(c, 'series') && showFolder(c.path) === folder)
        );
      }
      const found = goneRows.filter((c) => !claimedOrphanIds.has(c.id) && c.media_type === mediaType && same(c) && idsAgree(c));
      return found.length === 1 ? found[0] : null;
    };

    // Ids the files carry (name tags, .nfo); extras sit in their film's folder and have none of their own.
    const videoType = library.type === 'shows' ? 'show' : (library.type === 'anime' ? 'anime' : 'movie');
    const nfoFolders = new Map();
    const idsOnDisk = (filePath) => (extras.has(filePath)
      ? null
      : fileProviderIds(filePath, videoType, library.path, nfoFolders));
    let identified = 0;

    let added = 0;
    // Added or changed files, for "Convert new videos automatically".
    const changedIds = [];
    let updated = 0;
    let renamed = 0;

    for (const filePath of files) {
      if (laterParts.has(filePath)) continue;
      const ext = path.extname(filePath).toLowerCase();
      const stats = fs.statSync(filePath);
      const group = partGroups.get(filePath) || null;
      // A book in parts is the size of all of them, so a changed part re-reads it.
      const fileSize = group ? group.totalSize : stats.size;
      const audioParts = group
        ? JSON.stringify({ file: group.joined.file, parts: group.parts.length, signature: group.signature })
        : null;

      const computedId = crypto.createHash('md5').update(filePath).digest('hex');

      let itemId = dbItemsById.has(computedId) ? computedId : (dbItemsByPath.get(filePath)?.id || computedId);
      let isRename = false;

      if (!dbItemsById.has(itemId)) {
        const key = `${path.basename(filePath)}::${stats.size}`;
        const candidates = (orphanedByKey.get(key) || []).filter((c) => !claimedOrphanIds.has(c.id));
        if (candidates.length === 1) {
          itemId = candidates[0].id;
          claimedOrphanIds.add(itemId);
          isRename = true;
        }
      }

      let existing = dbItemsById.get(itemId) || null;

      // Unchanged size at the same path: skip re-extraction.
      const sameParts = group
        ? JSON.parse(existing?.audio_parts || '{}').signature === group.signature
        : !existing?.audio_parts;
      if (existing && !isRename && existing.file_size === fileSize && sameParts) {
        // PDFs without a page count get one (and a page-one cover if none); edited fields are kept.
        if (ext === '.pdf' && !existing.total_pages) {
          try {
            const { pages } = await pdfInfo(filePath);
            const cover = existing.cover_path ? null : await extractPdfCover(filePath, itemId);
            if (pages) {
              await db.run('UPDATE items SET total_pages = ?, cover_path = COALESCE(?, cover_path), updated_at = CURRENT_TIMESTAMP WHERE id = ?', [pages, cover, itemId]);
              if (cover) clearCoverCaches(itemId);
            }
          } catch (err) { /* no poppler: stays as it was */ }
        }
        // Fill empty fields once for books read by an older extractor version.
        if (BOOK_EXTS.has(ext) && existing.media_type === 'book' && (existing.book_meta_version || 0) < BOOK_META_VERSION) {
          await refreshBookMetadata(db, itemId, filePath);
        }
        // Edited in Calibre since the last scan: Calibre's metadata.opf is the record.
        if (BOOK_EXTS.has(ext) && existing.media_type === 'book') {
          const mtime = sidecarMtime(filePath);
          if (mtime && mtime !== existing.opf_mtime) await applyCalibreEdits(db, itemId, filePath, existing.opf_mtime == null);
        }
        if (VIDEO_EXTS.has(ext) && VIDEO_MEDIA_TYPES.includes(existing.media_type)) {
          if (await applyFileIds(db, existing, idsOnDisk(filePath))) identified++;
        }
        continue;
      }

      let meta = null;
      let mediaType = 'book';
      // A changed file is read again, but art a person uploaded or locked stays.
      const current = existing ? await db.get('SELECT cover_path, cover_source, locked_fields FROM items WHERE id = ?', [itemId]) : null;
      const writeCover = !(current && keepsCover(current));
      // Asked again right before art is stored, since reading the file can take minutes.
      const keep = existing ? () => keepsCoverNow(db, itemId) : null;

      // Refuse playlists/scripts disguised as media (ffmpeg would open whatever they list).
      // Only text-looking files are probed, since real media is binary.
      if ((AUDIO_EXTS.has(ext) || MUSIC_EXTS.has(ext) || VIDEO_EXTS.has(ext)) && startsLikeText(filePath)) {
        const format = await probeFormatName(filePath);
        if (format === '' || isScriptFormat(format)) {
          logger.warn('scan', `Skipped "${filePath}": it is a playlist or script, not a media file`);
          discoveredPathSet.delete(filePath);
          continue;
        }
      }

      if (library.type === 'music' && MUSIC_EXTS.has(ext)) {
        mediaType = 'music';
        meta = await extractMusicMetadata(filePath, itemId, { libraryPath: library.path });
      } else if (AUDIO_EXTS.has(ext) && library.type === 'podcasts') {
        mediaType = 'podcast';
        meta = await podcastEpisodeMeta(db, library, filePath, await extractAudiobookMetadata(filePath, itemId, { writeCover, keep }));
      } else if (AUDIO_EXTS.has(ext)) {
        mediaType = 'audiobook';
        meta = await extractAudiobookMetadata(filePath, itemId, { writeCover, keep });
        if (group) {
          // Named for the book (the parts' shared album, else their folder), not "Part 1".
          meta.title = group.album || path.basename(path.dirname(filePath));
          meta.series = null;
          meta.volume = null;
          meta.duration = group.joined.duration;
        }
      } else if (MANGA_EXTS.has(ext)) {
        mediaType = 'manga';
        meta = await extractMangaMetadata(filePath, itemId, { writeCover, keep });
      } else if (BOOK_EXTS.has(ext)) {
        mediaType = 'book';
        meta = await extractBookMetadata(filePath, itemId, { writeCover, keep });
      } else if (VIDEO_EXTS.has(ext)) {
        if (library.type === 'shows') mediaType = 'show';
        else if (library.type === 'anime') mediaType = 'anime';
        else mediaType = 'movie';
        meta = await extractVideoMetadata(filePath, itemId, mediaType, { writeCover, keep });
      }

      if (!meta) continue;

      // Best-effort TMDB poster fallback for video. Extras get a frame from the clip later instead.
      if (extras.has(filePath)) meta.coverPath = null;
      let coverSource = meta.coverPath ? 'folder' : null;
      const onDisk = VIDEO_EXTS.has(ext) ? idsOnDisk(filePath) : null;
      if (writeCover && !meta.coverPath && VIDEO_MEDIA_TYPES.includes(mediaType) && !extras.has(filePath)) {
        const parsedFile = parseMediaTitle(path.basename(filePath));
        meta.coverPath = await fetchVideoArtwork({
          itemId,
          title: meta.title,
          series: meta.series,
          mediaType,
          year: parsedFile.year,
          tmdbId: onDisk?.ids().tmdb,
          keep
        });
        if (meta.coverPath) coverSource = 'tmdb';
      }

      const format = group ? group.joined.ext : ext.replace('.', '');

      if (!existing) {
        const back = offloadedMatch(mediaType, meta) || (!extras.has(filePath) && upgradedMatch(mediaType, meta, onDisk, filePath));
        if (back) {
          itemId = back.id;
          existing = back;
          isRename = true;
          claimedOrphanIds.add(back.id);
          // The art just read was saved under the new file's id; the row taken over may keep its own.
          if (meta.coverPath && meta.coverPath !== back.cover_path && keepsCover(back)) {
            try { fs.unlinkSync(path.join(config.coversDir, meta.coverPath)); } catch (e) { /* already gone */ }
            meta.coverPath = null;
            coverSource = null;
          }
        }
      }

      if (existing) {
        const replacingProtected = coverProtected(current || existing);
        await db.run(
          `UPDATE items SET
            ${unlessLocked('title', '?')}, ${unlessLocked('author', '?')},
            -- A film grouped into its TMDB collection keeps it; the file never names one. A
            -- book whose file names no series keeps the one set by hand.
            series = CASE WHEN ${lockedSql('series')} OR (media_type IN ('movie', 'book') AND ? IS NULL) THEN series ELSE ? END,
            volume = CASE WHEN ${lockedSql('volume')} OR (media_type = 'book' AND ? IS NULL) THEN volume ELSE ? END,
            path = ?, missing_since = NULL,
            -- A file with no art of its own keeps the cover it had, and art uploaded while the
            -- file was read stays (protected art whose file had gone is replaced on purpose).
            cover_path = CASE WHEN ${COVER_PROTECTED_SQL} AND NOT ? THEN cover_path ELSE COALESCE(?, cover_path) END,
            cover_source = CASE WHEN (${COVER_PROTECTED_SQL} AND NOT ?) OR ? IS NULL THEN cover_source ELSE ? END,
            ${meta.coverPath ? `metadata_updated_at = ${METADATA_STAMP},` : ''}
            -- A file for an offloaded title that had gone means it's back; one offloaded
            -- ahead of deleting its file (never gone) stays offloaded.
            offloaded_at = CASE WHEN missing_since IS NOT NULL OR ? THEN NULL ELSE offloaded_at END,
            -- KOReader's document ids are hashes of the file and its name (routes/kosync.js).
            koreader_hash = NULL, koreader_name_hash = NULL,
            duration = ?, total_pages = ?, file_size = ?, format = ?, audio_parts = ?,
            -- Chapters are probed again from the new file.
            chapters_json = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [
            meta.title,
            meta.author,
            meta.series,
            meta.series,
            meta.volume,
            meta.volume,
            filePath,
            replacingProtected ? 1 : 0,
            meta.coverPath,
            replacingProtected ? 1 : 0,
            meta.coverPath,
            coverSource,
            isRename ? 1 : 0,
            meta.duration || 0,
            meta.totalPages || 0,
            fileSize,
            format,
            audioParts,
            itemId
          ]
        );
        if (mediaType === 'book') await saveBookFields(db, itemId, meta);
        if (mediaType === 'podcast') await savePodcastFields(db, itemId, meta);
        if (mediaType === 'music') await saveMusicFields(db, itemId, meta);
        const locks = current?.locked_fields ?? existing.locked_fields;
        if (await applyFileIds(db, { ...existing, locked_fields: locks, title: meta.title, author: meta.author }, onDisk)) identified++;
        updated++;
        changedIds.push(itemId);
        if (isRename) renamed++;

        clearCoverCaches(itemId);
      } else {
        await db.run(
          `INSERT INTO items
            (id, library_id, title, author, series, volume, path, cover_path, cover_source, media_type, duration, total_pages, file_size, format, audio_parts)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            itemId,
            library.id,
            meta.title,
            meta.author,
            meta.series,
            meta.volume,
            filePath,
            meta.coverPath,
            coverSource,
            mediaType,
            meta.duration || 0,
            meta.totalPages || 0,
            fileSize,
            format,
            audioParts
          ]
        );
        if (mediaType === 'book') await saveBookFields(db, itemId, meta);
        if (mediaType === 'podcast') await savePodcastFields(db, itemId, meta);
        if (mediaType === 'music') await saveMusicFields(db, itemId, meta);
        if (await applyFileIds(db, { id: itemId, title: meta.title, author: meta.author }, onDisk)) identified++;
        added++;
        changedIds.push(itemId);
      }
    }

    await applyExtras(db, libraryId, extras);
    if (library.type === 'music') {
      const index = await rebuildMusicIndex(db, libraryId);
      logger.info('scan', `Music in "${library.name}": ${index.tracks} tracks, ${index.albums} albums, ${index.artists} artists`);
    }
    await unifySeriesSpellings(db, libraryId);

    // Gone files are marked missing, not deleted, so progress and custom art survive a slow
    // mount; they're hidden and return if the file reappears. Offloaded titles get missing_since
    // but aren't counted; a file that returns clears both flags.
    let removed = 0;
    let restored = 0;
    const knownItems = await db.all('SELECT id, path, missing_since, offloaded_at FROM items WHERE library_id = ?', [libraryId]);
    for (const item of knownItems) {
      const present = discoveredPathSet.has(item.path);
      if (!present && !item.missing_since) {
        await db.run('UPDATE items SET missing_since = CURRENT_TIMESTAMP WHERE id = ?', [item.id]);
        if (!item.offloaded_at) removed++;
      } else if (present && item.missing_since) {
        await db.run('UPDATE items SET missing_since = NULL, offloaded_at = NULL WHERE id = ?', [item.id]);
        restored++;
      }
    }

    // Joined audiobooks no title points at any more (all libraries, since the folder is shared).
    const joinedInUse = (await db.all('SELECT audio_parts FROM items WHERE audio_parts IS NOT NULL'))
      .map((row) => joinedFileFor(row)).filter(Boolean);
    sweepJoined(joinedInUse);

    // Retry covers for every item still without one (unchanged files are otherwise skipped).
    const artwork = await backfillArtwork(db, library);

    await db.run('UPDATE libraries SET last_scanned_at = CURRENT_TIMESTAMP WHERE id = ?', [libraryId]);

    logger.info('scan', `Scan completed for "${library.name}"`, { added, updated, renamed, missing: removed, restored, artwork, identified, total: files.length });
    // New ids clear a film's cached credits, so they're looked up again along with new films'.
    if (library.type === 'movies' && (added || identified)) backfillMovieCredits().catch(() => {});
    queueNewVideos(db, changedIds);
    // Ebooks and audiobooks of the same story become linked editions.
    if (['books', 'audiobooks'].includes(library.type)) {
      const { autoMatchCompanions } = await import('./companions.js');
      await autoMatchCompanions(db).catch((err) => logger.warn('scan', `Could not link ebook and audiobook editions: ${err.message}`));
    }
    // A request for something this scan found is done.
    await markArrivedRequests(db).catch((err) => logger.warn('scan', `Could not check requests against the library: ${err.message}`));
    // `removed` counts titles newly marked missing, not deleted.
    return { status: 'completed', added, updated, renamed, removed, restored, artwork, total: files.length };
  } finally {
    scanningLibraryIds.delete(libraryId);
  }
}

/**
 * Stores the ids a video file carries on disk (services/providerIds.js). They're applied when
 * what's on disk changes, not on every scan, so a match made by hand afterwards stays. Returns
 * whether the item's ids changed.
 */
async function applyFileIds(db, item, onDisk) {
  if (!onDisk || onDisk.key === (item.file_ids || '')) return false;

  const ids = onDisk.ids();
  const sets = ['file_ids = ?'];
  const params = [onDisk.key];
  const differs = (kind) => ids[kind] && ids[kind] !== String(item[`${kind}_id`] || '').toLowerCase();
  const changed = differs('tmdb') || differs('imdb') || differs('tvdb');

  if (ids.imdb) { sets.push('imdb_id = ?'); params.push(ids.imdb); }
  if (ids.tvdb) { sets.push('tvdb_id = ?'); params.push(ids.tvdb); }
  if (ids.tmdb) {
    sets.push('tmdb_id = ?');
    params.push(ids.tmdb);
  } else if (changed) {
    // Only an IMDb or TVDB id: drop a TMDB id found by title search, so credits resolve the
    // right one from these.
    sets.push('tmdb_id = NULL');
  }
  if (changed) sets.push('credits_checked_at = NULL');

  // Rows scanned before tags were understood still have them in the title.
  for (const field of ['title', 'author']) {
    if (!isLocked(item, field) && hasProviderIdTag(item[field])) {
      const clean = stripProviderIdTags(item[field]);
      if (clean) { sets.push(`${field} = ?`); params.push(clean); }
    }
  }

  await db.run(`UPDATE items SET ${sets.join(', ')} WHERE id = ?`, [...params, item.id]);
  return !!changed;
}

/**
 * Series names from filenames vary by release group; names differing only in case or punctuation
 * are merged under a spelling a person set (a locked series), else the show folder's, else the
 * most common. A locked spelling is never rewritten. Series settings and Kids Mode entries move
 * across. Applies to shows, anime and books.
 */
export function seriesKey(name) {
  return stripProviderIdTags(name).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

async function unifySeriesSpellings(db, libraryId) {
  const rows = await db.all(
    `SELECT series, media_type, path, ${lockedSql('series')} AS series_locked FROM items
     WHERE library_id = ? AND media_type IN ('show', 'anime', 'book') AND series IS NOT NULL`,
    [libraryId]
  );
  // key -> spelling -> { count, isFolder, locked }
  const groups = new Map();
  for (const r of rows) {
    // Book metadata varies on a leading "The" between volumes.
    const name = r.media_type === 'book' ? String(r.series).replace(/^the\s+/i, '') : r.series;
    const key = `${r.media_type}:${seriesKey(name)}`;
    if (!groups.has(key)) groups.set(key, new Map());
    const spellings = groups.get(key);
    const entry = spellings.get(r.series) || { count: 0, isFolder: false, locked: false };
    entry.count++;
    if (r.series_locked) entry.locked = true;
    // A folder's id tag ({tvdb-81189}) isn't part of its name.
    if (!entry.isFolder && r.path.split(path.sep).some((part) => part === r.series || stripProviderIdTags(part) === r.series)) entry.isFolder = true;
    spellings.set(r.series, entry);
  }

  for (const [key, spellings] of groups) {
    const tagged = [...spellings.keys()].some((name) => hasProviderIdTag(name));
    if (spellings.size < 2 && !tagged) continue;
    const mediaType = key.slice(0, key.indexOf(':'));
    // Between equally common book spellings the longer is the fuller name ("The First Law").
    const [best] = [...spellings.entries()].sort(([a, x], [b, y]) =>
      (y.locked - x.locked) || (hasProviderIdTag(a) - hasProviderIdTag(b)) ||
      (y.isFolder - x.isFolder) || (y.count - x.count) || (mediaType === 'book' ? b.length - a.length : 0) || a.localeCompare(b))[0];
    // Names taken from a tagged folder by an older scan lose the tag.
    const canonical = spellings.get(best).locked ? best : (stripProviderIdTags(best) || best);
    const others = [...spellings.keys()].filter((name) => name !== canonical && !spellings.get(name).locked);
    if (!others.length) continue;

    await db.run('BEGIN TRANSACTION');
    try {
      for (const name of others) {
        await db.run(
          `UPDATE items SET series = ? WHERE library_id = ? AND media_type = ? AND series = ? AND NOT ${lockedSql('series')}`,
          [canonical, libraryId, mediaType, name]
        );
        // Keep the canonical spelling's own settings if it has some; otherwise inherit.
        await db.run(
          `UPDATE OR IGNORE series_settings SET series_name = ? WHERE library_id = ? AND series_name = ?`,
          [canonical, libraryId, name]
        );
        await db.run('DELETE FROM series_settings WHERE library_id = ? AND series_name = ?', [libraryId, name]);
        await db.run('UPDATE OR IGNORE kids_titles SET series = ? WHERE library_id = ? AND series = ?', [canonical, libraryId, name]);
        await db.run('DELETE FROM kids_titles WHERE library_id = ? AND series = ?', [libraryId, name]);
        await renameAccessSeries(db, libraryId, name, canonical);
      }
      await db.run('COMMIT');
    } catch (err) {
      await db.run('ROLLBACK');
      throw err;
    }
    logger.info('scan', `Merged ${others.map((n) => `"${n}"`).join(', ')} into "${canonical}" (same series, different spelling)`);
  }
}

// Fills only empty catalogue fields, so edits and metadata matches survive rescans. A field
// emptied and locked by hand stays empty.
async function saveBookFields(db, itemId, meta) {
  await db.run(
    `UPDATE items SET
       ${unlessLocked('description', 'COALESCE(description, ?)')}, ${unlessLocked('publisher', 'COALESCE(publisher, ?)')},
       ${unlessLocked('release_date', 'COALESCE(release_date, ?)')}, ${unlessLocked('language', 'COALESCE(language, ?)')},
       ${unlessLocked('isbn', 'COALESCE(isbn, ?)')}, ${unlessLocked('genres', 'COALESCE(genres, ?)')}, book_meta_version = ?,
       custom_fields = COALESCE(?, custom_fields), opf_mtime = COALESCE(?, opf_mtime)
     WHERE id = ?`,
    [
      meta.description || null,
      meta.publisher || null,
      meta.releaseDate || null,
      meta.language || null,
      meta.isbn || null,
      meta.genres?.length ? meta.genres.join(', ') : null,
      BOOK_META_VERSION,
      meta.customFields?.length ? JSON.stringify(meta.customFields) : null,
      meta.sidecarMtime || null,
      itemId
    ]
  );
}

// A metadata.opf that changed since it was last read (Calibre rewrites it on each edit): its
// fields replace the book's, so Calibre stays the place they're edited, except fields locked
// here. `firstRead`: an opf seen for the first time on an existing book only fills gaps, like
// any re-read.
async function applyCalibreEdits(db, itemId, filePath, firstRead) {
  let meta;
  try {
    meta = await extractBookMetadata(filePath, itemId, { writeCover: false });
  } catch (err) {
    logger.warn('scan', `Could not re-read Calibre metadata for ${oneLine(filePath)}: ${oneLine(err.message)}`);
    return;
  }
  if (firstRead) {
    await saveBookFields(db, itemId, meta);
    return;
  }
  const set = (value) => (value === undefined || value === null || value === '' ? null : value);
  await db.run(
    `UPDATE items SET
       ${unlessLocked('title', 'COALESCE(?, title)')}, ${unlessLocked('author', 'COALESCE(?, author)')},
       ${unlessLocked('series', 'COALESCE(?, series)')}, ${unlessLocked('volume', 'COALESCE(?, volume)')},
       ${unlessLocked('description', 'COALESCE(?, description)')}, ${unlessLocked('publisher', 'COALESCE(?, publisher)')},
       ${unlessLocked('release_date', 'COALESCE(?, release_date)')}, ${unlessLocked('language', 'COALESCE(?, language)')},
       ${unlessLocked('isbn', 'COALESCE(?, isbn)')}, ${unlessLocked('genres', 'COALESCE(?, genres)')},
       custom_fields = ?, opf_mtime = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      set(meta.rawTitle ? meta.title : null), meta.author === 'Unknown Author' ? null : set(meta.author), set(meta.series), meta.series ? set(meta.volume) : null,
      set(meta.description), set(meta.publisher), set(meta.releaseDate), set(meta.language), set(meta.isbn),
      meta.genres?.length ? meta.genres.join(', ') : null,
      meta.customFields?.length ? JSON.stringify(meta.customFields) : null,
      meta.sidecarMtime || null,
      itemId
    ]
  );
  logger.info('scan', `Updated "${oneLine(meta.title || itemId)}" from its Calibre metadata.opf`);
}

// A podcast episode: the feed Plinthio downloaded it from names it, its show and date; an
// episode added by hand is named by its tags, under the folder it's in.
async function podcastEpisodeMeta(db, library, filePath, meta) {
  const episode = await db.get(`
    SELECT e.title, e.published_at, e.description, f.title AS feed_title, f.author AS feed_author
    FROM podcast_episodes e JOIN podcast_feeds f ON f.id = e.feed_id
    WHERE e.file_path = ?
  `, [filePath]);
  const relative = path.relative(library.path, filePath).split(path.sep);
  const folder = relative.length > 1 ? relative[0] : null;
  return {
    ...meta,
    title: episode?.title || meta.title,
    series: episode?.feed_title || folder || meta.series || null,
    author: episode?.feed_author || (meta.author !== 'Unknown Author' ? meta.author : null) || 'Unknown',
    volume: null,
    releaseDate: episode?.published_at || null,
    description: episode?.description || null
  };
}

async function savePodcastFields(db, itemId, meta) {
  await db.run(
    `UPDATE items SET ${unlessLocked('release_date', 'COALESCE(?, release_date)')}, ${unlessLocked('description', 'COALESCE(?, description)')} WHERE id = ?`,
    [meta.releaseDate || null, meta.description || null, itemId]
  );
}

/**
 * Re-reads an unchanged book and fills in missing fields. The title is only tidied when it
 * still matches what the file said, so typed titles stay; locked fields aren't touched.
 */
async function refreshBookMetadata(db, itemId, filePath) {
  const item = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
  if (!item) return;
  let meta;
  try {
    // Reading a large PDF can take a while; art set meanwhile is kept.
    const keep = async () => {
      const now = await db.get('SELECT cover_path, cover_source, locked_fields FROM items WHERE id = ?', [itemId]);
      return !now || !!now.cover_path || coverProtected(now);
    };
    meta = await extractBookMetadata(filePath, itemId, { writeCover: !item.cover_path && !coverProtected(item), keep });
  } catch (err) {
    logger.warn('scan', `Could not re-read book metadata for ${filePath}: ${err.message}`);
    return;
  }

  const untouchedTitle = item.title === meta.rawTitle || item.title === path.basename(filePath, path.extname(filePath));
  const locked = (field) => isLocked(item, field);
  const title = !locked('title') && untouchedTitle && meta.rawTitle ? meta.title : item.title;
  const author = !locked('author') && (!item.author || item.author === 'Unknown Author') ? meta.author : item.author;
  const series = locked('series') ? item.series : item.series || meta.series || null;
  const volume = locked('volume') ? item.volume : item.volume ?? (series && series === meta.series ? meta.volume : null);

  // Each field is only replaced while it's unlocked and still what was read before the file
  // was, so an edit saved meanwhile stays.
  const unchanged = (field, column = field) => `CASE WHEN ${lockedSql(field)} OR ${column} IS NOT ? THEN ${column} ELSE ? END`;
  const result = await db.run(
    `UPDATE items SET title = ${unchanged('title')}, author = ${unchanged('author')}, series = ${unchanged('series')},
       volume = ${unchanged('volume')},
       cover_path = CASE WHEN ${lockedSql('cover')} OR cover_path IS NOT NULL THEN cover_path ELSE ? END,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [item.title, title, item.author, author, item.series, series, item.volume, volume, meta.coverPath || null, itemId]
  );
  await saveBookFields(db, itemId, meta);
  if (meta.coverPath && result.changes) {
    const now = await db.get('SELECT cover_path FROM items WHERE id = ?', [itemId]);
    if (now?.cover_path === meta.coverPath) clearCoverCaches(itemId);
  }
}

/**
 * Runs over every item each scan so moving clips in or out of Extras folders takes effect.
 * A show's extras take its series name so its page can list them.
 */
async function applyExtras(db, libraryId, extras) {
  const rows = await db.all('SELECT id, path, series, extra_type, extra_of FROM items WHERE library_id = ?', [libraryId]);
  const idByPath = new Map(rows.map((r) => [r.path, r.id]));

  // Series per show folder, from the episodes in it (an extra has no SxxEyy to parse).
  const seriesByShowFolder = new Map();
  for (const [, info] of extras) {
    if (info.showFolder && !seriesByShowFolder.has(info.showFolder)) seriesByShowFolder.set(info.showFolder, null);
  }
  if (seriesByShowFolder.size) {
    for (const r of rows) {
      if (extras.has(r.path) || !r.series) continue;
      for (const folder of seriesByShowFolder.keys()) {
        if (!seriesByShowFolder.get(folder) && r.path.split(path.sep).includes(folder)) seriesByShowFolder.set(folder, r.series);
      }
    }
  }

  await db.run('BEGIN TRANSACTION');
  try {
    for (const r of rows) {
      const info = extras.get(r.path);
      const type = info ? info.type : null;
      const of = info?.parentPath ? idByPath.get(info.parentPath) || null : null;
      const series = info?.showFolder ? seriesByShowFolder.get(info.showFolder) || r.series : r.series;
      if (type !== r.extra_type || of !== r.extra_of || series !== r.series) {
        await db.run('UPDATE items SET extra_type = ?, extra_of = ?, series = ? WHERE id = ?', [type, of, series, r.id]);
      }
    }
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }
}

// Old low-res frame grabs are exactly FRAME_LEGACY_WIDTH wide; new grabs never are.
async function isLegacyFrame(item) {
  if (item.cover_source !== 'frame') return false;
  try {
    const meta = await sharp(path.join(config.coversDir, item.cover_path)).metadata();
    return meta.width === FRAME_LEGACY_WIDTH;
  } catch (e) {
    return false;
  }
}

/**
 * Fills missing or unusable covers: folder art, then TMDB (video, with a key), then a video frame.
 * Best-effort; returns how many were filled.
 */
async function backfillArtwork(db, library) {
  const items = await db.all(
    // Music reads its art (embedded or folder) with the tags, shared per album (services/music.js).
    "SELECT id, path, title, series, media_type, duration, cover_path, cover_source, locked_fields, extra_type, tmdb_id FROM items WHERE library_id = ? AND media_type != 'music'",
    [library.id]
  );

  let filled = 0;
  for (const item of items) {
    const usable = hasUsableCover(item.cover_path);
    if (usable && coverProtected(item)) continue;

    // Infer cover_source for covers without one, so stand-in frames can later be replaced.
    if (usable && !item.cover_source) {
      const source = findCoverInFolder(path.dirname(item.path))
        ? 'folder'
        : (VIDEO_MEDIA_TYPES.includes(item.media_type) ? 'frame' : 'folder');
      await db.run('UPDATE items SET cover_source = ? WHERE id = ?', [source, item.id]);
      item.cover_source = source;
    }
    // A frame is a stand-in: swap it for a TMDB poster once a key exists (not for extras).
    const provisional = usable && !item.extra_type && item.cover_source === 'frame' && await isVideoArtworkAvailable();
    // Extras carrying their film's poster get a frame of their own; uploaded art is kept.
    const extraWithFilmArt = usable && item.extra_type && ['folder', 'tmdb'].includes(item.cover_source);
    const legacyFrame = usable && await isLegacyFrame(item);
    if (usable && !provisional && !extraWithFilmArt && !legacyFrame) continue;
    // Someone may have uploaded art since this list was read.
    if (await keepsCoverNow(db, item.id)) continue;

    let coverPath = null;
    let coverSource = null;

    // 1. Folder art inside library roots (not for extras: that's the film's poster).
    let folderCover = item.extra_type ? null : findCoverInFolder(path.dirname(item.path));
    if (folderCover) folderCover = realPathInRoots(folderCover, await getLibraryRoots(), 'scan');
    const keep = () => keepsCoverNow(db, item.id);
    if (folderCover) {
      try {
        coverPath = await placeCover(item.id, (tempPath) => fs.copyFileSync(folderCover, tempPath), keep);
        if (!coverPath) continue;
        coverSource = 'folder';
      } catch (e) {
        // Unreadable: try the next source.
      }
    }

    // 2. TMDB.
    if (!coverPath && VIDEO_MEDIA_TYPES.includes(item.media_type) && !item.extra_type) {
      const parsed = parseMediaTitle(path.basename(item.path));
      coverPath = await fetchVideoArtwork({
        itemId: item.id,
        title: parsed.cleanTitle || item.title,
        series: item.series,
        mediaType: item.media_type,
        year: parsed.year,
        tmdbId: item.tmdb_id,
        keep
      });
      if (coverPath) coverSource = 'tmdb';
    }

    // 3. A video frame (no API key needed); not re-grabbed if the item already has one.
    if (!coverPath && (!provisional || legacyFrame) && VIDEO_MEDIA_TYPES.includes(item.media_type)) {
      // Older rows may point outside library roots.
      const source = realPathInRoots(item.path, await getLibraryRoots(), 'scan');
      coverPath = source ? await extractVideoFrameCover(source, item.id, item.duration, { keep }) : null;
      if (coverPath) coverSource = 'frame';
    }

    if (!coverPath) continue;

    // Art uploaded in the moment since `keep` was asked stays; protected art whose file had
    // gone is replaced on purpose.
    const result = await db.run(
      `UPDATE items SET cover_path = ?, cover_source = ?, metadata_updated_at = ${METADATA_STAMP}, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND (? OR NOT ${COVER_PROTECTED_SQL})`,
      [coverPath, coverSource, item.id, coverProtected(item) ? 1 : 0]
    );
    if (result.changes === 0) continue;
    clearCoverCaches(item.id);
    filled++;
  }

  if (filled > 0) {
    logger.info('scan', `Filled in artwork for ${filled} item(s) in "${library.name}"`);
  }
  return filled;
}

// The stored file must exist and actually be an image.
function hasUsableCover(coverPath) {
  if (!coverPath) return false;
  const full = path.join(config.coversDir, coverPath);
  return fs.existsSync(full) && looksLikeImage(full);
}

// Art a person uploaded or locked is kept, unless its file has gone.
function keepsCover(row) {
  return !!row && coverProtected(row) && hasUsableCover(row.cover_path);
}

async function keepsCoverNow(db, itemId) {
  return keepsCover(await db.get('SELECT cover_path, cover_source, locked_fields FROM items WHERE id = ?', [itemId]));
}

// Media containers have NUL bytes in their first 512 bytes; playlists and scripts don't.
function startsLikeText(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(512);
    const read = fs.readSync(fd, head, 0, head.length, 0);
    return read > 0 && !head.subarray(0, read).includes(0);
  } catch (e) {
    return false;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (e) { /* already closed */ }
  }
}

function walkDirectory(dir, libraryType, results, visitedRealPaths = new Set(), roots = null, skipped = { count: 0 }) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    console.warn(`Error reading directory ${oneLine(dir)}: ${oneLine(err.message)}`);
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name.startsWith('@') || entry.name === 'node_modules') continue;

    const fullPath = path.join(dir, entry.name);

    // Dirent reports false for symlinks, so resolve link targets explicitly.
    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();

    if (entry.isSymbolicLink()) {
      let stats;
      try {
        stats = fs.statSync(fullPath);
      } catch (err) {
        // Broken symlink.
        continue;
      }
      isDirectory = stats.isDirectory();
      isFile = stats.isFile();

      // Only follow links into library roots, so the catalog can't expose arbitrary server files.
      let realPath;
      if (roots) {
        realPath = realPathInRoots(fullPath, roots, 'scan');
        if (!realPath) {
          skipped.count++;
          continue;
        }
      }

      if (isDirectory) {
        // Guard against symlink cycles.
        realPath = realPath || fs.realpathSync(fullPath);
        if (visitedRealPaths.has(realPath)) continue;
        visitedRealPaths.add(realPath);
      }
    }

    if (isDirectory) {
      walkDirectory(fullPath, libraryType, results, visitedRealPaths, roots, skipped);
    } else if (isFile) {
      const ext = path.extname(entry.name).toLowerCase();
      if (libraryType === 'music') {
        if (MUSIC_EXTS.has(ext)) results.push(fullPath);
      } else if ((libraryType === 'audiobooks' || libraryType === 'podcasts') && AUDIO_EXTS.has(ext)) {
        results.push(fullPath);
      } else if (libraryType === 'manga' && MANGA_EXTS.has(ext)) {
        results.push(fullPath);
      } else if (libraryType === 'books' && (BOOK_EXTS.has(ext) || AUDIO_EXTS.has(ext) || MANGA_EXTS.has(ext))) {
        results.push(fullPath);
      } else if ((libraryType === 'shows' || libraryType === 'movies' || libraryType === 'anime') && VIDEO_EXTS.has(ext)) {
        results.push(fullPath);
      } else if (VIDEO_EXTS.has(ext) || BOOK_EXTS.has(ext) || AUDIO_EXTS.has(ext) || MANGA_EXTS.has(ext)) {
        // Custom libraries.
        results.push(fullPath);
      }
    }
  }
}
