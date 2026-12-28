import express from 'express';
import fs from 'fs';
import path from 'path';
import mime from 'mime-types';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { isItemHiddenForUser } from '../services/visibility.js';
import { requireEditor, requireAdmin } from '../middleware/auth.js';
import { getPlaybackInfo, parseClientVideoCodecs } from '../services/transcode.js';
import {
  needsCopy, compatProbeId, copyState, readyCopy, requestCopy, removeCopy, getCompatSettings
} from '../services/compat.js';
import {
  getOrStartJob, waitForPlaylist, waitForSegment, touchJob,
  buildLadder, parseProfile, formatProfile, stopItemJobs, rungFor,
  parseClientAudio, audioPlan, audioCodecString, jobDirFor, runningJobFor,
  findSegment, findInit, vodPlaylist, segmentCount
} from '../services/hls.js';
import { getActiveHwaccel } from '../services/hwaccel.js';
import { listSubtitleTracks, getSubtitleVtt } from '../services/subtitles.js';
import { getTrickplayIndex, getSheetPath } from '../services/trickplay.js';
import { sendRangedFile, streamFile } from '../utils/fileStream.js';
import { handle, serverError } from '../utils/http.js';
import { sendError, codeForFsError } from '../errors.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { markersFor, cleanMarkers, saveMarkers, clearMarkers, copyMarkersToSeason } from '../services/introMarkers.js';
import { requireLibraryFile } from '../utils/libraryPath.js';

// A playback failure's code: ffmpeg/ffprobe errors are tagged by the services (P303 can't
// start, P304 conversion failed, P302 unreadable file); filesystem errors map to P301/P302.
function playbackError(req, res, err, message) {
  const code = err?.plinthioCode || codeForFsError(err, { playback: true }) || 'P000';
  sendError(req, res, code, { err, message: err?.plinthioCode ? undefined : message });
}

const router = express.Router();

// Existence, visibility and containment checks for routes that read the file; null after
// responding on failure. `filePath` is the real (symlink-resolved, in-library) path to open;
// `namePath` is the catalogued path, for the extension and sibling subtitle files.
async function resolvePlayableItem(req, res) {
  if (!ITEM_ID_RE.test(req.params.id)) {
    res.status(400).json({ error: 'Invalid item id' });
    return null;
  }

  const db = await getDb();
  const item = await db.get(
    `SELECT i.*, l.path as library_path
     FROM items i
     JOIN libraries l ON i.library_id = l.id
     WHERE i.id = ?`,
    [req.params.id]
  );

  if (!item) {
    sendError(req, res, 'P300');
    return null;
  }
  if (await isItemHiddenForUser(db, req.params.id, req.user)) {
    sendError(req, res, 'P300');
    return null;
  }

  const resolvedItemPath = path.resolve(item.path);
  const resolvedLibPath = path.resolve(item.library_path);
  if (resolvedItemPath !== resolvedLibPath && !resolvedItemPath.startsWith(resolvedLibPath + path.sep)) {
    res.status(403).json({ error: 'Access denied: Invalid file path traversal detected' });
    return null;
  }
  const realPath = await requireLibraryFile(req, res, resolvedItemPath);
  if (!realPath) return null;

  return { item, filePath: realPath, namePath: resolvedItemPath };
}

// For routes that don't read the file: false after answering 400/P300.
async function requireVisibleItem(req, res) {
  if (!ITEM_ID_RE.test(req.params.id)) {
    res.status(400).json({ error: 'Invalid item id' });
    return false;
  }
  const db = await getDb();
  const item = await db.get('SELECT id FROM items WHERE id = ?', [req.params.id]);
  if (!item || await isItemHiddenForUser(db, req.params.id, req.user)) {
    sendError(req, res, 'P300');
    return false;
  }
  return true;
}

// A file ffprobe couldn't parse, or saw as a playlist/script, is never handed to ffmpeg.
function refuseUnprobed(req, res, info) {
  if (!info.probeFailed) return false;
  sendError(req, res, 'P304', {
    message: info.unsafeFormat ? 'This file is not a media file and cannot be converted' : undefined
  });
  return true;
}

