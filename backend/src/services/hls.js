import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { config } from '../config/env.js';
import { PlinthioError } from '../errors.js';
import { logger } from './logger.js';
import { getActiveHwaccel, hwaccelConfig } from './hwaccel.js';
import { localInputArgs } from './probe.js';

const HLS_DIR = path.join(config.cacheDir, 'hls');
if (!fs.existsSync(HLS_DIR)) fs.mkdirSync(HLS_DIR, { recursive: true });

export const SEGMENT_SECONDS = 3;
// Jobs with no requests for this long are reaped, so abandoned playback doesn't leave encoders running.
const IDLE_REAP_MS = 25 * 1000;
const REAP_SWEEP_MS = 10 * 1000;
const SEGMENT_WAIT_TIMEOUT_MS = 15 * 1000;
// A run's first segment also waits for ffmpeg to start and seek (4K over a network share is slow).
const FIRST_SEGMENT_WAIT_TIMEOUT_MS = 40 * 1000;
const SEGMENT_POLL_INTERVAL_MS = 50;
// A transcode asked for a segment this far past what it has made waits for it; further
// ahead, the encode starts again from there (seeking).
const RUN_AHEAD_SEGMENTS = 5;
// Old runs kept per profile; the oldest idle ones go past this.
const MAX_RUNS_PER_PROFILE = 24;

// Generous bitrates: a self-hosted server is usually reached over a LAN or tunnel. 1440p and
// 2160p are only offered with a hardware encoder: software x264 can't keep up with them.
const QUALITY_LADDER = [
  { name: '2160p', height: 2160, bitrate: 20000, hwOnly: true, level: '640033' },
  { name: '1440p', height: 1440, bitrate: 12000, hwOnly: true, level: '640032' },
  { name: '1080p', height: 1080, bitrate: 8000, level: '640028' },
  { name: '720p', height: 720, bitrate: 4000, level: '64001f' },
  { name: '480p', height: 480, bitrate: 1500, level: '64001e' }
];

// Remuxes copy the source streams, so they have a single rendition.
const SOURCE_QUALITY = 'source';

// "720p-a0" (quality, audio track) or "720p-a0-s2" (with subtitle track 2 drawn into the picture).
const PROFILE_RE = /^(source|2160p|1440p|1080p|720p|480p)-a(\d{1,2})(?:-s(\d{1,2}))?$/;

const jobs = new Map();
// Last request time per job directory, for the size sweep's eviction order.
const dirLastUsed = new Map();

export function parseProfile(profile) {
  const match = PROFILE_RE.exec(profile || '');
  if (!match) return null;
  return { quality: match[1], audioTrack: parseInt(match[2], 10), burn: match[3] == null ? null : parseInt(match[3], 10) };
}

export function formatProfile(quality, audioTrack, burn = null) {
  return `${quality}-a${audioTrack}${burn == null ? '' : `-s${burn}`}`;
}

// Renditions for a source: one for a remux, else every rung not taller than the source (at
// least one). `hw`: a hardware encoder is in use, so the 1440p and 2160p rungs are offered.
export function buildLadder(playbackInfo, { hw = false } = {}) {
  if (playbackInfo.mode === 'remux') {
    return [{ name: SOURCE_QUALITY, height: playbackInfo.height || 0, bitrate: 8000 }];
  }

  const sourceHeight = playbackInfo.height || 1080;
  // A 3840×1600 scope film is "2160p" even though it's 1600 tall: judge by the larger rung
  // the picture fills, with a little slack for odd crops.
  const rungs = QUALITY_LADDER.filter((rung) => (hw || !rung.hwOnly) && rung.height <= sourceHeight * 1.05 + 8);
  return rungs.length > 0 ? rungs : [QUALITY_LADDER[QUALITY_LADDER.length - 1]];
}

export function rungFor(name) {
  return QUALITY_LADDER.find((r) => r.name === name) || null;
}

// ─── Audio ─────────────────────────────────────────────────────────────────────────────
// Browsers: anything they decode is copied (the player's default before apps could say more).
// Apps send ?audioCodecs= and ?audioChannels=: what they decode is copied when it may go into
// HLS (AAC, AC-3, E-AC-3, MP3, so Dolby surround reaches the TV untouched); the rest becomes
// AAC with up to the channels they asked for (5.1 AAC instead of a stereo fold-down).
const BROWSER_COPY_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);
// FLAC and ALAC are allowed in fMP4 HLS too, for apps that say they play them.
const HLS_COPY_AUDIO = new Set(['aac', 'ac3', 'eac3', 'mp3', 'flac', 'alac']);
export const CLIENT_AUDIO_CODECS = ['aac', 'ac3', 'eac3', 'mp3', 'flac', 'opus', 'alac', 'vorbis', 'dts', 'truehd'];

