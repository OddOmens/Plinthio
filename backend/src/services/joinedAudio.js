import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as mm from 'music-metadata';
import { config } from '../config/env.js';
import { logger, oneLine } from './logger.js';
import { localInputArgs, runProbe } from './probe.js';

// An audiobook split into parts (Quiet-Part01.mp3 … Part09.mp3, or one file per chapter)
// is catalogued as one title. The parts are joined into one file with a chapter per part,
// kept under DATA_DIR/joined, never in the library: every app then plays one file with a
// chapter list, as it does for an .m4b. The library's own files are only read.

export const JOINED_DIR = path.join(config.dataDir, 'joined');

const AUDIO_EXTS = new Set(['.m4b', '.mp3', '.m4a', '.flac', '.aac', '.ogg']);
const PROBE_TIMEOUT_MS = 15000;
// Copying is quick; a re-encode (FLAC, Ogg, mixed formats) of a long book takes minutes.
const JOIN_TIMEOUT_MS = 2 * 60 * 60 * 1000;
// A joined file nothing points at is removed, but not while a scan may be about to use it.
const SWEEP_MIN_AGE_MS = 60 * 60 * 1000;

// Words that number a part rather than name a book.
const PART_WORDS = /\b(part|pt|chapter|chap|ch|disc|disk|cd|track|section|file)\b/g;

/** What's left of a name once part numbers are removed: equal for parts of one book. */
export function partStem(name) {
  return String(name || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/, '')
    .replace(PART_WORDS, ' ')
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();
}

const naturalCompare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

async function readPartTags(filePath) {
  try {
    const { common } = await mm.parseFile(filePath, { duration: false, skipCovers: true });
    return {
      album: (common.album || '').trim(),
      title: (common.title || '').trim(),
      track: Number.isInteger(common.track?.no) ? common.track.no : null,
      disc: Number.isInteger(common.disk?.no) ? common.disk.no : null
    };
  } catch (e) {
    return { album: '', title: '', track: null, disc: null };
  }
}

/**
 * Files that look like parts of one book: they share an album tag (or have none) and their
 * titles or file names are the same once part numbers are taken out. Separate books in one
 * folder (a series tagged with the series as album) have different titles and names, so
 * they stay apart.
 */
export function looksLikeParts(parts) {
  if (parts.length < 2) return false;
  const same = (values) => values[0] !== '' && values.every((v) => v === values[0]);
  if (same(parts.map((p) => partStem(p.title)))) return true;
  if (same(parts.map((p) => partStem(path.basename(p.path))))) return true;
  return false;
}

function sortParts(parts) {
  return [...parts].sort((a, b) =>
    ((a.disc ?? 0) - (b.disc ?? 0)) ||
    ((a.track ?? Infinity) - (b.track ?? Infinity)) ||
    naturalCompare(path.basename(a.path), path.basename(b.path)));
}

/** The joined file's name: stable for a book's first part, never a path from the library. */
export const groupKey = (firstPath) => crypto.createHash('md5').update(`joined:${firstPath}`).digest('hex');

/**
 * Groups `files` (any media files from one scan) into multi-part audiobooks.
 * Returns Map<first part's path, { key, parts: [{ path, size, mtimeMs, title }], album, totalSize, signature }>.
 */
export async function findPartGroups(files) {
  const byDir = new Map();
  for (const file of files) {
    if (!AUDIO_EXTS.has(path.extname(file).toLowerCase())) continue;
    const dir = path.dirname(file);
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir).push(file);
  }

  const groups = new Map();
  for (const [, dirFiles] of byDir) {
    if (dirFiles.length < 2) continue;
    const byAlbum = new Map();
    for (const file of dirFiles) {
      const tags = await readPartTags(file);
      let stats;
      try { stats = fs.statSync(file); } catch (e) { continue; }
      const part = { path: file, size: stats.size, mtimeMs: Math.round(stats.mtimeMs), ...tags };
      if (!byAlbum.has(tags.album)) byAlbum.set(tags.album, []);
      byAlbum.get(tags.album).push(part);
    }
    for (const [album, candidates] of byAlbum) {
      if (!looksLikeParts(candidates)) continue;
      const parts = sortParts(candidates);
      const first = parts[0].path;
      const signature = crypto.createHash('md5')
        .update(parts.map((p) => `${p.path}\0${p.size}\0${p.mtimeMs}`).join('\n'))
        .digest('hex');
      groups.set(first, {
        key: groupKey(first),
        album,
        parts: parts.map(({ path: p, size, mtimeMs, title }) => ({ path: p, size, mtimeMs, title })),
        totalSize: parts.reduce((sum, p) => sum + p.size, 0),
        signature
      });
    }
  }
  return groups;
}

async function probeStream(filePath) {
  const result = await runProbe('ffprobe', [
    '-v', 'error', '-select_streams', 'a:0',
    '-show_entries', 'stream=codec_name,sample_rate,channels:format=duration',
    '-of', 'json', filePath
  ], PROBE_TIMEOUT_MS);
  if (!result || result.code !== 0) return null;
  try {
    const parsed = JSON.parse(result.stdout);
    const stream = parsed.streams?.[0];
    const duration = Number(parsed.format?.duration);
    if (!stream || !Number.isFinite(duration) || duration <= 0) return null;
    return { codec: stream.codec_name, sampleRate: stream.sample_rate, channels: stream.channels, duration };
  } catch (e) {
    return null;
  }
}