// Client codecs: ?clientHevc=1 from browsers; apps send full lists: ?videoCodecs=h264,hevc,
// ?audioCodecs=aac,ac3,eac3 and ?audioChannels=6.
function clientCaps(req, { hevc = false } = {}) {
  return {
    clientHevc: hevc || req.query.clientHevc === '1',
    videoCodecs: parseClientVideoCodecs(req.query.videoCodecs),
    ...parseClientAudio(req.query.audioCodecs, req.query.audioChannels)
  };
}

// Picture subtitles (PGS, VobSub, DVB) can't become WebVTT; they can be drawn into the
// picture of a conversion instead (?burn=N on the master playlist, profile suffix -sN).
const PICTURE_SUBTITLE_CODECS = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub']);
function burnInTracks(info) {
  return (info.subtitleTracks || [])
    .filter((track) => PICTURE_SUBTITLE_CODECS.has(track.codec))
    .map((track) => ({
      index: track.index, codec: track.codec, language: track.language, title: track.title, forced: track.forced
    }));
}

function parseBurn(raw, info) {
  if (raw == null || raw === '') return null;
  const n = parseInt(raw, 10);
  return burnInTracks(info).some((t) => t.index === n) ? n : undefined;
}

// The 1440p and 2160p rungs need a hardware encoder.
async function ladderFor(info, mode = info.mode) {
  return buildLadder({ ...info, mode }, { hw: !!(await getActiveHwaccel()) });
}

// Query passed on to playlist URLs so later requests are judged the same and can sign in.
function carriedQuery(req) {
  const params = [];
  for (const name of ['token', 'clientHevc', 'videoCodecs', 'audioCodecs', 'audioChannels', 'copy']) {
    if (typeof req.query[name] === 'string' && req.query[name]) params.push(`${name}=${encodeURIComponent(req.query[name])}`);
  }
  return params.length ? `?${params.join('&')}` : '';
}

// ?copy=1 plays a title's converted copy (services/compat.js) instead of its file; playback-info
// says when to ask for it. Without a finished copy the file itself is played.
async function copyFor(req, resolved) {
  if (req.query.copy !== '1') return null;
  return readyCopy(await getDb(), req.params.id, resolved.filePath);
}

// Whether the file can play directly or needs ffmpeg, so the player picks the right URL first.
router.get('/:id/playback-info', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;

    const caps = clientCaps(req);
    const fileInfo = await getPlaybackInfo(req.params.id, resolved.filePath, caps);
    const db = await getDb();

    // Undecodable video is transcoded unless an H.264 copy exists (client then adds ?copy=1).
    // Subtitles still come from the original file.
    let info = fileInfo;
    if (fileInfo.mode === 'transcode' && !fileInfo.probeFailed) {
      const copy = await readyCopy(db, req.params.id, resolved.filePath);
      const copyInfo = copy ? await getPlaybackInfo(compatProbeId(req.params.id), copy.path, caps) : null;
      if (copyInfo && !copyInfo.probeFailed && copyInfo.mode !== 'transcode') {
        info = { ...copyInfo, subtitleTracks: fileInfo.subtitleTracks, compatCopy: true };
      }
    }

    res.json({
      ...info,
      itemDuration: resolved.item.duration || info.duration || 0,
      qualities: (await ladderFor(info)).map((rung) => ({ name: rung.name, height: rung.height })),
      // Every rung a conversion can offer (for picking a quality on a title that plays directly).
      transcodeQualities: (await ladderFor(info, 'transcode')).map((rung) => ({ name: rung.name, height: rung.height })),
      subtitles: await listSubtitleTracks(fileInfo, resolved.namePath),
      burnInSubtitles: burnInTracks(fileInfo),
      compat: await compatFor(db, req, fileInfo)
    });
  } catch (err) {
    playbackError(req, res, err, 'Could not inspect this video');
  }
});