export function parseClientAudio(codecsRaw, channelsRaw) {
  const asked = typeof codecsRaw === 'string' && codecsRaw
    ? CLIENT_AUDIO_CODECS.filter((c) => codecsRaw.toLowerCase().split(',').map((x) => x.trim()).includes(c))
    : null;
  const ch = parseInt(channelsRaw, 10);
  return { audioCodecs: asked && asked.length ? asked : null, audioChannels: Number.isFinite(ch) ? Math.max(1, Math.min(8, ch)) : null };
}

// How one audio track goes out: copied, or AAC with this many channels. `tag` names it in the
// cache folder, so clients that get different audio never share segments.
export function audioPlan(track, caps = {}) {
  const codec = track?.codec || null;
  const copyable = caps.audioCodecs
    ? new Set(caps.audioCodecs.filter((c) => HLS_COPY_AUDIO.has(c)))
    : BROWSER_COPY_AUDIO;
  const custom = !!(caps.audioCodecs || caps.audioChannels);
  if (codec && copyable.has(codec)) return { copy: true, codec, channels: track.channels || 2, tag: custom ? 'acopy' : '' };
  const channels = Math.max(1, Math.min(track?.channels || 2, caps.audioChannels || 2, 6));
  const bitrate = channels > 2 ? 384 : 160;
  return { copy: false, codec: 'aac', channels, bitrate, tag: custom || channels > 2 ? `aac${channels}` : '' };
}

// RFC 6381 codec names for the master playlist.
export function audioCodecString(codec) {
  return { aac: 'mp4a.40.2', mp3: 'mp4a.40.34', ac3: 'ac-3', eac3: 'ec-3', opus: 'Opus', flac: 'fLaC', alac: 'alac' }[codec] || 'mp4a.40.2';
}

// ─── HDR ───────────────────────────────────────────────────────────────────────────────
// An H.264 conversion is SDR. Without tone mapping an HDR picture comes out grey and washed
// out, so HDR sources are mapped to SDR (zscale + tonemap; Debian's ffmpeg has both).
let tonemapCheck = null;
export function canTonemap() {
  if (!tonemapCheck) {
    tonemapCheck = new Promise((resolve) => {
      const proc = spawn('ffmpeg', ['-hide_banner', '-filters']);
      let out = '';
      proc.stdout.on('data', (d) => { out += d; });
      proc.on('error', () => resolve(false));
      proc.on('close', () => resolve(/\bzscale\b/.test(out) && /\btonemap\b/.test(out)));
    });
  }
  return tonemapCheck;
}

// The source's transfer is stated rather than trusted to the stream tags, which some
// remuxes lose; BT.2020 is assumed, as every HDR format uses it.
function tonemapChain(kind) {
  const transfer = kind === 'hlg' ? 'arib-std-b67' : 'smpte2084';
  return [
    `zscale=tin=${transfer}:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100`, 'format=gbrpf32le', 'zscale=p=bt709',
    'tonemap=tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv'
  ];
}

// The filter graph for a transcode: optional burned-in picture subtitles (scaled to the
// video's own size first, so 1080p PGS lands right on a 4K picture), scaling, tone mapping
// (`tonemap`: the source's HDR kind), then whatever hands frames to the encoder.
export function videoFilterGraph({ height, burn = null, tonemap = false, upload = 'format=yuv420p' }) {
  const chain = [`scale=-2:${height}`];
  if (tonemap) chain.push(...tonemapChain(tonemap));
  if (upload) chain.push(upload);
  if (burn == null) return `[0:v:0]${chain.join(',')}[vout]`;
  return `[0:s:${burn}][0:v:0]scale2ref[sub][base];[base][sub]overlay=eof_action=pass:repeatlast=0,${chain.join(',')}[vout]`;
}

const PER_USER_ENCODES = 2;
const MAX_ENCODES = Math.max(1, parseInt(process.env.TRANSCODE_LIMIT, 10) || 4);
const PER_USER_REMUXES = 3;
const MAX_REMUXES = Math.max(1, parseInt(process.env.REMUX_LIMIT, 10) || Math.max(8, MAX_ENCODES * 2));

// Encodes cost real CPU, so they're capped. Past PER_USER_ENCODES a user's oldest encode is
// stopped (usually a quality switch); past the server cap a new one gets P305.
// Remuxes are cheap on CPU but each writes a full copy to the cache, so they get the same
// limits with more headroom.
const LIMITS = {
  transcode: { perUser: PER_USER_ENCODES, max: MAX_ENCODES },
  remux: { perUser: PER_USER_REMUXES, max: MAX_REMUXES }
};

// Starts admitted past the caps but not yet spawned (building args awaits). Keyed like `jobs`.
// Duplicate requests share the promise, and the caps count these so a parallel burst can't
// all pass the check.
const pendingStarts = new Map();

