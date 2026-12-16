// Music libraries: reading a track's tags, grouping tracks into albums and artists after a
// scan, and the shapes the music API sends (routes/music.js).
//
// A track is an ordinary item (media_type 'music'), so access rules, hiding, Kids Mode, lists,
// ratings and play history all apply to it unchanged:
//   title   the track's title          author   the album artist (who the album is by)
//   artists the track's own artists    series   the album
//   volume  disc + track / 1000        release_date / genres from the tags
// album_id groups an album's tracks (album artist + album name, per library), so two albums
// called "Greatest Hits" stay apart and a two-disc album in CD1/CD2 folders stays together.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import * as mm from 'music-metadata';
import { config } from '../config/env.js';
import { getOrCreateThumbnail } from './thumbnails.js';
import { findCoverInFolder } from '../utils/imageFile.js';
import { libraryFileBeside } from './bookMetadata.js';
import { getLibraryRoots } from '../utils/libraryPath.js';
import { oneLine } from './logger.js';

export const MUSIC_EXTS = new Set([
  '.mp3', '.m4a', '.flac', '.aac', '.ogg', '.oga', '.opus', '.wav', '.aif', '.aiff', '.alac', '.wma', '.wv', '.ape'
]);

// Formats browsers and AVPlayer both play as they are. Everything else (and anything over the
// bitrate a client asks for) is converted to AAC by routes/music.js.
export const DIRECT_MUSIC_CODECS = new Set(['mp3', 'aac', 'flac', 'alac', 'opus', 'vorbis', 'pcm']);

export const VARIOUS_ARTISTS = 'Various Artists';

