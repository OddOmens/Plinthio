import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { call, openDb } from './helpers/rows.js';
import { splitArtistString, albumIdFor, artistIdFor, sortName } from '../src/services/music.js';
import { playThreshold, listenedStep } from '../src/routes/music.js';
import { streamPlan, parseCodecs, parseBitrate, codecFamily } from '../src/routes/musicMedia.js';

let hasFfmpeg = false;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  hasFfmpeg = true;
} catch (e) { /* skipped below */ }

describe('music rules', () => {
  test('artist strings split on clear separators only', () => {
    assert.deepEqual(splitArtistString('Daft Punk feat. Pharrell Williams'), ['Daft Punk', 'Pharrell Williams']);
    assert.deepEqual(splitArtistString('A; B'), ['A', 'B']);
    assert.deepEqual(splitArtistString('Simon & Garfunkel'), ['Simon & Garfunkel']);
    assert.deepEqual(splitArtistString('AC/DC'), ['AC/DC']);
    assert.deepEqual(splitArtistString(''), []);
  });

  test('ids are stable and case-insensitive; sort names skip articles', () => {
    assert.equal(artistIdFor('The Beatles'), artistIdFor('the beatles'));
    assert.match(artistIdFor('x'), /^ar[a-f0-9]{22}$/);
    assert.equal(albumIdFor('lib', 'Artist', 'Album'), albumIdFor('lib', 'ARTIST', 'album'));
    assert.notEqual(albumIdFor('lib', 'A', 'Greatest Hits'), albumIdFor('lib', 'B', 'Greatest Hits'));
    assert.equal(sortName('The Beatles'), 'beatles');
  });

  test('a play counts at half the song or four minutes', () => {
    assert.equal(playThreshold(10), 5);
    assert.equal(playThreshold(600), 240);
    assert.equal(playThreshold(0), 30);
  });

  test('only forward steps no faster than the clock are listening', () => {
    assert.equal(listenedStep(0, 10, 10), 10);
    assert.equal(listenedStep(10, 5, 10), 0, 'seeking back');
    assert.equal(listenedStep(0, 120, 10), 0, 'seeking ahead');
    assert.equal(listenedStep(0, 8, 2), 0);
    assert.equal(listenedStep(0, 2.5, 0.5), 2.5, 'small slack for timers');
    assert.equal(listenedStep(3, 7.9, 0.5), 0);
  });

  test('a song goes out as it is unless the client can\'t play it or asked for less', () => {
    const browser = parseCodecs('');
    assert.equal(streamPlan({ codec: 'MPEG 1 Layer 3', bitrate: 320000 }, 'mp3', { codecs: browser, bitrate: null }).mode, 'direct');
    assert.equal(streamPlan({ codec: 'ALAC', lossless: true }, 'm4a', { codecs: browser, bitrate: null }).mode, 'convert', 'Chrome has no ALAC');
    assert.equal(streamPlan({ codec: 'ALAC', lossless: true }, 'm4a', { codecs: parseCodecs('aac,alac,mp3'), bitrate: null }).mode, 'direct');
    const capped = streamPlan({ codec: 'FLAC', lossless: true }, 'flac', { codecs: browser, bitrate: parseBitrate('128') });
    assert.deepEqual([capped.mode, capped.kbps], ['convert', 128]);
    assert.equal(streamPlan({ codec: 'MPEG 1 Layer 3', bitrate: 128000 }, 'mp3', { codecs: browser, bitrate: 192 }).mode, 'direct');
    assert.equal(streamPlan({ codec: 'WMA' }, 'wma', { codecs: browser, bitrate: null }).mode, 'convert');
    assert.equal(codecFamily(null, null, 'ogg'), 'vorbis');
    assert.equal(parseBitrate('200'), 256);
    assert.equal(parseBitrate('9999'), 320);
  });
});