// Everything holding (or about to hold) an ffmpeg process of this kind, oldest first.
function activeSlots(mode) {
  const running = [...jobs.values()].filter((job) => job.mode === mode && !job.exited && job.proc);
  const pending = [...pendingStarts.values()].filter((start) => start.mode === mode && !start.cancelled);
  return [...running, ...pending].sort((a, b) => a.lastRequestedAt - b.lastRequestedAt);
}

function stopSlot(slot) {
  if (slot.pending) {
    // No process yet: startJob sees the flag once its await returns and never spawns.
    slot.cancelled = true;
    return;
  }
  killJob(slot);
  slot.exited = true;
  if (jobs.get(slot.mapKey) === slot) jobs.delete(slot.mapKey);
}

// Synchronous so the caller registers its pending start in the same tick. `replacing`: the
// run this start takes over from (a seek), which doesn't count against the caps.
function makeRoom(mode, userId, replacing = null) {
  const limit = LIMITS[mode];
  if (userId) {
    const now = Date.now();
    // Never stop a job someone else is also watching.
    const mine = activeSlots(mode)
      .filter((slot) => slot !== replacing && slot.ownerId === userId && !hasOtherActiveViewers(slot, userId, now));
    while (mine.length >= limit.perUser) stopSlot(mine.shift());
  }
  const others = activeSlots(mode).filter((slot) => slot !== replacing);
  if (others.length >= limit.max) throw new PlinthioError('P305');
}

function jobDir(itemId, profile) {
  return path.join(HLS_DIR, itemId, profile);
}

// ─── Transcode runs ────────────────────────────────────────────────────────────────────
// A transcode is served as a complete playlist (every segment, from the duration), so a player
// can seek anywhere. ffmpeg makes the segments in runs: each starts at some segment and writes
// into its own folder (run-00042/), listing the segments it has finished in its stream.m3u8.
// A request for a segment no run has made, and the running one won't reach soon, starts a new
// run there. Keyframes are forced every SEGMENT_SECONDS, so every run cuts at the same times.

export function runDirFor(dir, startSegment) {
  return path.join(dir, `run-${String(startSegment).padStart(5, '0')}`);
}

const listCache = new Map();
// Segment numbers a run's playlist lists (finished ones), and whether the run reached the end.
export function runSegments(playlistPath) {
  let stat;
  try { stat = fs.statSync(playlistPath); } catch { return { done: new Set(), ended: false, last: -1 }; }
  const key = `${stat.mtimeMs}:${stat.size}`;
  const cached = listCache.get(playlistPath);
  if (cached && cached.key === key) return cached.value;
  const text = fs.readFileSync(playlistPath, 'utf8');
  const done = new Set();
  let last = -1;
  for (const m of text.matchAll(/seg_(\d{5})\.m4s/g)) {
    const n = parseInt(m[1], 10);
    done.add(n);
    if (n > last) last = n;
  }
  const value = { done, ended: text.includes('#EXT-X-ENDLIST'), last };
  if (listCache.size > 2000) listCache.clear();
  listCache.set(playlistPath, { key, value });
  return value;
}

