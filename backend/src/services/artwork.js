import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { config } from '../config/env.js';
import { clearCoverCaches } from './thumbnails.js';
import { searchExternalMetadata, getTmdbApiKey, fetchTmdbPosterUrl } from './externalMetadata.js';
import { logger } from './logger.js';
import { USER_AGENT } from './providerHttp.js';
import { looksLikeImageBuffer } from '../utils/imageFile.js';
import { cleanSearchTitle } from './titleCleaner.js';

// `coverUrl` can be client-supplied, so only provider CDN hosts are fetched (prevents SSRF).
const ALLOWED_COVER_HOSTS = new Set([
  'uploads.mangadex.org',
  'mangadex.org',
  'books.google.com',
  'books.googleusercontent.com',
  'covers.openlibrary.org',
  'openlibrary.org',
  'image.tmdb.org',
  'themoviedb.org',
  's4.anilist.co',
  'static.tvmaze.com',
  'm.media-amazon.com',
  'comicvine.gamespot.com'
]);
// Open Library covers 302 through archive.org to a numbered `iaNNNNNN.us.archive.org`
// mirror that varies per request. Google Books redirects to `lh*.googleusercontent.com`.
const ALLOWED_COVER_HOST_SUFFIXES = [
  '.archive.org',
  '.googleusercontent.com',
  '.mangadex.org',
  '.tmdb.org',
  '.themoviedb.org'
];
const ALLOWED_COVER_EXACT_HOSTS = new Set(['archive.org']);
const MAX_COVER_BYTES = 15 * 1024 * 1024; // 15MB
const COVER_FETCH_TIMEOUT_MS = 15000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// The same hosts as CSP img-src sources (index.js), so the editor can preview any cover the
// server would save. Derived here so the two lists can't drift.
export const COVER_CSP_SOURCES = [
  ...ALLOWED_COVER_HOSTS,
  ...ALLOWED_COVER_EXACT_HOSTS,
  ...ALLOWED_COVER_HOST_SUFFIXES.map((suffix) => `*${suffix}`)
];

export function isAllowedCoverHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return ALLOWED_COVER_HOSTS.has(host) ||
    ALLOWED_COVER_EXACT_HOSTS.has(host) ||
    ALLOWED_COVER_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export async function downloadCoverBuffer(coverUrl) {
  let parsed;
  try {
    parsed = new URL(coverUrl);
  } catch (e) {
    throw new Error('Invalid cover URL');
  }
  if (parsed.protocol !== 'https:' || !isAllowedCoverHost(parsed.hostname)) {
    throw new Error('Cover URL is not from an approved metadata provider');
  }

  // Redirects are followed by hand so every hop must also be an approved https host.
  // The body is read with a running size cap.
  let url = parsed;
  let res;
  for (let hop = 0; ; hop++) {
    res = await fetch(url.toString(), {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS)
    });
    const location = REDIRECT_STATUSES.has(res.status) && res.headers.get('location');
    if (!location) break;
    if (hop >= 5) throw new Error('Cover URL redirected too many times');
    url = new URL(location, url);
    if (url.protocol !== 'https:' || !isAllowedCoverHost(url.hostname)) {
      throw new Error('Cover URL redirected off the approved provider host');
    }
  }
  if (!res.ok) {
    throw new Error(`Cover download failed with status ${res.status}`);
  }

  if (Number(res.headers.get('content-length')) > MAX_COVER_BYTES) throw new Error('Cover image is too large');
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body || []) {
    size += chunk.length;
    if (size > MAX_COVER_BYTES) throw new Error('Cover image is too large');
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.startsWith('image/') && !looksLikeImageBuffer(buffer)) {
    throw new Error('Cover URL did not return an image');
  }

  return buffer;
}

// Every stored cover is re-encoded: EXIF-rotated, capped in size, and stripped of anything
// that isn't image data.
export async function coverJpeg(buffer) {
  return sharp(buffer)
    .rotate()
    .resize(1200, 1800, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
}

// Written beside the cover and renamed over it, so nobody reads half a file.
export function writeCoverFile(itemId, jpeg) {
  const coverFilename = `${itemId}.jpg`;
  const fullPath = path.join(config.coversDir, coverFilename);
  const tempPath = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tempPath, jpeg);
    fs.renameSync(tempPath, fullPath);
  } catch (err) {
    try { fs.unlinkSync(tempPath); } catch (e) { /* never written */ }
    throw err;
  }
  clearCoverCaches(itemId);
  return coverFilename;
}

export async function saveCoverJpeg(buffer, itemId) {
  return writeCoverFile(itemId, await coverJpeg(buffer));
}

/**
 * Downloads and stores an item's cover; returns its filename. `keep` is asked after the
 * download, right before writing: when it says the item's art must stay (a person uploaded
 * some meanwhile), nothing is written and the result is null.
 */
export async function downloadCover(coverUrl, itemId, { keep = null } = {}) {
  const jpeg = await coverJpeg(await downloadCoverBuffer(coverUrl));
  if (keep && await keep()) return null;
  return writeCoverFile(itemId, jpeg);
}

// Whether a TMDB key is set; the scanner uses it to decide if a video-frame cover is worth retrying.
export async function isVideoArtworkAvailable() {
  return !!(await getTmdbApiKey());
}

// Best-effort TMDB poster: the cover filename, or null if unconfigured or unmatched. A known
// `tmdbId` is asked for directly; the title search is the fallback. `keep` as for downloadCover.
export async function fetchVideoArtwork({ itemId, title, series, mediaType, year, tmdbId = null, keep = null }) {
  const apiKey = await getTmdbApiKey();
  if (!apiKey) return null;

  if (tmdbId) {
    try {
      const posterUrl = await fetchTmdbPosterUrl(tmdbId, mediaType);
      if (posterUrl) return await downloadCover(posterUrl, itemId, { keep });
    } catch (err) {
      logger.warn('scan', `TMDB artwork lookup failed for id ${tmdbId}: ${err.message}`);
    }
  }

  // Episodes match far better against the show name than an "S01E03: ..." episode title.
  const query = cleanSearchTitle(mediaType === 'movie' ? title : (series || title));
  if (!query) return null;

  try {
    const results = await searchExternalMetadata(mediaType, query, year);
    if (!results || results.length === 0) return null;

    // Prefer a result whose release year matches the filename's.
    const match = (year && results.find((r) => (r.releaseDate || '').startsWith(String(year)))) || results[0];
    if (!match?.coverUrl) return null;

    return await downloadCover(match.coverUrl, itemId, { keep });
  } catch (err) {
    logger.warn('scan', `TMDB artwork lookup failed for "${query}": ${err.message}`);
    return null;
  }
}