// Where this title's converted copy stands, and whether this account may ask for one.
async function compatFor(db, req, fileInfo) {
  const settings = await getCompatSettings(db);
  return {
    ...await copyState(db, req.params.id),
    eligible: needsCopy(fileInfo),
    canRequest: req.user.role === 'admin' || settings.allowUsers
  };
}

router.get('/:id/compat', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;
    const info = await getPlaybackInfo(req.params.id, resolved.filePath);
    res.json(await compatFor(await getDb(), req, info));
  } catch (err) {
    playbackError(req, res, err, 'Could not check this video');
  }
});

// Queues an H.264 copy (non-admins only if allowed); retries a failed one. Refusals: P310
// (nothing to convert), P311 (size limit), P312 (admins only).
router.post('/:id/compat', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;
    const db = await getDb();
    if (req.user.role !== 'admin' && !(await getCompatSettings(db)).allowUsers) {
      return sendError(req, res, 'P312');
    }
    await requestCopy(db, req.params.id, resolved.filePath, req.user.id);
    const info = await getPlaybackInfo(req.params.id, resolved.filePath);
    res.status(202).json(await compatFor(db, req, info));
  } catch (err) {
    playbackError(req, res, err, 'Could not start converting this video');
  }
});

// Cancels a conversion, or deletes the finished copy.
router.delete('/:id/compat', authenticateToken, requireAdmin, handle(async (req, res) => {
  if (!ITEM_ID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid item id' });
  await removeCopy(await getDb(), req.params.id);
  res.json({ ok: true });
}));

// One subtitle track as WebVTT; ?token= since <track> can't send an Authorization header.
router.get('/:id/subtitles/:trackId.vtt', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;

    const info = await getPlaybackInfo(req.params.id, resolved.filePath);
    const isEmbedded = String(req.params.trackId).startsWith('embedded-');
    if (isEmbedded && refuseUnprobed(req, res, info)) return;

    // Shared, cached extraction: a departed request stops waiting, and ffmpeg stops if no one is.
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableEnded) gone.abort(); });
    const vtt = await getSubtitleVtt(info, resolved.filePath, req.params.trackId, {
      signal: gone.signal,
      sidecarsOf: resolved.namePath
    });
    if (!vtt) return sendError(req, res, 'P307');

    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(vtt);
  } catch (err) {
    playbackError(req, res, err, 'Could not load subtitles');
  }
});

// Remux/transcode goes out as on-disk HLS (services/hls.js). The URL profile ("720p-a0",
// "720p-a0-s3") names a quality rung, an audio track and a picture subtitle to draw in.
// Returns what the job would be, without starting it; null after answering an error.
async function resolveHlsPlan(req, res, profileParam) {
  const resolved = await resolvePlayableItem(req, res);
  if (!resolved) return null;

  const parsed = profileParam ? parseProfile(profileParam) : null;
  if (profileParam && !parsed) {
    sendError(req, res, 'P306', { message: 'Unknown playback profile', status: 404 });
    return null;
  }
  const isSourceRemux = parsed ? (parsed.quality === 'source') : (req.query.mode === 'remux');

  // Remux profiles ('source-aN') and clientHevc=1 are judged with HEVC support on.
  const caps = clientCaps(req, { hevc: isSourceRemux });
  // The title's converted copy when the client was told to play that (?copy=1).
  const copy = await copyFor(req, resolved);
  const filePath = copy ? copy.path : resolved.filePath;
  const info = await getPlaybackInfo(copy ? compatProbeId(req.params.id) : req.params.id, filePath, caps);
  if (refuseUnprobed(req, res, info)) return null;

  const burn = parsed?.burn ?? null;
  if (burn != null && (isSourceRemux || !burnInTracks(info).some((t) => t.index === burn))) {
    sendError(req, res, 'P306', { message: 'Unknown subtitle track', status: 404 });
    return null;
  }
  // Drawing subtitles in means converting the picture, whatever the source.
  const mode = burn != null ? 'transcode' : ((isSourceRemux || info.mode === 'remux') ? 'remux' : 'transcode');
  const ladder = await ladderFor(info, mode);

  let quality = isSourceRemux ? 'source' : ladder[0].name;
  let audioTrack = 0;
  if (parsed) {
    if (!isSourceRemux && !ladder.some((rung) => rung.name === parsed.quality)) {
      sendError(req, res, 'P306', { message: 'Unknown playback profile', status: 404 });
      return null;
    }
    const audioCount = info.audioTracks?.length || 1;
    if (parsed.audioTrack >= audioCount) {
      sendError(req, res, 'P306', { message: 'Unknown audio track', status: 404 });
      return null;
    }
    quality = parsed.quality;
    audioTrack = parsed.audioTrack;
  }

  const opts = {
    userId: req.user.id,
    mode,
    quality,
    audioTrack,
    burn,
    // The chosen track's audio, judged on its own (a DTS second track converts even when the
    // first is AAC).
    audio: audioPlan(info.audioTracks?.[audioTrack] || { codec: info.audioCodec }, caps),
    hdr: info.hdr,
    videoCodec: info.videoCodec,
    variant: copy && mode === 'remux' ? 'copy' : null
  };
  return { itemId: req.params.id, filePath, info, opts, dir: jobDirFor(req.params.id, opts) };
}

