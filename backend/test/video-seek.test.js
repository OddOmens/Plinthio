import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { startTestServer, setupAdmin, authed } from './helpers/server.js';

const { allHwaccelNames, hwaccelConfig } = await import('../src/services/hwaccel.js');
const {
  audioPlan, parseProfile, formatProfile, videoFilterGraph, vodPlaylist, buildLadder, parseClientAudio
} = await import('../src/services/hls.js');

describe('conversion rules', () => {
  test('profiles name a quality, an audio track and an optional subtitle to draw in', () => {
    assert.deepEqual(parseProfile('720p-a1'), { quality: '720p', audioTrack: 1, burn: null });
    assert.deepEqual(parseProfile('2160p-a0-s3'), { quality: '2160p', audioTrack: 0, burn: 3 });
    assert.equal(parseProfile('720p-a1-x'), null);
    assert.equal(parseProfile('../etc'), null);
    assert.equal(formatProfile('1080p', 2, 4), '1080p-a2-s4');
  });

  test('4K and 1440p are only offered with a hardware encoder', () => {
    const uhd = { mode: 'transcode', height: 2160 };
    assert.deepEqual(buildLadder(uhd).map((r) => r.name), ['1080p', '720p', '480p']);
    assert.deepEqual(buildLadder(uhd, { hw: true }).map((r) => r.name), ['2160p', '1440p', '1080p', '720p', '480p']);
    // A scope film (3840×1600) still gets its 1440p rung.
    assert.deepEqual(buildLadder({ mode: 'transcode', height: 1600 }, { hw: true }).map((r) => r.name), ['1440p', '1080p', '720p', '480p']);
  });

  test('browsers get audio they decode copied, other audio as stereo AAC', () => {
    assert.equal(audioPlan({ codec: 'aac', channels: 2 }).copy, true);
    assert.deepEqual(audioPlan({ codec: 'ac3', channels: 6 }), { copy: false, codec: 'aac', channels: 2, bitrate: 160, tag: '' });
  });

  test('apps that play Dolby audio get it untouched; others get 5.1 AAC when they ask for it', () => {
    const caps = parseClientAudio('aac,ac3,eac3', '6');
    assert.equal(audioPlan({ codec: 'eac3', channels: 6 }, caps).copy, true);
    assert.deepEqual(audioPlan({ codec: 'dts', channels: 6 }, caps), { copy: false, codec: 'aac', channels: 6, bitrate: 384, tag: 'aac6' });
    // Opus can't go into these HLS streams even for a client that plays it.
    assert.equal(audioPlan({ codec: 'opus', channels: 2 }, parseClientAudio('aac,opus', null)).copy, false);
  });

  test('every hardware encoder says how frames reach it and how it keeps keyframes on time', () => {
    // The Mac (VideoToolbox) and AMD (AMF) encoders once lacked these and every segment failed.
    for (const name of allHwaccelNames()) {
      const cfg = hwaccelConfig(name);
      assert.equal(typeof cfg.upload, 'string', `${name} upload`);
      assert.ok(Array.isArray(cfg.keyframeArgs), `${name} keyframeArgs`);
    }
    assert.ok(allHwaccelNames().includes('videotoolbox') && allHwaccelNames().includes('amf'));
  });

  test('picture subtitles are scaled to the picture, then drawn in before scaling', () => {
    const graph = videoFilterGraph({ height: 720, burn: 2, tonemap: 'hdr10' });
    assert.match(graph, /^\[0:s:2\]\[0:v:0\]scale2ref\[sub\]\[base\];\[base\]\[sub\]overlay/);
    assert.match(graph, /scale=-2:720,zscale=tin=smpte2084.*tonemap=tonemap=hable.*format=yuv420p\[vout\]$/);
    assert.equal(videoFilterGraph({ height: 480 }), '[0:v:0]scale=-2:480,format=yuv420p[vout]');
  });

  test('a conversion is listed whole, ending at the title length', () => {
    const list = vodPlaylist(10, '?token=x');
    assert.match(list, /#EXT-X-PLAYLIST-TYPE:VOD/);
    assert.match(list, /#EXT-X-MAP:URI="init\.mp4\?token=x"/);
    assert.equal((list.match(/seg_\d{5}\.m4s/g) || []).length, 4);
    assert.match(list, /#EXTINF:1\.000000,\nseg_00003\.m4s\?token=x\n#EXT-X-ENDLIST/);
  });
});

// Real files, real ffmpeg: an MPEG-2 film no browser plays, with 5.1 AC-3 and stereo AAC
// tracks. (ffmpeg can't make picture subtitles from text, so drawing them in is covered above.)
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-seek-'));
const movies = path.join(root, 'Movies');
fs.mkdirSync(movies);
const film = path.join(movies, 'Seek Test (2021).mkv');
let made = true;
try {
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=30',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=30',
    '-f', 'lavfi', '-i', 'sine=frequency=660:duration=30',
    '-map', '0:v', '-map', '1:a', '-map', '2:a',
    '-c:v', 'mpeg2video', '-q:v', '8',
    '-c:a:0', 'ac3', '-ac:a:0', '6', '-c:a:1', 'aac', '-ac:a:1', '2', film
  ], { stdio: 'pipe' });
} catch {
  made = false;
}

describe('seeking in a conversion', { skip: made ? false : 'ffmpeg here cannot make the test film' }, () => {
  let server; let admin; let id;
  const api = (url, init = {}) => fetch(`${server.baseUrl}/api${url}`, {
    ...init,
    headers: { ...authed(admin.token), ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) }
  });
  const send = (method, url, body) => api(url, { method, body: JSON.stringify(body || {}) });

  // The first video timestamp of a segment, played after its init segment.
  const firstPts = (init, segment) => {
    const file = path.join(root, `probe-${Math.random().toString(36).slice(2)}.mp4`);
    fs.writeFileSync(file, Buffer.concat([init, segment]));
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time',
      '-read_intervals', '%+#1', '-of', 'csv=p=0', file]).toString().trim().split('\n')[0];
    return parseFloat(out);
  };
  const bytes = async (url) => {
    const res = await api(url);
    assert.equal(res.status, 200, `${url} → ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    await send('PUT', '/settings/transcoding', { preference: 'none' });
    const libraryId = (await (await send('POST', '/libraries', { name: 'Movies', path: movies, type: 'movies' })).json()).library.id;
    for (let i = 0; i < 100; i++) {
      const r = await (await send('POST', `/libraries/${libraryId}/scan`)).json();
      if (r.status !== 'busy') break;
      await new Promise((res) => setTimeout(res, 100));
    }
    const items = (await (await api('/items?limit=100')).json()).items;
    id = items.find((i) => i.media_type === 'movie')?.id;
    assert.ok(id, 'the film was scanned');
  });

  after(async () => {
    await api(`/media/video/${id}/hls/stop`, { method: 'POST' }).catch(() => {});
    await server?.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('playback info says how the film plays', async () => {
    const info = await (await api(`/media/video/${id}/playback-info`)).json();
    assert.equal(info.mode, 'transcode');
    assert.deepEqual(info.burnInSubtitles, []);
    assert.equal(info.audioTracks[0].channels, 6);
  });

  test('the playlist lists the whole film before anything is converted', async () => {
    const list = await (await api(`/media/video/${id}/hls/480p-a0/media.m3u8`)).text();
    assert.match(list, /#EXT-X-ENDLIST/);
    assert.equal((list.match(/seg_\d{5}\.m4s/g) || []).length, 10);
  });

  test('a segment far ahead plays at the right time, and earlier ones after it', async () => {
    const late = await bytes(`/media/video/${id}/hls/480p-a0/seg_00008.m4s`);
    const init = await bytes(`/media/video/${id}/hls/480p-a0/init.mp4`);
    assert.ok(Math.abs(firstPts(init, late) - 24) < 0.2, 'segment 8 starts 24 s in');
    const early = await bytes(`/media/video/${id}/hls/480p-a0/seg_00001.m4s`);
    const e = firstPts(init, early); assert.ok(Math.abs(e - 3) < 0.2, `segment 1 starts 3 s in, not ${e}`);
    // Made already: served again without converting.
    assert.deepEqual(await bytes(`/media/video/${id}/hls/480p-a0/seg_00008.m4s`), late);
    assert.equal((await api(`/media/video/${id}/hls/480p-a0/seg_00010.m4s`)).status, 404);
  });

  test('apps that play Dolby audio are sent the AC-3 as it is', async () => {
    const browser = await (await api(`/media/video/${id}/hls/master.m3u8`)).text();
    assert.match(browser, /CODECS="avc1\.[0-9a-f]+,mp4a\.40\.2"/);
    const app = await (await api(`/media/video/${id}/hls/master.m3u8?audioCodecs=aac,ac3,eac3&audioChannels=6`)).text();
    assert.match(app, /CODECS="avc1\.[0-9a-f]+,ac-3"/);
    assert.match(app, /480p-a0\/media\.m3u8\?audioCodecs=aac%2Cac3%2Ceac3&audioChannels=6/);
    const second = await (await api(`/media/video/${id}/hls/master.m3u8?audio=1&audioCodecs=aac,ac3`)).text();
    assert.match(second, /480p-a1\/media\.m3u8/);
  });

  test('a subtitle track the film does not have is refused', async () => {
    assert.equal((await api(`/media/video/${id}/hls/master.m3u8?burn=0`)).status, 404);
    assert.equal((await api(`/media/video/${id}/hls/480p-a0-s0/media.m3u8`)).status, 404);
  });
});