describe('music libraries', { skip: !hasFfmpeg && 'ffmpeg not installed' }, () => {
  let server;
  let token;
  let dir;
  let libraryId;

  const tone = (file, seconds, tags, freq = 440) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const meta = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
    const codec = file.endsWith('.flac') ? ['-c:a', 'flac'] : ['-c:a', 'libmp3lame', '-b:a', '128k'];
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, ...codec, ...meta, file]);
  };

  const scan = async () => {
    for (let i = 0; i < 50; i++) {
      const res = await call(server.baseUrl, token, 'POST', `/libraries/${libraryId}/scan`);
      if (res.body?.status !== 'busy' && res.status < 400) return res;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('scan never ran');
  };

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-music-'));
    // An album across two disc folders.
    tone(path.join(dir, 'Nova', 'Skyline', 'CD1', '01 Dawn.mp3'), 8, { title: 'Dawn', artist: 'Nova', album_artist: 'Nova', album: 'Skyline', track: '1', disc: '1', genre: 'Electronic', date: '2021' });
    tone(path.join(dir, 'Nova', 'Skyline', 'CD1', '02 Noon.mp3'), 8, { title: 'Noon', artist: 'Nova feat. Ray', album_artist: 'Nova', album: 'Skyline', track: '2', disc: '1', genre: 'Electronic', date: '2021' }, 550);
    tone(path.join(dir, 'Nova', 'Skyline', 'CD2', '01 Dusk.flac'), 8, { title: 'Dusk', artist: 'Nova', album_artist: 'Nova', album: 'Skyline', track: '1', disc: '2', genre: 'Electronic', date: '2021' }, 660);
    // A compilation with no album artist tag: Various Artists.
    tone(path.join(dir, 'Mixes', 'Summer', '01.mp3'), 6, { title: 'Wave', artist: 'Ray', album: 'Summer Mix', track: '1', genre: 'Pop' });
    tone(path.join(dir, 'Mixes', 'Summer', '02.mp3'), 6, { title: 'Sand', artist: 'Lux', album: 'Summer Mix', track: '2', genre: 'Pop' });
    // Another artist's album of the same name stays apart.
    tone(path.join(dir, 'Lux', 'Skyline', '01.mp3'), 6, { title: 'Other Skyline', artist: 'Lux', album_artist: 'Lux', album: 'Skyline', track: '1', genre: 'Pop' });

    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    const lib = await call(server.baseUrl, token, 'POST', '/libraries', { name: 'Music', path: dir, type: 'music' });
    assert.ok(lib.status < 300, JSON.stringify(lib.body));
    libraryId = lib.body.library.id;
    await scan();
  });

  after(async () => {
    await server?.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  test('tracks group into albums by album artist, across disc folders', async () => {
    const res = await call(server.baseUrl, token, 'GET', `/music/albums?libraryId=${libraryId}`);
    assert.equal(res.status, 200);
    const names = res.body.items.map((a) => `${a.name} — ${a.artist} (${a.trackCount})`).sort();
    assert.deepEqual(names, ['Skyline — Lux (1)', 'Skyline — Nova (3)', 'Summer Mix — Various Artists (2)']);
    const sky = res.body.items.find((a) => a.artist === 'Nova');
    assert.equal(sky.year, 2021);
    assert.deepEqual(sky.genres, ['Electronic']);
    assert.ok(sky.duration > 20);

    const page = await call(server.baseUrl, token, 'GET', `/music/albums/${sky.id}`);
    assert.deepEqual(page.body.tracks.map((t) => `${t.disc}.${t.track} ${t.title}`), ['1.1 Dawn', '1.2 Noon', '2.1 Dusk']);
    assert.deepEqual(page.body.tracks[1].artists, ['Nova', 'Ray']);
    assert.equal(page.body.tracks[2].lossless, true);

    // A track id opens its album.
    const byTrack = await call(server.baseUrl, token, 'GET', `/music/albums/${page.body.tracks[0].id}`);
    assert.equal(byTrack.body.album.id, sky.id);
  });

  test('artists: album artists, appearances and search', async () => {
    const artists = await call(server.baseUrl, token, 'GET', `/music/artists?libraryId=${libraryId}`);
    assert.deepEqual(artists.body.items.map((a) => a.name), ['Lux', 'Nova', 'Various Artists']);
    const all = await call(server.baseUrl, token, 'GET', '/music/artists?all=1');
    assert.ok(all.body.items.some((a) => a.name === 'Ray'), 'a featured artist is listed with all=1');

    const ray = all.body.items.find((a) => a.name === 'Ray');
    const page = await call(server.baseUrl, token, 'GET', `/music/artists/${ray.id}`);
    assert.equal(page.body.albums.length, 0);
    assert.deepEqual(page.body.appearsOn.map((a) => a.name).sort(), ['Skyline', 'Summer Mix']);
    const byName = await call(server.baseUrl, token, 'GET', '/music/artists/by-name?name=ray');
    assert.equal(byName.body.artist.id, ray.id);

    const found = await call(server.baseUrl, token, 'GET', '/music/search?q=sky');
    assert.equal(found.body.albums.length, 2);
    assert.ok(found.body.tracks.some((t) => t.title === 'Other Skyline'));
  });

  test('songs, genres and Instant Mix', async () => {
    const songs = await call(server.baseUrl, token, 'GET', '/music/tracks?sort=album');
    assert.equal(songs.body.items.length, 6);
    const genres = await call(server.baseUrl, token, 'GET', '/music/genres');
    assert.deepEqual(genres.body.genres.map((g) => [g.name, g.count]), [['Electronic', 3], ['Pop', 3]]);
    const mix = await call(server.baseUrl, token, 'GET', `/music/mix?seed=${songs.body.items[0].id}`);
    assert.equal(mix.body.tracks[0].id, songs.body.items[0].id, 'the seed leads its mix');
    assert.ok(mix.body.tracks.length >= 2);
    const genreMix = await call(server.baseUrl, token, 'GET', '/music/mix?seed=genre:pop');
    assert.ok(genreMix.body.tracks.every((t) => t.genres.includes('Pop')));
  });

  test('streams play as they are, or converted to AAC on request', async () => {
    const tracks = (await call(server.baseUrl, token, 'GET', '/music/tracks')).body.items;
    const flac = tracks.find((t) => t.title === 'Dusk');
    const direct = await fetch(`${server.baseUrl}/api/media/music/${flac.id}/stream`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(direct.headers.get('x-plinthio-play-method'), 'direct');
    await direct.arrayBuffer();
    const small = await fetch(`${server.baseUrl}/api/media/music/${flac.id}/stream?bitrate=128`, { headers: { authorization: `Bearer ${token}`, range: 'bytes=0-99' } });
    assert.equal(small.status, 206);
    assert.equal(small.headers.get('x-plinthio-play-method'), 'transcode');
    assert.equal(small.headers.get('content-type'), 'audio/mp4');
    assert.equal((await small.arrayBuffer()).byteLength, 100);
    const info = await call(server.baseUrl, token, 'GET', `/media/music/${flac.id}/info?bitrate=128`);
    assert.equal(info.body.method, 'transcode');
  });

  test('plays count at the scrobble rule and show in Recap, stats and Home', async () => {
    const tracks = (await call(server.baseUrl, token, 'GET', '/music/tracks')).body.items;
    const dawn = tracks.find((t) => t.title === 'Dawn');
    const t0 = Date.now() - 60000;
    let r = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'play-one-1', event: 'start', position: 0, at: t0 });
    assert.equal(r.body.counted, false);
    r = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'play-one-1', event: 'progress', position: 3, at: t0 + 3000 });
    assert.equal(r.body.counted, false);
    // A jump ahead isn't listening.
    r = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'play-one-1', event: 'progress', position: 7.9, at: t0 + 3500 });
    assert.equal(r.body.counted, false);
    r = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'play-one-1', event: 'stop', position: 7.9, at: t0 + 6000 });
    assert.equal(r.body.counted, false);
    // A second play, listened through.
    await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'play-two-22', event: 'start', position: 0, at: t0 + 10000 });
    r = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'play-two-22', event: 'stop', position: 8, at: t0 + 18000 });
    assert.equal(r.body.counted, true);
    assert.equal(r.body.playCount, 1);
    // Reports after it's counted don't count it again.
    r = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'play-two-22', event: 'stop', position: 8, at: t0 + 19000 });
    assert.equal(r.body.playCount, 1);

    const db = await openDb(server.dataDir);
    const finishes = await db.get("SELECT COUNT(*) AS n FROM play_finishes WHERE media_type = 'music'");
    const hours = await db.get("SELECT SUM(seconds) AS s FROM play_hours WHERE media_type = 'music'");
    await db.close();
    assert.equal(finishes.n, 1);
    assert.ok(hours.s >= 10 && hours.s <= 12, `listened ${hours.s}s`);

    const recap = await call(server.baseUrl, token, 'GET', '/stats/recap?period=all');
    const me = recap.body.me;
    assert.equal(me.byType.music.finishes, 1);
    assert.equal(me.music.plays, 1);
    assert.equal(me.music.top.songs[0].title, 'Dawn');
    assert.equal(me.music.top.artists[0].title, 'Nova');
    assert.equal(me.music.top.albums[0].title, 'Skyline');
    assert.equal(me.totals.finishes, 0, 'song plays aren\'t titles finished');
    assert.ok(me.totals.listenSeconds >= 10);

    const home = await call(server.baseUrl, token, 'GET', '/music/home');
    assert.equal(home.body.mostPlayed[0].id, dawn.id);
    assert.equal(home.body.recentlyPlayed[0].name, 'Skyline');
    const sorted = await call(server.baseUrl, token, 'GET', '/music/tracks?sort=plays');
    assert.equal(sorted.body.items[0].playCount, 1);

    const breakdown = await call(server.baseUrl, token, 'GET', '/stats/breakdown?period=all&group=artist&type=music');
    assert.equal(breakdown.body.rows[0].name, 'Nova');
    const mine = await call(server.baseUrl, token, 'GET', '/stats/me');
    assert.equal(mine.body.stats.mediaBreakdown.find((b) => b.media_type === 'music').count, 1);
  });

  test('a play queued offline counts when it arrives, with the time it was heard', async () => {
    const tracks = (await call(server.baseUrl, token, 'GET', '/music/tracks')).body.items;
    const dawn = tracks.find((t) => t.title === 'Dawn');
    const at = Date.now() - 2 * 3600 * 1000;
    // One report, no start: the client says how much it heard (never more than the song).
    const r = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: dawn.id, playId: 'offline-play-3', event: 'stop', position: 8, listened: 500, at });
    assert.equal(r.body.counted, true);
    assert.equal(r.body.playCount, 2);
    assert.ok(r.body.listened <= Math.ceil(dawn.duration));
  });

  test('a hidden song is gone from every music listing', async () => {
    const tracks = (await call(server.baseUrl, token, 'GET', '/music/tracks')).body.items;
    const sand = tracks.find((t) => t.title === 'Sand');
    await call(server.baseUrl, token, 'POST', `/items/${sand.id}/hide`);
    const after = (await call(server.baseUrl, token, 'GET', '/music/tracks')).body.items;
    assert.ok(!after.some((t) => t.id === sand.id));
    const album = await call(server.baseUrl, token, 'GET', `/music/albums/${sand.albumId}`);
    assert.equal(album.body.tracks.length, 1);
    const play = await call(server.baseUrl, token, 'POST', '/music/plays', { itemId: sand.id, event: 'start', position: 0 });
    assert.equal(play.status, 404);
    await call(server.baseUrl, token, 'POST', `/items/${sand.id}/unhide`);
  });
});