function runDirs(dir) {
  try {
    return fs.readdirSync(dir).filter((n) => /^run-\d{5}$/.test(n)).sort().map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}

// A finished segment from any run, or null.
export function findSegment(dir, index) {
  const name = `seg_${String(index).padStart(5, '0')}.m4s`;
  for (const run of runDirs(dir)) {
    if (runSegments(path.join(run, 'stream.m3u8')).done.has(index)) {
      const file = path.join(run, name);
      if (fs.existsSync(file)) return file;
    }
  }
  return null;
}

// Any run's init segment (they're the same for one profile), the running one's first.
export function findInit(dir, preferRun = null) {
  for (const run of [preferRun, ...runDirs(dir)].filter(Boolean)) {
    const file = path.join(run, 'init.mp4');
    try { if (fs.statSync(file).size > 0) return file; } catch { /* not yet */ }
  }
  return null;
}

// A last scrap under a quarter second (audio running past the picture) rides on the segment
// before it: ffmpeg only cuts on a video frame.
export function segmentCount(duration) {
  return Math.max(1, Math.ceil((duration - 0.25) / SEGMENT_SECONDS));
}

// The playlist a transcode is served as: every segment of the title, ending in ENDLIST.
export function vodPlaylist(duration, query = '') {
  const count = segmentCount(duration);
  const lines = [
    '#EXTM3U', '#EXT-X-VERSION:7', `#EXT-X-TARGETDURATION:${SEGMENT_SECONDS + 1}`,
    '#EXT-X-PLAYLIST-TYPE:VOD', '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-INDEPENDENT-SEGMENTS',
    `#EXT-X-MAP:URI="init.mp4${query}"`
  ];
  for (let i = 0; i < count; i++) {
    const len = i === count - 1 ? Math.max(0.1, duration - i * SEGMENT_SECONDS) : SEGMENT_SECONDS;
    lines.push(`#EXTINF:${len.toFixed(6)},`, `seg_${String(i).padStart(5, '0')}.m4s${query}`);
  }
  lines.push('#EXT-X-ENDLIST');
  return `${lines.join('\n')}\n`;
}

// Past MAX_RUNS_PER_PROFILE, the oldest runs not in use go.
function pruneRuns(dir, keep) {
  const runs = runDirs(dir).filter((r) => r !== keep);
  const extra = runs.length + 1 - MAX_RUNS_PER_PROFILE;
  if (extra <= 0) return;
  const byAge = runs.map((r) => {
    let m = 0;
    try { m = fs.statSync(r).mtimeMs; } catch { /* gone */ }
    return { r, m };
  }).sort((a, b) => a.m - b.m);
  for (const { r } of byAge.slice(0, extra)) fs.rmSync(r, { recursive: true, force: true });
}

async function buildEncodeArgs(mode, quality, audioTrack, opts = {}) {
  const audio = opts.audio || (opts.audioTranscode ? { copy: false, channels: 2, bitrate: 160 } : { copy: true });
  const audioArgs = audio.copy
    ? ['-c:a', 'copy']
    : ['-c:a', 'aac', '-ac', String(audio.channels || 2), '-b:a', `${audio.bitrate || 160}k`];
  const audioMap = ['-map', `0:a:${audioTrack}?`];

  if (mode === 'remux') {
    // -fflags +igndts+genpts: smooth timestamps from input
    // -tag:v hvc1: required for Chromium/Safari hardware HEVC decode in fMP4
    // -copyts -avoid_negative_ts disabled: preserves timestamps with zero keyframe wait
    const isHevc = opts.videoCodec === 'hevc' || opts.isHevc;
    const videoTagArgs = isHevc ? ['-tag:v', 'hvc1'] : [];
    const remuxTsFlags = ['-copyts', '-avoid_negative_ts', 'disabled', '-max_muxing_queue_size', '2048'];
    return {
      inputArgs: ['-fflags', '+igndts+genpts'],
      outputArgs: ['-map', '0:v:0', ...audioMap, '-c:v', 'copy', ...videoTagArgs, ...audioArgs, ...remuxTsFlags],
      isHw: false
    };
  }

  const rung = rungFor(quality) || rungFor('720p');
  const accelName = await getActiveHwaccel();
  const accel = accelName ? hwaccelConfig(accelName) : null;
  const tonemap = opts.hdr && await canTonemap() ? opts.hdr : null;
  const start = Math.max(0, opts.startSegment || 0) * SEGMENT_SECONDS;
  // Fast input seek to the run's first segment; the output keeps the title's own timeline.
  const seekIn = start > 0 ? ['-ss', String(start)] : [];
  const keyframes = ['-force_key_frames', `expr:gte(t,n_forced*${SEGMENT_SECONDS})`];
  const timeline = start > 0 ? ['-output_ts_offset', String(start)] : [];
  const common = ['-max_muxing_queue_size', '2048'];

  if (accel) {
    return {
      inputArgs: [...accel.deviceArgs, ...seekIn],
      outputArgs: [
        '-filter_complex', videoFilterGraph({ height: rung.height, burn: opts.burn, tonemap, upload: accel.upload || 'format=yuv420p' }),
        '-map', '[vout]', ...audioMap,
        '-c:v', accel.encoder,
        '-b:v', `${rung.bitrate}k`,
        '-maxrate', `${rung.bitrate}k`,
        '-bufsize', `${rung.bitrate * 2}k`,
        ...keyframes, ...(accel.keyframeArgs || []),
        ...audioArgs, ...timeline, ...common
      ],
      isHw: true
    };
  }

  // Software fallback: capped threads and 'ultrafast' so low-power hosts keep up.
  return {
    inputArgs: seekIn,
    outputArgs: [
      '-filter_complex', videoFilterGraph({ height: rung.height, burn: opts.burn, tonemap, upload: 'format=yuv420p' }),
      '-map', '[vout]', ...audioMap,
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '26',
      '-threads', '2',
      '-maxrate', `${rung.bitrate}k`,
      '-bufsize', `${rung.bitrate * 2}k`,
      ...keyframes, '-sc_threshold', '0',
      ...audioArgs, ...timeline, ...common
    ],
    isHw: false
  };
}

// The cache folder for a profile: the URL's profile, plus how the audio goes out when it
// isn't the browser default, plus "copy" for a converted copy.
export function profileDirName(profile, opts = {}) {
  return profile + (opts.audio?.tag ? `-${opts.audio.tag}` : '') + (opts.variant ? `-${opts.variant}` : '');
}

// The cache folder a job with these options uses (as getOrStartJob works it out).
export function jobDirFor(itemId, opts = {}) {
  const mode = opts.mode === 'remux' ? 'remux' : 'transcode';
  const quality = mode === 'remux' ? SOURCE_QUALITY : (opts.quality || '720p');
  const audioTrack = Number.isInteger(opts.audioTrack) ? opts.audioTrack : 0;
  const burn = mode === 'transcode' && Number.isInteger(opts.burn) ? opts.burn : null;
  return jobDir(itemId, profileDirName(formatProfile(quality, audioTrack, burn), opts));
}

// The running job for that folder, if any (to keep it alive while finished segments are served).
export function runningJobFor(dir, userId = null) {
  const running = [...jobs.values()].filter((job) => job.dir === dir && !job.exited);
  return running.find((job) => job.ownerId === userId) || running[0] || null;
}

/**
 * Starts (or reuses) a progressive HLS encode for one profile of an item. A transcode takes
 * opts.startSegment: the running encode is reused when it covers that segment (or will
 * shortly), otherwise a new run starts there.
 * No await may sit between the existing-job checks and registering the pending start,
 * or parallel requests could each spawn ffmpeg.
 */
export function getOrStartJob(itemId, filePath, opts = {}) {
  const mode = opts.mode === 'remux' ? 'remux' : 'transcode';
  const quality = mode === 'remux' ? SOURCE_QUALITY : (opts.quality || '720p');
  const audioTrack = Number.isInteger(opts.audioTrack) ? opts.audioTrack : 0;
  const burn = mode === 'transcode' && Number.isInteger(opts.burn) ? opts.burn : null;
  const profile = profileDirName(formatProfile(quality, audioTrack, burn), opts);
  const baseKey = `${itemId}:${profile}`;
  let mapKey = baseKey;
  const dir = jobDir(itemId, profile);
  const startSegment = mode === 'transcode' ? Math.max(0, opts.startSegment || 0) : 0;
  const now = Date.now();
  dirLastUsed.set(dir, now);

  // Whether a run covers a segment: it starts at or before it and has made it, or is about to.
  const covers = (run) => {
    if (mode !== 'transcode') return true;
    if (startSegment < run.startSegment) return false;
    if (run.pending) return startSegment <= run.startSegment + RUN_AHEAD_SEGMENTS;
    const made = runSegments(run.playlistPath).last;
    return startSegment <= Math.max(made, run.startSegment - 1) + 1 + RUN_AHEAD_SEGMENTS;
  };

  try {
    // A transcode someone else is watching elsewhere in the title isn't moved: this viewer gets
    // a run of their own (the segments still land in the same folder for both to use).
    const keys = mode === 'transcode' && opts.userId ? [baseKey, `${baseKey}#${opts.userId}`] : [baseKey];
    for (const key of keys) {
      const existing = jobs.get(key);
      if (existing && !existing.exited && covers(existing)) {
        existing.lastRequestedAt = now;
        return Promise.resolve(existing);
      }
      const starting = pendingStarts.get(key);
      if (starting && !starting.cancelled && covers(starting)) {
        starting.lastRequestedAt = now;
        return starting.promise;
      }
    }
    const busy = (key) => {
      const slot = [jobs.get(key), pendingStarts.get(key)].find((x) => x && !x.exited && !x.cancelled);
      return slot && opts.userId && slot.ownerId !== opts.userId && hasOtherActiveViewers(slot, opts.userId, now);
    };
    mapKey = keys.length > 1 && busy(baseKey) ? keys[1] : baseKey;
    const existing = jobs.get(mapKey);
    const starting = pendingStarts.get(mapKey);

    fs.mkdirSync(dir, { recursive: true });

    if (mode === 'remux') {
      const playlistPath = path.join(dir, 'media.m3u8');
      // A previous run finished this profile; serve it from disk.
      if (fs.existsSync(playlistPath) && fs.readFileSync(playlistPath, 'utf8').includes('#EXT-X-ENDLIST')) {
        const finished = { mapKey, profile, quality, audioTrack, mode, dir, playlistPath, proc: null, exited: true, error: null, lastRequestedAt: now };
        jobs.set(mapKey, finished);
        return Promise.resolve(finished);
      }
    }

    // A seek: the run being replaced doesn't count against this person's encodes.
    const replacing = (existing && !existing.exited) ? existing : (starting && !starting.cancelled ? starting : null);
    makeRoom(mode, opts.userId, replacing);
    if (replacing) stopSlot(replacing);

    const runDir = mode === 'transcode' ? runDirFor(dir, startSegment) : dir;
    const playlistPath = path.join(runDir, mode === 'transcode' ? 'stream.m3u8' : 'media.m3u8');
    const start = {
      pending: true,
      mapKey,
      mode,
      ownerId: opts.userId || null,
      cancelled: false,
      lastRequestedAt: now,
      startSegment,
      playlistPath,
      promise: null
    };
    start.promise = startJob(start, { itemId, filePath, profile, quality, audioTrack, dir, runDir, playlistPath, opts: { ...opts, burn, startSegment } })
      .finally(() => {
        if (pendingStarts.get(mapKey) === start) pendingStarts.delete(mapKey);
      });
    pendingStarts.set(mapKey, start);
    return start.promise;
  } catch (err) {
    return Promise.reject(err);
  }
}

async function startJob(start, { itemId, filePath, profile, quality, audioTrack, dir, runDir, playlistPath, opts }) {
  const { mapKey, mode } = start;
  const { inputArgs, outputArgs } = await buildEncodeArgs(mode, quality, audioTrack, opts);

  // Cancelled while building args; don't spawn.
  if (start.cancelled) throw new PlinthioError('P305');

  const transcode = mode === 'transcode';
  // cwd is the run's folder so segment URIs in its playlist stay relative.
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    ...inputArgs,
    ...localInputArgs(),
    '-i', filePath,
    ...outputArgs,
    '-f', 'hls',
    '-hls_time', String(SEGMENT_SECONDS),
    // 'event' so clients can play while the playlist grows; ffmpeg appends #EXT-X-ENDLIST at the end.
    '-hls_playlist_type', 'event',
    '-hls_segment_type', 'fmp4',
    '-hls_fmp4_init_filename', 'init.mp4',
    '-hls_segment_filename', 'seg_%05d.m4s',
    '-hls_list_size', '0',
    // A run that starts mid-title keeps the title's own times in its fragments (frag_discont),
    // so its segments line up with every other run's under the same init segment.
    ...(transcode ? ['-start_number', String(opts.startSegment || 0), '-hls_segment_options', 'movflags=+frag_discont'] : []),
    path.basename(playlistPath)
  ];

  // The directory may have been swept while the arguments were being worked out. A new run
  // starts clean: whatever an earlier run at the same segment left half-made is gone.
  if (transcode) {
    fs.rmSync(runDir, { recursive: true, force: true });
    listCache.delete(playlistPath);
  }
  fs.mkdirSync(runDir, { recursive: true });
  if (transcode) pruneRuns(dir, runDir);

  // No await from here to jobs.set, so the process is tracked from the moment it exists.
  const stale = jobs.get(mapKey);
  if (stale && !stale.exited) killJob(stale);

  const proc = spawn('ffmpeg', args, { cwd: runDir });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString().slice(0, 4000); });

  const job = {
    mapKey,
    ownerId: start.ownerId,
    profile,
    quality,
    audioTrack,
    mode,
    dir,
    runDir,
    startSegment: start.startSegment,
    playlistPath,
    proc,
    exited: false,
    error: null,
    startedAt: Date.now(),
    lastRequestedAt: Date.now()
  };

  proc.on('error', (err) => {
    job.exited = true;
    job.error = new PlinthioError('P303', undefined, { cause: err });
    logger.warn('media', `HLS ffmpeg spawn failed for item ${itemId}: ${err.message}`);
  });

  proc.on('close', (code) => {
    job.exited = true;
    // 255/SIGKILL is the normal result of the client disconnecting or seeking away.
    if (code && code !== 255 && stderr) {
      logger.warn('media', `HLS ffmpeg exited ${code} for item ${itemId} (${profile}): ${stderr.trim()}`);
      // Clear the failed output so the next request re-runs (e.g. a runtime hardware encoder failure).
      job.error = new PlinthioError(
        /Input\/output error/i.test(stderr) ? 'P302' : 'P304',
        undefined,
        { cause: new Error(stderr.trim().slice(0, 300)) }
      );
      // Only if nothing newer has taken over this directory since.
      const current = jobs.get(mapKey);
      if (!current || current === job) fs.rmSync(job.runDir, { recursive: true, force: true });
    }
  });

  jobs.set(mapKey, job);
  return job;
}

