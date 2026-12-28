import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, openDb, call } from './helpers/rows.js';
import { markersFromChapters, normalizeChapterName, cleanMarkers } from '../src/services/introMarkers.js';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
})();

const ch = (title, start, end) => ({ title, start, end });

describe('intro and credits from chapter names', () => {
  test('names fold case, accents, numbers and punctuation', () => {
    assert.equal(normalizeChapterName('OP1'), 'op');
    assert.equal(normalizeChapterName('Opening 2'), 'opening');
    assert.equal(normalizeChapterName('Générique de fin'), 'generique de fin');
    assert.equal(normalizeChapterName('  End-Credits '), 'end credits');
  });

  test('an anime episode: opening, story, ending, preview', () => {
    const markers = markersFromChapters([
      ch('Prologue', 0, 95), ch('Opening', 95, 185), ch('Part A', 185, 700),
      ch('Part B', 700, 1290), ch('Ending', 1290, 1380), ch('Preview', 1380, 1420)
    ], 1420);
    assert.deepEqual(markers, [
      { type: 'intro', startSeconds: 95, endSeconds: 185 },
      { type: 'credits', startSeconds: 1290, endSeconds: 1380 }
    ]);
  });

  test('chapters named like the story are not skipped', () => {
    assert.deepEqual(markersFromChapters([ch('Chapter 1', 0, 600), ch('Chapter 2', 600, 1200)], 1200), []);
    assert.deepEqual(markersFromChapters([ch('Opening Scene', 0, 120), ch('The Heist', 120, 2400)], 2400), []);
  });

  test('a long or late "Intro" is a story chapter with a misleading name', () => {
    assert.deepEqual(markersFromChapters([ch('Cold open', 0, 60), ch('Intro', 60, 900), ch('Rest', 900, 2400)], 2400), []);
    assert.deepEqual(markersFromChapters([ch('Story', 0, 1500), ch('Intro', 1500, 1560), ch('More', 1560, 2400)], 2400), []);
  });

  test('credits must be in the second half', () => {
    assert.deepEqual(markersFromChapters([ch('Credits', 0, 60), ch('Episode', 60, 2400)], 2400), []);
    assert.deepEqual(
      markersFromChapters([ch('Episode', 0, 2300), ch('End Credits', 2300, 2400)], 2400),
      [{ type: 'credits', startSeconds: 2300, endSeconds: 2400 }]
    );
  });

  test('one chapter, or none, gives nothing', () => {
    assert.deepEqual(markersFromChapters([ch('Intro', 0, 60)], 60), []);
    assert.deepEqual(markersFromChapters([], 100), []);
    assert.deepEqual(markersFromChapters(null, 100), []);
  });

  test('ranges a client sends are checked', () => {
    assert.ok(cleanMarkers('nope').error);
    assert.ok(cleanMarkers([{ type: 'recap', startSeconds: 0, endSeconds: 5 }]).error);
    assert.ok(cleanMarkers([{ type: 'intro', startSeconds: 10, endSeconds: 5 }]).error);
    assert.ok(cleanMarkers([{ type: 'intro', startSeconds: 1, endSeconds: 5 }, { type: 'intro', startSeconds: 6, endSeconds: 9 }]).error);
    assert.ok(cleanMarkers([{ type: 'credits', startSeconds: 3000, endSeconds: 3100 }], 2400).error);
    assert.deepEqual(
      cleanMarkers([{ type: 'credits', startSeconds: 2300, endSeconds: 9999 }], 2400).markers,
      [{ type: 'credits', startSeconds: 2300, endSeconds: 2400 }]
    );
    assert.deepEqual(cleanMarkers([]).markers, []);
  });
});

