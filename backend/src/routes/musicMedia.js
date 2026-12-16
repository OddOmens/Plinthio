// Streaming a song (/api/media/music/:id/stream, so a media token in the URL signs in).
//
// A song goes out as it is when the client plays its codec and it isn't over the bitrate the
// client asked for. Otherwise it's converted once to AAC in an MP4 (with its index at the
// front, so a player can seek in it) and kept in cache/music for the next play. Songs are
// short, so the conversion takes a second or two and the reply simply waits for it.
//
// Query: token, bitrate (kbps cap: 96–320; lossless and anything bigger is converted),
//        codecs (what the client plays, e.g. mp3,aac,flac,alac,opus,vorbis,pcm; default is
//        what every current browser plays).

import express from 'express';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import mime from 'mime-types';
import { getDb } from '../config/database.js';
import { config } from '../config/env.js';
import { authenticateToken } from '../middleware/auth.js';
import { isItemHiddenForUser } from '../services/visibility.js';
import { requireLibraryFile } from '../utils/libraryPath.js';
import { sendRangedFile } from '../utils/fileStream.js';
import { sendError, codeForFsError, PlinthioError } from '../errors.js';
import { ITEM_ID_RE } from '../utils/ids.js';
import { localInputArgs } from '../services/probe.js';
import { logger } from '../services/logger.js';

const router = express.Router();

const MUSIC_CACHE = path.join(config.cacheDir, 'music');
fs.mkdirSync(MUSIC_CACHE, { recursive: true });

const BROWSER_CODECS = ['mp3', 'aac', 'flac', 'opus', 'vorbis', 'pcm'];
const KNOWN_CODECS = new Set([...BROWSER_CODECS, 'alac']);
const BITRATES = [96, 128, 160, 192, 256, 320];
const CACHE_MAX_BYTES = Math.max(0.1, parseFloat(process.env.MUSIC_CACHE_MAX_GB) || 5) * 1024 ** 3;
const CACHE_MAX_AGE_MS = 14 * 24 * 3600 * 1000;

// music-metadata's codec names → the short names clients send.
export function codecFamily(codec, container, format) {
  const c = String(codec || '').toLowerCase();
  if (/mpeg.*layer 3|^mp3/.test(c)) return 'mp3';
  if (/aac|mp4a/.test(c)) return 'aac';
  if (/alac/.test(c)) return 'alac';
  if (/flac/.test(c)) return 'flac';
  if (/opus/.test(c)) return 'opus';
  if (/vorbis/.test(c)) return 'vorbis';
  if (/pcm|lpcm|wave/.test(c)) return 'pcm';
  if (c) return c;
  // No codec read: judge by the file type.
  const f = String(format || container || '').toLowerCase();
  return { mp3: 'mp3', aac: 'aac', flac: 'flac', opus: 'opus', ogg: 'vorbis', oga: 'vorbis', wav: 'pcm', m4a: 'aac' }[f] || f;
}

export function parseCodecs(raw) {
  if (typeof raw !== 'string' || !raw) return new Set(BROWSER_CODECS);
  const asked = raw.toLowerCase().split(',').map((s) => s.trim()).filter((s) => KNOWN_CODECS.has(s));
  return asked.length ? new Set(asked) : new Set(BROWSER_CODECS);
}

export function parseBitrate(raw) {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return BITRATES.find((b) => b >= n) || BITRATES[BITRATES.length - 1];
}

// 'direct' or the AAC bitrate to convert at. `music` is the track's music_json.
export function streamPlan(music, format, { codecs, bitrate }) {
  const family = codecFamily(music?.codec, music?.container, format);
  const lossless = music?.lossless === true || ['flac', 'alac', 'pcm'].includes(family);
  const fileKbps = music?.bitrate ? Math.round(music.bitrate / 1000) : null;
  const playable = codecs.has(family);
  const underCap = bitrate == null || (!lossless && fileKbps != null && fileKbps <= bitrate * 1.1);
  if (playable && underCap) return { mode: 'direct', family };
  return { mode: 'convert', family, kbps: bitrate || 256 };
}

const converting = new Map();

function convert(itemId, src, kbps, signature) {
  const out = path.join(MUSIC_CACHE, `${itemId}-${kbps}-${signature}.m4a`);
  if (fs.existsSync(out)) {
    const now = new Date();
    fs.utimes(out, now, now, () => {});
    return Promise.resolve(out);
  }
  if (converting.has(out)) return converting.get(out);
  const tmp = `${out}.${process.pid}.part.m4a`;
  const job = new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', ...localInputArgs(), '-i', src,
      '-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', `${kbps}k`, '-ac', '2',
      // Index first, so a player can seek before the whole file has arrived.
      '-movflags', '+faststart', '-map_metadata', '-1', tmp
    ]);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    proc.on('error', (err) => reject(new PlinthioError('P303', undefined, { cause: err })));
    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(tmp)) {
        fs.renameSync(tmp, out);
        resolve(out);
      } else {
        fs.rmSync(tmp, { force: true });
        reject(new PlinthioError(/Input\/output error/i.test(stderr) ? 'P302' : 'P304', undefined, { cause: new Error(stderr.trim() || `ffmpeg exited ${code}`) }));
      }
    });
  }).finally(() => converting.delete(out));
  converting.set(out, job);
  return job;
}