// Waits for a file to appear and stop growing, since ffmpeg writes segments non-atomically.
async function waitForStableFile(filePath, job, timeoutMs = SEGMENT_WAIT_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let lastSize = -1;

  while (Date.now() < deadline) {
    if (job.exited && job.error) throw job.error;
    if (fs.existsSync(filePath)) {
      const size = fs.statSync(filePath).size;
      // init.mp4 is written once atomically at the start of the job
      if (filePath.endsWith('init.mp4') && size > 0) return true;
      if (size > 0 && size === lastSize) return true;
      lastSize = size;
    } else if (job.exited) {
      // ffmpeg exited without producing this file.
      return false;
    }
    await new Promise((r) => setTimeout(r, SEGMENT_POLL_INTERVAL_MS));
  }
  return fs.existsSync(filePath);
}

export async function waitForPlaylist(job) {
  const deadline = Date.now() + SEGMENT_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (job.exited && job.error) throw job.error;
    if (fs.existsSync(job.playlistPath)) {
      const content = fs.readFileSync(job.playlistPath, 'utf8');
      if (content.includes('.m4s') || content.includes('#EXT-X-ENDLIST')) return true;
    }
    await new Promise((r) => setTimeout(r, SEGMENT_POLL_INTERVAL_MS));
  }
  return false;
}