describe('markers routes', () => {
  let server; let admin; let viewer; let root;
  let ids; let libraryId;

  const chaptersCache = (chapters, fileSize = 1000) => JSON.stringify({ fileSize, chapters });
  const markersOf = async (id, token = admin.token) => call(server.baseUrl, token, 'GET', `/media/video/${id}/markers`);

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-markers-')));

    // Season 1 of a show: e1 has chapters (cached as if probed), e2–e4 don't, e4 is shorter.
    // Season 2's episode must never be touched by a season 1 copy.
    const ep = (key, volume, duration, extra = {}) => ({
      key, title: key, series: 'The Show', volume, duration, file_size: 1000,
      media_type: 'show', format: 'mkv', path: path.join(root, `${key}.mkv`), ...extra
    });
    const rows = await insertRows(server.dataDir, {
      library: { name: 'Shows', path: root, type: 'shows' },
      items: [
        ep('s1e1', 1.001, 2400, {
          chapters_json: chaptersCache([ch('Cold open', 0, 120), ch('Intro', 120, 180), ch('Episode', 180, 2310), ch('Credits', 2310, 2400)])
        }),
        ep('s1e2', 1.002, 2400, { chapters_json: chaptersCache([]) }),
        ep('s1e3', 1.003, 2400, { chapters_json: chaptersCache([]) }),
        ep('s1e4', 1.004, 2200, { chapters_json: chaptersCache([]) }),
        ep('s2e1', 2.001, 2400, { chapters_json: chaptersCache([]) }),
        { key: 'film', title: 'A Film', media_type: 'movie', format: 'mkv', duration: 6000, file_size: 5, path: path.join(root, 'film.mkv'), chapters_json: chaptersCache([], 5) }
      ]
    });
    ids = rows.ids;
    libraryId = rows.libraryId;

    await call(server.baseUrl, admin.token, 'POST', '/users', { username: 'viewer', password: 'viewer-password-1', role: 'viewer' });
    const login = await call(server.baseUrl, null, 'POST', '/auth/login', { username: 'viewer', password: 'viewer-password-1' });
    viewer = login.body.token;
  });

  after(async () => {
    await server.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('the file\'s chapters give the ranges, marked as such', async () => {
    const res = await markersOf(ids.s1e1, viewer);
    assert.equal(res.status, 200);
    assert.equal(res.body.source, 'chapters');
    assert.deepEqual(res.body.markers, [
      { type: 'intro', startSeconds: 120, endSeconds: 180 },
      { type: 'credits', startSeconds: 2310, endSeconds: 2400 }
    ]);
  });

  test('nothing found answers an empty list', async () => {
    const res = await markersOf(ids.s1e2);
    assert.deepEqual(res.body, { markers: [], source: null });
  });

  test('only editors set, copy or reset them', async () => {
    const body = { markers: [{ type: 'intro', startSeconds: 1, endSeconds: 2 }] };
    assert.equal((await call(server.baseUrl, viewer, 'PUT', `/media/video/${ids.s1e2}/markers`, body)).status, 403);
    assert.equal((await call(server.baseUrl, viewer, 'DELETE', `/media/video/${ids.s1e2}/markers`)).status, 403);
    assert.equal((await call(server.baseUrl, viewer, 'POST', `/media/video/${ids.s1e1}/markers/season`)).status, 403);
  });

  test('by hand wins over the chapters, and an empty list means neither', async () => {
    let res = await call(server.baseUrl, admin.token, 'PUT', `/media/video/${ids.s1e1}/markers`, {
      markers: [{ type: 'intro', startSeconds: 118.5, endSeconds: 181 }]
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.source, 'manual');
    assert.deepEqual(res.body.markers, [{ type: 'intro', startSeconds: 118.5, endSeconds: 181 }]);

    res = await call(server.baseUrl, admin.token, 'PUT', `/media/video/${ids.s1e1}/markers`, { markers: [] });
    assert.deepEqual((await markersOf(ids.s1e1)).body, { markers: [], source: 'manual' });

    res = await call(server.baseUrl, admin.token, 'DELETE', `/media/video/${ids.s1e1}/markers`);
    assert.equal(res.status, 200);
    assert.equal(res.body.source, 'chapters');
    assert.equal(res.body.markers.length, 2);
  });

  test('bad ranges are refused', async () => {
    const res = await call(server.baseUrl, admin.token, 'PUT', `/media/video/${ids.s1e2}/markers`, {
      markers: [{ type: 'credits', startSeconds: 5000, endSeconds: 5100 }]
    });
    assert.equal(res.status, 400);
  });

  test('copying to the season: intro as is, credits the same distance from the end', async () => {
    // e3 was set by hand and keeps its own.
    await call(server.baseUrl, admin.token, 'PUT', `/media/video/${ids.s1e3}/markers`, {
      markers: [{ type: 'intro', startSeconds: 30, endSeconds: 90 }]
    });
    const res = await call(server.baseUrl, admin.token, 'POST', `/media/video/${ids.s1e1}/markers/season`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { copied: 2, skipped: 1 });

    const e2 = (await markersOf(ids.s1e2)).body;
    assert.equal(e2.source, 'copied');
    assert.deepEqual(e2.markers, [
      { type: 'intro', startSeconds: 120, endSeconds: 180 },
      { type: 'credits', startSeconds: 2310, endSeconds: 2400 }
    ]);
    const e4 = (await markersOf(ids.s1e4)).body;
    assert.deepEqual(e4.markers.find((m) => m.type === 'credits'), { type: 'credits', startSeconds: 2110, endSeconds: 2200 });
    assert.deepEqual((await markersOf(ids.s1e3)).body.markers, [{ type: 'intro', startSeconds: 30, endSeconds: 90 }]);
    assert.deepEqual((await markersOf(ids.s2e1)).body, { markers: [], source: null });
  });

  test('copying again replaces earlier copies', async () => {
    await call(server.baseUrl, admin.token, 'PUT', `/media/video/${ids.s1e1}/markers`, {
      markers: [{ type: 'intro', startSeconds: 125, endSeconds: 185 }]
    });
    const res = await call(server.baseUrl, admin.token, 'POST', `/media/video/${ids.s1e1}/markers/season`);
    assert.deepEqual(res.body, { copied: 2, skipped: 1 });
    assert.deepEqual((await markersOf(ids.s1e2)).body.markers, [{ type: 'intro', startSeconds: 125, endSeconds: 185 }]);
  });

  test('a film has no season to copy to, and nothing to copy is refused', async () => {
    let res = await call(server.baseUrl, admin.token, 'PUT', `/media/video/${ids.film}/markers`, {
      markers: [{ type: 'credits', startSeconds: 5800, endSeconds: 6000 }]
    });
    assert.equal(res.status, 200);
    res = await call(server.baseUrl, admin.token, 'POST', `/media/video/${ids.film}/markers/season`);
    assert.equal(res.status, 400);
    res = await call(server.baseUrl, admin.token, 'POST', `/media/video/${ids.s2e1}/markers/season`);
    assert.equal(res.status, 400);
  });

  test('a replaced file is probed again (the cache keys on its size)', async () => {
    const db = await openDb(server.dataDir);
    try {
      await db.run('UPDATE items SET file_size = 2000 WHERE id = ?', [ids.s2e1]);
    } finally {
      await db.close();
    }
    // The path doesn't exist, so the probe finds no chapters and caches that for the new size.
    assert.deepEqual((await markersOf(ids.s2e1)).body, { markers: [], source: null });
    const db2 = await openDb(server.dataDir);
    try {
      const row = await db2.get('SELECT chapters_json FROM items WHERE id = ?', [ids.s2e1]);
      assert.equal(JSON.parse(row.chapters_json).fileSize, 2000);
    } finally {
      await db2.close();
    }
  });

  test('a hidden or unknown title answers not found', async () => {
    assert.equal((await markersOf('0'.repeat(32))).status, 404);
    assert.equal((await markersOf('not-an-id')).status, 400);
  });

  test('a real file\'s chapters are read with ffprobe', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
    const meta = path.join(root, 'chapters.txt');
    fs.writeFileSync(meta, [
      ';FFMETADATA1',
      '[CHAPTER]', 'TIMEBASE=1/1000', 'START=0', 'END=10000', 'title=Cold open',
      '[CHAPTER]', 'TIMEBASE=1/1000', 'START=10000', 'END=20000', 'title=Opening',
      '[CHAPTER]', 'TIMEBASE=1/1000', 'START=20000', 'END=50000', 'title=Part A',
      '[CHAPTER]', 'TIMEBASE=1/1000', 'START=50000', 'END=60000', 'title=Ending', ''
    ].join('\n'));
    const file = path.join(root, 's3e1.mkv');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=32x32:r=1:d=60', '-i', meta,
      '-map_metadata', '1', '-map_chapters', '1', '-c:v', 'mpeg4', '-y', file]);
    const { ids: real } = await insertRows(server.dataDir, {
      library: { id: libraryId },
      items: [{ key: 's3e1', title: 's3e1', series: 'The Show', volume: 3.001, duration: 60, file_size: fs.statSync(file).size, media_type: 'show', format: 'mkv', path: file }]
    });
    const res = await markersOf(real.s3e1);
    assert.equal(res.body.source, 'chapters');
    assert.deepEqual(res.body.markers.map((m) => [m.type, Math.round(m.startSeconds), Math.round(m.endSeconds)]), [
      ['intro', 10, 20],
      ['credits', 50, 60]
    ]);
  });
});