// Oldest converted songs go first past the size budget; anything unused for two weeks goes anyway.
export function sweepMusicCache(maxBytes = CACHE_MAX_BYTES) {
  let entries = [];
  try {
    entries = fs.readdirSync(MUSIC_CACHE).filter((n) => n.endsWith('.m4a') && !n.includes('.part.')).map((name) => {
      const full = path.join(MUSIC_CACHE, name);
      const st = fs.statSync(full);
      return { full, size: st.size, used: st.mtimeMs };
    });
  } catch { return 0; }
  const now = Date.now();
  let total = entries.reduce((a, e) => a + e.size, 0);
  let removed = 0;
  for (const e of entries.sort((a, b) => a.used - b.used)) {
    if (total <= maxBytes && now - e.used < CACHE_MAX_AGE_MS) continue;
    fs.rmSync(e.full, { force: true });
    total -= e.size;
    removed++;
  }
  return removed;
}
setInterval(() => {
  try { sweepMusicCache(); } catch (err) { logger.warn('media', `Music cache sweep failed: ${err.message}`); }
}, 60 * 60 * 1000).unref();

async function resolveTrack(req, res) {
  if (!ITEM_ID_RE.test(req.params.id)) {
    res.status(400).json({ error: 'Invalid item id' });
    return null;
  }
  const db = await getDb();
  const item = await db.get("SELECT id, path, format, music_json, file_size, updated_at FROM items WHERE id = ? AND media_type = 'music'", [req.params.id]);
  if (!item || await isItemHiddenForUser(db, req.params.id, req.user)) {
    sendError(req, res, 'P300');
    return null;
  }
  const filePath = await requireLibraryFile(req, res, item.path);
  if (!filePath) return null;
  let music = null;
  try { music = item.music_json ? JSON.parse(item.music_json) : null; } catch { /* treat as unknown */ }
  return { item, filePath, music };
}

// How a song would be sent to this client, without sending it (the apps report it).
router.get('/:id/info', authenticateToken, async (req, res) => {
  try {
    const t = await resolveTrack(req, res);
    if (!t) return;
    const plan = streamPlan(t.music, t.item.format, { codecs: parseCodecs(req.query.codecs), bitrate: parseBitrate(req.query.bitrate) });
    res.json({
      method: plan.mode === 'direct' ? 'direct' : 'transcode',
      codec: plan.family,
      bitrate: plan.mode === 'direct' ? (t.music?.bitrate ? Math.round(t.music.bitrate / 1000) : null) : plan.kbps,
      lossless: t.music?.lossless === true,
      sampleRate: t.music?.sampleRate || null,
      bitsPerSample: t.music?.bitsPerSample || null,
      container: plan.mode === 'direct' ? t.item.format : 'm4a'
    });
  } catch (err) {
    sendError(req, res, err?.plinthioCode || codeForFsError(err, { playback: true }) || 'P000', { err });
  }
});

router.get('/:id/stream', authenticateToken, async (req, res) => {
  try {
    const t = await resolveTrack(req, res);
    if (!t) return;
    const plan = streamPlan(t.music, t.item.format, { codecs: parseCodecs(req.query.codecs), bitrate: parseBitrate(req.query.bitrate) });
    res.setHeader('X-Plinthio-Play-Method', plan.mode === 'direct' ? 'direct' : 'transcode');
    if (plan.mode === 'direct') {
      const stat = fs.statSync(t.filePath);
      let type = mime.lookup(t.item.path) || 'audio/mpeg';
      if (/\.(m4a|alac)$/i.test(t.item.path)) type = 'audio/mp4';
      if (/\.opus$/i.test(t.item.path)) type = 'audio/ogg';
      return sendRangedFile(req, res, t.filePath, stat.size, type);
    }
    // A changed file is a new conversion: the name carries its size.
    const out = await convert(t.item.id, t.filePath, plan.kbps, String(t.item.file_size || 0));
    res.setHeader('Cache-Control', 'private, max-age=86400');
    sendRangedFile(req, res, out, fs.statSync(out).size, 'audio/mp4');
  } catch (err) {
    sendError(req, res, err?.plinthioCode || codeForFsError(err, { playback: true }) || 'P000', { err });
  }
});

export default router;