export async function waitForSegment(job, filename) {
  const base = job.runDir || job.dir;
  const target = path.join(base, filename);
  // Filename comes from a route param; keep it inside the job directory.
  if (path.resolve(target) !== path.join(path.resolve(base), filename)) return null;
  if (job.mode === 'transcode') {
    if (filename === 'init.mp4') {
      const ok = await waitForStableFile(target, job, FIRST_SEGMENT_WAIT_TIMEOUT_MS);
      return ok ? target : null;
    }
    return waitForRunSegment(job, parseInt(filename.slice(4, 9), 10));
  }
  const ok = await waitForStableFile(target, job);
  return ok ? target : null;
}

// A transcode run's segment, once its playlist lists it (so it's whole).
async function waitForRunSegment(job, index) {
  // The run's first segments wait for ffmpeg to start and seek as well.
  const early = index - job.startSegment < 2;
  const deadline = Date.now() + (early ? FIRST_SEGMENT_WAIT_TIMEOUT_MS : SEGMENT_WAIT_TIMEOUT_MS);
  const file = path.join(job.runDir, `seg_${String(index).padStart(5, '0')}.m4s`);
  while (Date.now() < deadline) {
    if (job.exited && job.error) throw job.error;
    const state = runSegments(job.playlistPath);
    if (state.done.has(index)) return fs.existsSync(file) ? file : null;
    // Past the end, or the run finished without it.
    if (state.ended) return null;
    if (job.exited) {
      // Give the playlist a last look after ffmpeg exits.
      return runSegments(job.playlistPath).done.has(index) && fs.existsSync(file) ? file : null;
    }
    await new Promise((r) => setTimeout(r, SEGMENT_POLL_INTERVAL_MS));
  }
  return null;
}