// ffmpeg concat lists quote paths in single quotes; a quote inside is written '\''.
const concatLine = (filePath) => `file '${filePath.replace(/'/g, "'\\''")}'`;
// FFMETADATA escapes = ; # and \ with a backslash; values stay on one line.
const metaValue = (value) => String(value).replace(/[\r\n]+/g, ' ').replace(/[=;#\\]/g, (c) => `\\${c}`);

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    const timer = setTimeout(() => proc.kill('SIGKILL'), JOIN_TIMEOUT_MS);
    proc.on('error', (err) => { clearTimeout(timer); reject(err); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(oneLine(stderr.trim().split('\n').pop() || `ffmpeg exited ${code}`)));
    });
  });
}

const sidecarPath = (key) => path.join(JOINED_DIR, `${key}.json`);

/** The joined file's details if it's already built from exactly these parts, else null. */
export function readyJoined(group) {
  try {
    const info = JSON.parse(fs.readFileSync(sidecarPath(group.key), 'utf8'));
    if (info.signature !== group.signature) return null;
    const file = path.join(JOINED_DIR, path.basename(info.file));
    if (!fs.existsSync(file)) return null;
    return { ...info, file: path.basename(info.file) };
  } catch (e) {
    return null;
  }
}

/**
 * Joins a group's parts, with one chapter per part. MP3s and AAC files that match are copied
 * without re-encoding; anything else becomes AAC. Resolves { file, ext, duration, size, signature }.
 */
export async function buildJoined(group) {
  const ready = readyJoined(group);
  if (ready) return ready;

  fs.mkdirSync(JOINED_DIR, { recursive: true });
  const probes = [];
  for (const part of group.parts) {
    const info = await probeStream(part.path);
    if (!info) throw new Error(`could not read ${path.basename(part.path)}`);
    probes.push(info);
  }

  const first = probes[0];
  const matching = probes.every((p) => p.codec === first.codec && p.sampleRate === first.sampleRate && p.channels === first.channels);
  let ext;
  let codecArgs;
  if (matching && first.codec === 'mp3') {
    ext = 'mp3';
    codecArgs = ['-c', 'copy', '-id3v2_version', '3', '-write_xing', '1', '-f', 'mp3'];
  } else if (matching && first.codec === 'aac') {
    ext = 'm4b';
    codecArgs = ['-c', 'copy', '-movflags', '+faststart', '-f', 'ipod'];
  } else {
    ext = 'm4b';
    codecArgs = ['-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-f', 'ipod'];
  }

  const listFile = path.join(JOINED_DIR, `${group.key}.list.txt`);
  const metaFile = path.join(JOINED_DIR, `${group.key}.meta.txt`);
  const outFile = `${group.key}.${ext}`;
  const tmpFile = path.join(JOINED_DIR, `${group.key}.part.${ext}`);

  let start = 0;
  const meta = [';FFMETADATA1'];
  if (group.album) meta.push(`title=${metaValue(group.album)}`, `album=${metaValue(group.album)}`);
  group.parts.forEach((part, i) => {
    const end = start + Math.round(probes[i].duration * 1000);
    meta.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${start}`, `END=${end}`, `title=${metaValue(part.title || `Part ${i + 1}`)}`);
    start = end;
  });

  try {
    fs.writeFileSync(listFile, group.parts.map((p) => concatLine(p.path)).join('\n') + '\n');
    fs.writeFileSync(metaFile, meta.join('\n') + '\n');
    await runFfmpeg([
      '-nostdin', '-v', 'error', '-y',
      ...localInputArgs(), '-f', 'concat', '-safe', '0', '-i', listFile,
      '-i', metaFile,
      '-map', '0:a', '-map_metadata', '1', '-map_chapters', '1',
      ...codecArgs, tmpFile
    ]);
    fs.renameSync(tmpFile, path.join(JOINED_DIR, outFile));
  } finally {
    for (const f of [listFile, metaFile, tmpFile]) {
      try { fs.unlinkSync(f); } catch (e) { /* not there */ }
    }
  }

  const info = {
    file: outFile,
    ext,
    duration: start / 1000,
    size: fs.statSync(path.join(JOINED_DIR, outFile)).size,
    signature: group.signature,
    parts: group.parts.length
  };
  fs.writeFileSync(sidecarPath(group.key), JSON.stringify(info));
  logger.info('scan', `Joined ${group.parts.length} parts of "${oneLine(group.album || path.basename(path.dirname(group.parts[0].path)))}" into one audiobook (${ext})`);
  return info;
}

/** The joined file an item plays, from its audio_parts column, or null. Never a library path. */
export function joinedFileFor(item) {
  if (!item?.audio_parts) return null;
  try {
    const { file } = JSON.parse(item.audio_parts);
    if (!file) return null;
    return path.join(JOINED_DIR, path.basename(file));
  } catch (e) {
    return null;
  }
}

/** Removes joined files (and their sidecars) that no item points at any more. */
export function sweepJoined(referencedFiles) {
  let entries;
  try { entries = fs.readdirSync(JOINED_DIR); } catch (e) { return 0; }
  const keepKeys = new Set([...referencedFiles].map((f) => path.basename(f).split('.')[0]));
  let removed = 0;
  for (const name of entries) {
    const key = name.split('.')[0];
    if (keepKeys.has(key)) continue;
    const full = path.join(JOINED_DIR, name);
    try {
      if (Date.now() - fs.statSync(full).mtimeMs < SWEEP_MIN_AGE_MS) continue;
      fs.unlinkSync(full);
      if (!name.endsWith('.json')) removed++;
    } catch (e) { /* gone already */ }
  }
  return removed;
}