const MAX_TAG = 300;
const clean = (v) => {
  if (v == null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim().slice(0, MAX_TAG);
  return s || null;
};

// Stable ids from names, so links survive a re-scan. Lower-cased: "AC/DC" and "Ac/Dc" are one.
export function artistIdFor(name) {
  return `ar${crypto.createHash('md5').update(String(name).trim().toLowerCase()).digest('hex').slice(0, 22)}`;
}

export function albumIdFor(libraryId, albumArtist, album) {
  const key = `${libraryId}\u0000${String(albumArtist || '').trim().toLowerCase()}\u0000${String(album || '').trim().toLowerCase()}`;
  return `al${crypto.createHash('md5').update(key).digest('hex').slice(0, 22)}`;
}

// "The Beatles" sorts under B.
export function sortName(name) {
  return String(name || '').replace(/^(the|a|an)\s+/i, '').trim().toLowerCase();
}

// "Artist A feat. Artist B", "A & B", "A; B" → ["Artist A", "Artist B"]. Names that really
// contain "&" ("Simon & Garfunkel") arrive as one entry in the ARTISTS tag when the file has
// it, so splitting only happens on a single combined string, and only on clear separators.
export function splitArtistString(value) {
  const s = clean(value);
  if (!s) return [];
  return s
    .split(/\s*(?:;|\/(?=\s)|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s+with\s+)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);
}

function uniqueNames(list) {
  const seen = new Set();
  const out = [];
  for (const name of list) {
    const n = clean(name);
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    out.push(n);
  }
  return out;
}

// A cover shared by every track carrying the same picture: stored once by content, under
// covers/music/, and never deleted with one track (see unlinkCoverIfUnused).
function writeSharedCover(data) {
  const hash = crypto.createHash('sha1').update(data).digest('hex');
  const rel = path.join('music', `${hash}.jpg`);
  const full = path.join(config.coversDir, rel);
  if (!fs.existsSync(full)) {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const tmp = `${full}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, full);
  }
  return rel;
}

/**
 * Reads one track. Returns the fields the scanner stores, plus `music` (stored as
 * music_json) with what album grouping needs and the audio format.
 */
export async function extractMusicMetadata(filePath, itemId, { libraryPath = null } = {}) {
  const base = path.basename(filePath, path.extname(filePath));
  // "03 - Song Name" → track 3, "Song Name" when the file has no tags.
  const named = /^(?:(\d{1,2})[-.]?)?(\d{1,3})\s*[-._ ]\s*(.+)$/.exec(base);
  const folder = path.basename(path.dirname(filePath));
  const inRoot = libraryPath && path.resolve(path.dirname(filePath)) === path.resolve(libraryPath);

  const result = {
    title: named ? named[3].trim() : base,
    author: null,
    series: null,
    volume: null,
    duration: 0,
    coverPath: null,
    releaseDate: null,
    genres: null,
    artists: null,
    music: {
      albumArtist: null,
      artists: [],
      album: null,
      track: named ? Number(named[2]) : null,
      disc: named && named[1] ? Number(named[1]) : null,
      discTotal: null,
      year: null,
      compilation: false,
      codec: null,
      container: path.extname(filePath).slice(1).toLowerCase(),
      lossless: false,
      bitrate: null,
      sampleRate: null,
      bitsPerSample: null,
      channels: null,
      trackGain: null,
      albumGain: null,
      mbTrackId: null,
      mbAlbumId: null,
      mbArtistId: null,
      folderAlbum: !inRoot
    }
  };
  const m = result.music;

  try {
    const meta = await mm.parseFile(filePath, { duration: true, skipCovers: false });
    const c = meta.common;
    const f = meta.format;
    if (clean(c.title)) result.title = clean(c.title);
    const artists = uniqueNames(
      Array.isArray(c.artists) && c.artists.length > 1 ? c.artists : splitArtistString(c.artist || (c.artists || [])[0])
    );
    m.artists = artists;
    // music-metadata 13 renamed most fields (albumArtist, trackNumber…); older ones are read too.
    m.albumArtist = clean(c.albumArtist ?? c.albumartist);
    m.album = clean(c.album);
    const track = c.trackNumber ?? c.track?.no;
    const disc = c.discNumber ?? c.disk?.no;
    if (track) m.track = track;
    if (disc) m.disc = disc;
    m.discTotal = c.discTotal ?? c.disk?.of ?? null;
    m.year = c.year || (c.date ? Number(String(c.date).slice(0, 4)) || null : null);
    m.compilation = c.compilation === true;
    // music-metadata 13 calls it `genres`; older versions `genre`.
    const genreTag = c.genres || c.genre;
    if (Array.isArray(genreTag)) {
      const genres = uniqueNames(genreTag.flatMap((g) => String(g).split(/\s*[;/]\s*/)));
      if (genres.length) result.genres = genres.slice(0, 8).join(', ');
    }
    m.codec = clean(f.codec)?.toLowerCase() || null;
    m.container = clean(f.container)?.toLowerCase() || m.container;
    m.lossless = f.lossless === true;
    m.bitrate = f.bitrate ? Math.round(f.bitrate) : null;
    m.sampleRate = f.sampleRate || null;
    m.bitsPerSample = f.bitsPerSample || null;
    m.channels = f.numberOfChannels || null;
    const gain = (v) => (typeof v === 'number' ? v : (v?.dB ?? null));
    m.trackGain = gain(c.replayGainTrackGain ?? c.replaygain_track_gain);
    m.albumGain = gain(c.replayGainAlbumGain ?? c.replaygain_album_gain);
    m.mbTrackId = clean(c.mbRecordingId ?? c.musicbrainz_recordingid);
    m.mbAlbumId = clean(c.mbReleaseId ?? c.musicbrainz_albumid);
    const mbArtist = c.mbArtistId ?? c.musicbrainz_artistid;
    m.mbArtistId = clean(Array.isArray(mbArtist) ? mbArtist[0] : mbArtist);
    if (f.duration) result.duration = f.duration;

    if (c.picture?.length) {
      const pic = c.picture.find((p) => /front/i.test(p.type || '')) || c.picture[0];
      if (pic?.data?.length) result.coverPath = writeSharedCover(Buffer.from(pic.data));
    }
  } catch (err) {
    console.warn(`Could not read music tags for ${oneLine(filePath)}: ${oneLine(err.message)}`);
  }

  // Folder art wins over nothing; embedded art wins over folder art (it's per album anyway).
  if (!result.coverPath && !inRoot) {
    const found = findCoverInFolder(path.dirname(filePath)) || findCoverInFolder(path.dirname(path.dirname(filePath)));
    const inLibrary = found ? libraryFileBeside(found, await getLibraryRoots()) : null;
    if (inLibrary) {
      try { result.coverPath = writeSharedCover(fs.readFileSync(inLibrary)); } catch { /* unreadable */ }
    }
  }
  if (result.coverPath) getOrCreateThumbnail(itemId, result.coverPath, 360).catch(() => {});

  // An untagged file in an album folder belongs to that folder's album ("Artist - Album" or
  // "Album" under an "Artist" folder).
  if (!m.album && m.folderAlbum) {
    const dash = /^(.+?)\s+-\s+(.+)$/.exec(folder);
    m.album = clean(dash ? dash[2] : folder.replace(/^\s*(?:cd|disc|disk)\s*\d+\s*$/i, path.basename(path.dirname(path.dirname(filePath)))));
    if (dash && !m.artists.length) m.artists = [clean(dash[1])];
  }
  if (!m.artists.length && m.albumArtist) m.artists = [m.albumArtist];

  result.series = m.album;
  result.author = m.albumArtist || m.artists[0] || null;
  result.artists = m.artists.length ? m.artists.join(', ') : null;
  result.volume = m.track != null || m.disc != null ? (m.disc || 1) + (m.track || 0) / 1000 : null;
  result.releaseDate = m.year && m.year > 1000 && m.year < 3000 ? String(m.year) : null;
  return result;
}

/** Saves the music-only fields of a freshly read track. */
export async function saveMusicFields(db, itemId, meta) {
  await db.run(
    `UPDATE items SET release_date = ?, genres = ?, artists = ?, music_json = ? WHERE id = ?`,
    [meta.releaseDate, meta.genres, meta.artists, JSON.stringify(meta.music), itemId]
  );
}

function parseJson(value) {
  try { return value ? JSON.parse(value) : null; } catch { return null; }
}

/**
 * Groups a music library's tracks into albums and works out each album's artist, then
 * rebuilds the artist index. Run after every scan of a music library; idempotent.
 *
 * An album's artist is its album-artist tag (the most common one when tracks disagree).
 * Without one, an album whose tracks have more than one main artist, or that's marked as a
 * compilation, is by Various Artists; otherwise it's by the tracks' artist. Tracks with no
 * album are singles: each is its own album, by its artist.
 */
export async function rebuildMusicIndex(db, libraryId) {
  const rows = await db.all(
    "SELECT id, path, title, author, series, album_id, artists, music_json FROM items WHERE library_id = ? AND media_type = 'music'",
    [libraryId]
  );
  // Group by album name and folder first: a folder is one release, so an album-artist
  // decision is made per folder and then shared by name (two-disc albums in CD1/CD2).
  const groups = new Map();
  for (const r of rows) {
    const music = parseJson(r.music_json) || {};
    const album = r.series || null;
    const key = album ? `${album.toLowerCase()}\u0000${path.dirname(path.dirname(r.path))}` : `single\u0000${r.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...r, music, album });
  }

  const updates = [];
  const links = [];
  const artistNames = new Map();
  const noteArtist = (name) => {
    const id = artistIdFor(name);
    if (!artistNames.has(id)) artistNames.set(id, name);
    return id;
  };

  for (const tracks of groups.values()) {
    const album = tracks[0].album;
    let albumArtist = null;
    const tagged = tracks.map((t) => t.music.albumArtist).filter(Boolean);
    if (tagged.length) {
      const counts = new Map();
      for (const name of tagged) counts.set(name, (counts.get(name) || 0) + 1);
      albumArtist = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    } else if (album) {
      const mains = new Set(tracks.map((t) => (t.music.artists?.[0] || '').toLowerCase()).filter(Boolean));
      const compilation = tracks.some((t) => t.music.compilation);
      if (compilation || mains.size > 1) albumArtist = VARIOUS_ARTISTS;
      else albumArtist = tracks.find((t) => t.music.artists?.[0])?.music.artists[0] || null;
    } else {
      albumArtist = tracks[0].music.artists?.[0] || null;
    }

    for (const t of tracks) {
      const albumId = album ? albumIdFor(libraryId, albumArtist, album) : `al${t.id.slice(0, 22)}`;
      const author = albumArtist || t.music.artists?.[0] || null;
      if (t.album_id !== albumId || t.author !== author) updates.push([albumId, author, t.id]);
      let position = 0;
      if (albumArtist) links.push([t.id, noteArtist(albumArtist), 'album', position++]);
      for (const name of t.music.artists || []) links.push([t.id, noteArtist(name), 'track', position++]);
    }
  }

  await db.run('BEGIN TRANSACTION');
  try {
    for (const u of updates) await db.run('UPDATE items SET album_id = ?, author = ? WHERE id = ?', u);
    await db.run(
      "DELETE FROM music_track_artists WHERE item_id IN (SELECT id FROM items WHERE library_id = ? AND media_type = 'music')",
      [libraryId]
    );
    for (const l of links) {
      await db.run('INSERT OR IGNORE INTO music_track_artists (item_id, artist_id, role, position) VALUES (?, ?, ?, ?)', l);
    }
    for (const [id, name] of artistNames) {
      await db.run(
        'INSERT INTO music_artists (id, name, sort_name) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING',
        [id, name, sortName(name)]
      );
    }
    // Artists nothing links to any more (every library: a name can span several).
    await db.run('DELETE FROM music_artists WHERE id NOT IN (SELECT DISTINCT artist_id FROM music_track_artists)');
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }
  return { tracks: rows.length, albums: new Set(rows.map((r) => r.series)).size, artists: artistNames.size };
}