// Jobs are shared per item + profile; viewers are tracked so one viewer's stop leaves the
// job running for others.
export function touchJob(job, viewerId) {
  const now = Date.now();
  job.lastRequestedAt = now;
  if (job.dir) dirLastUsed.set(job.dir, now);
  if (viewerId) {
    if (!job.viewers) job.viewers = new Map();
    job.viewers.set(viewerId, now);
  }
}

function hasOtherActiveViewers(job, viewerId, now) {
  if (!job.viewers) return false;
  for (const [id, seenAt] of job.viewers) {
    if (id !== viewerId && now - seenAt <= IDLE_REAP_MS) return true;
  }
  return false;
}

function killJob(job) {
  if (job.proc && !job.proc.killed) job.proc.kill('SIGKILL');
}

// Kills an item's ffmpeg jobs, unless another viewer is still using them.
export function stopItemJobs(itemId, viewerId = null) {
  const now = Date.now();
  for (const [mapKey, job] of jobs.entries()) {
    if (mapKey.startsWith(`${itemId}:`)) {
      if (viewerId) {
        job.viewers?.delete(viewerId);
        // Still watched by someone else; leave it to the idle reaper.
        if (hasOtherActiveViewers(job, viewerId, now)) continue;
      }
      killJob(job);
      job.exited = true;
      job.proc = null;
      jobs.delete(mapKey);
    }
  }
  // Cancel pending starts too, unless another account's.
  for (const [mapKey, start] of pendingStarts.entries()) {
    if (!mapKey.startsWith(`${itemId}:`)) continue;
    if (viewerId && start.ownerId && start.ownerId !== viewerId) continue;
    start.cancelled = true;
  }
}

// Running or pending transcodes; background conversions (services/compat.js) wait while any exist.
export function activeEncodeCount() {
  return activeSlots('transcode').length;
}

// Stops an item's jobs and deletes its cache, e.g. after the file was replaced.
export function dropItemHlsCache(itemId) {
  stopItemJobs(itemId);
  const itemDir = path.join(HLS_DIR, itemId);
  for (const dir of dirLastUsed.keys()) {
    if (dir.startsWith(itemDir + path.sep)) dirLastUsed.delete(dir);
  }
  fs.rmSync(itemDir, { recursive: true, force: true });
}

// No ffmpeg outlives the server process.
export function stopAllJobs() {
  for (const start of pendingStarts.values()) start.cancelled = true;
  for (const job of jobs.values()) killJob(job);
}
process.on('exit', stopAllJobs);

// Kills idle ffmpeg processes; their segments stay on disk for sweepHlsCache, so a returning
// viewer can reuse them.
function reapIdleJobs() {
  const now = Date.now();
  for (const [mapKey, job] of jobs.entries()) {
    if (job.exited) {
      jobs.delete(mapKey);
      continue;
    }
    if (now - job.lastRequestedAt > IDLE_REAP_MS) {
      killJob(job);
      jobs.delete(mapKey);
    }
  }
}