async function startPlan(plan, startSegment = 0) {
  return getOrStartJob(plan.itemId, plan.filePath, { ...plan.opts, startSegment });
}

router.get('/:id/hls/master.m3u8', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;

    const caps = clientCaps(req);
    const copy = await copyFor(req, resolved);
    const info = copy
      ? await getPlaybackInfo(compatProbeId(req.params.id), copy.path, caps)
      : await getPlaybackInfo(req.params.id, resolved.filePath, caps);
    const audioTrack = Math.max(0, parseInt(req.query.audio, 10) || 0);
    const burn = parseBurn(req.query.burn, info);
    if (burn === undefined) return sendError(req, res, 'P306', { message: 'Unknown subtitle track', status: 404 });
    const mode = burn != null ? 'transcode' : info.mode;
    const ladder = await ladderFor(info, mode);

    const tokenQuery = carriedQuery(req);

    // Advertised sizes follow the source's aspect ratio, not 16:9.
    const aspect = info.width && info.height ? info.width / info.height : 16 / 9;
    const audio = audioPlan(info.audioTracks?.[audioTrack] || { codec: info.audioCodec }, caps);
    const audioStr = audio.copy ? audioCodecString(audio.codec) : 'mp4a.40.2';
    const remux = mode === 'remux';
    // Copied HDR keeps its range; conversions are tone mapped to SDR.
    const range = remux && info.hdr ? (info.hdr === 'hlg' ? ',VIDEO-RANGE=HLG' : ',VIDEO-RANGE=PQ') : '';

    const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS'];
    for (const rung of ladder) {
      // HLS wants even dimensions, matching the scaler's own -2 rounding.
      const height = rung.height || info.height;
      const width = Math.round(height * aspect / 2) * 2;
      const resolution = height ? `,RESOLUTION=${width}x${height}` : '';
      const videoStr = remux
        ? (info.videoCodec === 'hevc' ? 'hvc1.1.6.L93.B0' : 'avc1.640028')
        : `avc1.${rungFor(rung.name)?.level || '640028'}`;
      lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${rung.bitrate * 1000}${resolution},CODECS="${videoStr},${audioStr}"${range}`);
      lines.push(`${formatProfile(rung.name, audioTrack, burn)}/media.m3u8${tokenQuery}`);
    }

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-store');
    res.send(lines.join('\n') + '\n');
  } catch (err) {
    playbackError(req, res, err, 'Could not start playback');
  }
});

router.get('/:id/hls/:profile/media.m3u8', authenticateToken, async (req, res) => {
  try {
    const plan = await resolveHlsPlan(req, res, req.params.profile);
    if (!plan) return;
    const q = carriedQuery(req);

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-store');

    // A conversion is listed whole, so the player can seek anywhere: segments are made when
    // asked for (see the segment route). Nothing starts until the first segment is requested.
    const duration = plan.info.duration || 0;
    if (plan.opts.mode === 'transcode' && duration > 0) {
      const running = runningJobFor(plan.dir, req.user.id);
      if (running) touchJob(running, req.user.id);
      return res.send(vodPlaylist(duration, q));
    }

    // A remux (or a conversion of unknown length) grows as ffmpeg writes it.
    const job = await startPlan(plan, 0);
    touchJob(job, req.user.id);
    const ready = await waitForPlaylist(job);
    if (!ready) {
      return sendError(req, res, 'P305');
    }

    // Segment URIs carry the token and client capabilities, or native players get 401/404.
    let playlist = fs.readFileSync(job.playlistPath, 'utf8');
    if (q) playlist = playlist.replace(/(init\.mp4|seg_\d{5}\.m4s)/g, `$1${q}`);
    res.send(playlist);
  } catch (err) {
    playbackError(req, res, err, 'Could not load playlist');
  }
});

const SEGMENT_FILE_RE = /^(init\.mp4|seg_\d{5}\.m4s)$/;

function sendSegment(res, name, file) {
  res.setHeader('Content-Type', name === 'init.mp4' ? 'video/mp4' : 'video/iso.segment');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  streamFile(res, file);
}

router.get('/:id/hls/:profile/:segmentFile', authenticateToken, async (req, res) => {
  try {
    const name = req.params.segmentFile;
    if (!SEGMENT_FILE_RE.test(name)) {
      return sendError(req, res, 'P306', { message: 'Invalid segment name' });
    }

    const plan = await resolveHlsPlan(req, res, req.params.profile);
    if (!plan) return;

    if (plan.opts.mode === 'transcode') {
      const running = runningJobFor(plan.dir, req.user.id);
      if (running) touchJob(running, req.user.id);

      if (name === 'init.mp4') {
        const ready = findInit(plan.dir, running?.runDir);
        if (ready) return sendSegment(res, name, ready);
      } else {
        const index = parseInt(name.slice(4, 9), 10);
        const duration = plan.info.duration || 0;
        if (duration > 0 && index >= segmentCount(duration)) {
          return res.status(404).json({ error: 'Segment not available' });
        }
        // Made by an earlier run (or this one): served from disk, no encoding.
        const done = findSegment(plan.dir, index);
        if (done) return sendSegment(res, name, done);
        // Otherwise the running encode waits for it, or a new one starts there.
        const job = await startPlan(plan, index);
        touchJob(job, req.user.id);
        const file = await waitForSegment(job, name);
        if (!file) return res.status(404).json({ error: 'Segment not available' });
        return sendSegment(res, name, file);
      }
      // No init yet: the running encode's, or start one from the beginning.
      const job = running || await startPlan(plan, 0);
      touchJob(job, req.user.id);
      const file = await waitForSegment(job, name);
      if (!file) return res.status(404).json({ error: 'Segment not available' });
      return sendSegment(res, name, file);
    }

    const job = await startPlan(plan, 0);
    touchJob(job, req.user.id);
    const segmentPath = await waitForSegment(job, name);
    if (!segmentPath) {
      return res.status(404).json({ error: 'Segment not available' });
    }
    sendSegment(res, name, segmentPath);
  } catch (err) {
    playbackError(req, res, err, 'Could not load segment');
  }
});

// Stops this item's ffmpeg jobs when the player closes or switches title.
router.post('/:id/hls/stop', authenticateToken, handle(async (req, res) => {
  if (!await requireVisibleItem(req, res)) return;
  stopItemJobs(req.params.id, req.user.id);
  res.json({ ok: true });
}));

// Pre-generated scrub-preview sprites only; generating during playback spikes CPU on 4K files.
router.get('/:id/trickplay/index.json', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;

    const existing = getTrickplayIndex(req.params.id);
    if (existing) return res.json(existing);

    // No sheets is normal: 204 keeps it out of the browser console.
    res.status(204).end();
  } catch (err) {
    console.error('[video] trickplay index failed:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Could not load scrub previews' });
  }
});

router.get('/:id/trickplay/sheet_:sheet.jpg', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;

    const sheetNumber = parseInt(req.params.sheet, 10);
    if (!Number.isInteger(sheetNumber) || sheetNumber < 0) {
      return res.status(400).json({ error: 'Invalid sheet number' });
    }

    const sheetPath = getSheetPath(req.params.id, sheetNumber);
    if (!sheetPath) return res.status(404).json({ error: 'Sheet not found' });

    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=604800');
    streamFile(res, sheetPath);
  } catch (err) {
    console.error('[video] trickplay sheet failed:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Could not load scrub preview' });
  }
});

// Intro and credits ranges (services/introMarkers.js), for the Skip buttons and Up next.
// Set by an editor, copied from another episode of the season, or read from the file's
// chapter names. `source` says which: 'manual', 'copied', 'chapters' or null.
const MARKER_ITEM_COLUMNS = 'id, path, file_size, chapters_json, media_type, series, volume, library_id, duration, offloaded_at, markers_source';

async function markerItem(req, res) {
  if (!await requireVisibleItem(req, res)) return null;
  const db = await getDb();
  return { db, item: await db.get(`SELECT ${MARKER_ITEM_COLUMNS} FROM items WHERE id = ?`, [req.params.id]) };
}

router.get('/:id/markers', authenticateToken, handle(async (req, res) => {
  // Visibility checked: markers would still reveal a hidden title.
  const found = await markerItem(req, res);
  if (!found) return;
  res.json(await markersFor(found.db, found.item));
}));

// Replaces the title's ranges with these. An empty list says it has neither (the file's
// chapters no longer count).
router.put('/:id/markers', authenticateToken, requireEditor, handle(async (req, res) => {
  const found = await markerItem(req, res);
  if (!found) return;
  const { markers, error } = cleanMarkers(req.body?.markers, found.item.duration);
  if (error) return res.status(400).json({ error });
  await saveMarkers(found.db, found.item.id, markers, 'manual');
  res.json({ message: 'Markers saved', ...await markersFor(found.db, { ...found.item, markers_source: 'manual' }) });
}));

// Back to the file's chapters.
router.delete('/:id/markers', authenticateToken, requireEditor, handle(async (req, res) => {
  const found = await markerItem(req, res);
  if (!found) return;
  await clearMarkers(found.db, found.item.id);
  res.json(await markersFor(found.db, { ...found.item, markers_source: null }));
}));

// This episode's ranges (as they are now, whatever their source) on the rest of its season.
router.post('/:id/markers/season', authenticateToken, requireEditor, handle(async (req, res) => {
  const found = await markerItem(req, res);
  if (!found) return;
  const { markers } = await markersFor(found.db, found.item);
  if (!markers.length) return res.status(400).json({ error: 'Set the intro or credits on this episode first' });
  const result = await copyMarkersToSeason(found.db, found.item, markers);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json(result);
}));

// Direct-play video with range support; accepts ?token=.
router.get('/:id/stream', authenticateToken, async (req, res) => {
  try {
    const resolved = await resolvePlayableItem(req, res);
    if (!resolved) return;

    const { filePath, namePath } = resolved;
    const copy = await copyFor(req, resolved);
    if (copy) return sendRangedFile(req, res, copy.path, copy.size, 'video/mp4');
    const stat = fs.statSync(filePath);
    let contentType = mime.lookup(namePath) || 'video/mp4';
    if (namePath.endsWith('.mkv')) contentType = 'video/x-matroska';
    sendRangedFile(req, res, filePath, stat.size, contentType);
  } catch (err) {
    playbackError(req, res, err, 'Could not stream this video');
  }
});

export default router;