// ─── Response shapes ──────────────────────────────────────────────────────────────────────

const TRACK_COLS = `i.id, i.library_id, i.title, i.author, i.artists, i.series, i.volume, i.duration, i.format,
  i.release_date, i.genres, i.album_id, i.music_json, i.cover_path, i.created_at, i.file_size`;
export { TRACK_COLS };

export function trackOut(r, extra = {}) {
  const music = parseJson(r.music_json) || {};
  const v = Number(r.volume);
  const disc = Number.isFinite(v) && r.volume != null ? Math.floor(v) : null;
  const track = Number.isFinite(v) && r.volume != null ? Math.round((v - Math.floor(v)) * 1000) || null : null;
  return {
    id: r.id,
    libraryId: r.library_id,
    title: r.title,
    artist: r.artists || r.author || null,
    artists: r.artists ? r.artists.split(',').map((s) => s.trim()).filter(Boolean) : (r.author ? [r.author] : []),
    albumArtist: r.author || null,
    album: r.series || null,
    albumId: r.album_id || null,
    disc,
    track,
    volume: r.volume,
    duration: r.duration || 0,
    year: r.release_date ? Number(String(r.release_date).slice(0, 4)) || null : null,
    genres: r.genres ? r.genres.split(',').map((s) => s.trim()).filter(Boolean) : [],
    format: r.format,
    codec: music.codec || null,
    lossless: music.lossless === true,
    bitrate: music.bitrate || null,
    sampleRate: music.sampleRate || null,
    bitsPerSample: music.bitsPerSample || null,
    trackGain: music.trackGain ?? null,
    albumGain: music.albumGain ?? null,
    hasCover: !!r.cover_path,
    addedAt: r.created_at || null,
    playCount: r.play_count ?? undefined,
    lastPlayedAt: r.last_played_at ?? undefined,
    media_type: 'music',
    ...extra
  };
}

export function albumOut(r) {
  return {
    id: r.album_id,
    libraryId: r.library_id,
    name: r.album || r.title || 'Unknown album',
    artist: r.album_artist || null,
    artistId: r.album_artist ? artistIdFor(r.album_artist) : null,
    year: r.year ? Number(String(r.year).slice(0, 4)) || null : null,
    genres: r.genres ? [...new Set(String(r.genres).split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 6) : [],
    trackCount: r.track_count || 0,
    duration: r.duration || 0,
    coverId: r.cover_id || null,
    addedAt: r.added_at || null,
    playCount: r.play_count ?? undefined,
    lastPlayedAt: r.last_played_at ?? undefined
  };
}

export function artistOut(r) {
  return {
    id: r.id,
    name: r.name,
    albumCount: r.album_count ?? undefined,
    trackCount: r.track_count ?? undefined,
    coverId: r.cover_id || null,
    genres: r.genres ? [...new Set(String(r.genres).split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 6) : [],
    playCount: r.play_count ?? undefined
  };
}