setInterval(reapIdleJobs, REAP_SWEEP_MS).unref();

// Size budget on top of the age sweep (each remux is a full copy). Least recently used
// directories go first; running or recently requested ones (EVICT_IDLE_MS) are kept.
const HLS_CACHE_MAX_BYTES = Math.max(1, parseFloat(process.env.HLS_CACHE_MAX_GB) || 40) * 1024 ** 3;
const EVICT_IDLE_MS = 10 * 60 * 1000;
const SIZE_SWEEP_MS = 5 * 60 * 1000;

function dirSize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      // Transcode runs keep their segments one folder down (run-00000/).
      if (entry.isDirectory()) { total += dirSize(path.join(dir, entry.name)); continue; }
      if (!entry.isFile()) continue;
      try { total += fs.statSync(path.join(dir, entry.name)).size; } catch { /* just removed */ }
    }
  } catch {
    // Directory went away mid-sweep.
  }
  return total;
}

function listJobDirs() {
  const dirs = [];
  let itemIds;
  try {
    itemIds = fs.readdirSync(HLS_DIR);
  } catch {
    return dirs;
  }
  for (const itemId of itemIds) {
    const itemDir = path.join(HLS_DIR, itemId);
    let profiles;
    try {
      profiles = fs.readdirSync(itemDir);
    } catch {
      continue;
    }
    for (const profile of profiles) dirs.push(path.join(itemDir, profile));
  }
  return dirs;
}

export function enforceHlsCacheBudget(maxBytes = HLS_CACHE_MAX_BYTES, idleMs = EVICT_IDLE_MS) {
  const now = Date.now();
  for (const [dir, usedAt] of dirLastUsed) {
    if (now - usedAt > 24 * 60 * 60 * 1000) dirLastUsed.delete(dir);
  }

  const running = new Set([...jobs.values()].filter((job) => !job.exited && job.proc).map((job) => job.dir));
  let total = 0;
  const entries = [];
  for (const dir of listJobDirs()) {
    const size = dirSize(dir);
    total += size;
    let lastUsed = dirLastUsed.get(dir);
    if (lastUsed === undefined) {
      try { lastUsed = fs.statSync(dir).mtimeMs; } catch { continue; }
    }
    entries.push({ dir, size, lastUsed });
  }
  if (total <= maxBytes) return 0;

  let freed = 0;
  entries.sort((a, b) => a.lastUsed - b.lastUsed);
  for (const entry of entries) {
    if (total <= maxBytes) break;
    if (running.has(entry.dir) || now - entry.lastUsed < idleMs) continue;
    const mapKey = [...jobs.entries()].find(([, job]) => job.dir === entry.dir)?.[0];
    if (mapKey) jobs.delete(mapKey);
    fs.rmSync(entry.dir, { recursive: true, force: true });
    try { fs.rmdirSync(path.dirname(entry.dir)); } catch { /* other profiles still there */ }
    dirLastUsed.delete(entry.dir);
    total -= entry.size;
    freed += entry.size;
  }
  if (freed > 0) {
    logger.info('media', `HLS cache over its ${Math.round(maxBytes / 1024 ** 3)} GB budget: removed ${Math.round(freed / 1024 ** 2)} MB of idle segments`);
  }
  return freed;
}

setInterval(() => {
  try { enforceHlsCacheBudget(); } catch (err) { logger.warn('media', `HLS cache size sweep failed: ${err.message}`); }
}, SIZE_SWEEP_MS).unref();

// A profile folder's last change, counting the transcode runs inside it.
function newestMtime(dir) {
  let newest = fs.statSync(dir).mtimeMs;
  for (const run of runDirs(dir)) {
    try { newest = Math.max(newest, fs.statSync(run).mtimeMs); } catch { /* gone */ }
  }
  return newest;
}

// Deletes HLS job directories untouched for longer than maxAgeMs.
export function sweepHlsCache(maxAgeMs = 24 * 60 * 60 * 1000) {
  if (!fs.existsSync(HLS_DIR)) return;
  const now = Date.now();
  for (const itemId of fs.readdirSync(HLS_DIR)) {
    const itemDir = path.join(HLS_DIR, itemId);
    let profiles;
    try {
      profiles = fs.readdirSync(itemDir);
    } catch {
      continue;
    }
    for (const profile of profiles) {
      const dir = path.join(itemDir, profile);
      try {
        if (now - newestMtime(dir) > maxAgeMs) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      } catch {
        // Already removed by another sweep.
      }
    }
    try {
      if (fs.readdirSync(itemDir).length === 0) fs.rmdirSync(itemDir);
    } catch {
      // ignore
    }
  }
  enforceHlsCacheBudget();
}
