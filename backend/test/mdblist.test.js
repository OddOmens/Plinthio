import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Rotten Tomatoes scores by way of MDBList, in-process against a throwaway DATA_DIR with every
// answer stood in for.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-mdblist-'));
process.env.DATA_DIR = dataDir;
process.env.JWT_SECRET = 'test-secret';
process.env.TMDB_API_KEY = '';
process.env.PLINTHIO_BUILTIN_TMDB_KEY = '';
delete process.env.MDBLIST_API_KEY;

const { getDb } = await import('../src/config/database.js');
const { setSetting } = await import('../src/services/settings.js');
const { getTomatoes, readTomatoes, verifyMdblistKey } = await import('../src/services/mdblist.js');
const { getRatingSummary } = await import('../src/services/ratings.js');
const { resetCredits } = await import('../src/services/credits.js');

const answer = (critics, audience) => ({
  ratings: [
    { source: 'imdb', value: 8.7, votes: 100 },
    { source: 'tomatoes', value: critics, votes: 200 },
    { source: 'popcorn', value: audience, votes: 5000 }
  ]
});
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

describe('Rotten Tomatoes scores', () => {
  const origFetch = globalThis.fetch;
  let db;
  let seen;
  let keys = 0;
  const item = (id) => db.get('SELECT * FROM items WHERE id = ?', [id]);
  const reply = (fn) => { globalThis.fetch = async (url) => { seen.push(new URL(url)); return fn(new URL(url)); }; };

  before(async () => {
    db = await getDb();
    await db.run(`INSERT INTO libraries (id, name, path, type, ignore_missing_metadata) VALUES
      ('mv', 'Films', '/tmp/mv', 'movies', 0), ('tv', 'Shows', '/tmp/tv', 'shows', 0), ('hv', 'Home', '/tmp/hv', 'movies', 1)`);
  });
  beforeEach(async () => {
    seen = [];
    await db.run('DELETE FROM items');
    await db.run("DELETE FROM settings WHERE key = 'metadata_providers_off'");
    // A new key each time, so one test's pause after a failure doesn't reach the next.
    await setSetting(db, 'mdblist_api_key', `key-${++keys}`);
    await db.run(`INSERT INTO items (id, library_id, title, path, media_type, format, series, tmdb_id, imdb_id) VALUES
      ('film', 'mv', 'The Matrix', '/tmp/mv/a.mkv', 'movie', 'mkv', NULL, '603', 'tt0133093'),
      ('noid', 'mv', 'Unknown', '/tmp/mv/b.mkv', 'movie', 'mkv', NULL, NULL, NULL),
      ('home', 'hv', 'Birthday', '/tmp/hv/c.mkv', 'movie', 'mkv', NULL, '1', NULL),
      ('ep1', 'tv', 'Pilot', '/tmp/tv/1.mkv', 'show', 'mkv', 'Some Show', NULL, 'tt0903747'),
      ('ep2', 'tv', 'Two', '/tmp/tv/2.mkv', 'show', 'mkv', 'Some Show', NULL, NULL)`);
  });
  after(() => {
    globalThis.fetch = origFetch;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('reads critics and audience, by the old audience name too', () => {
    assert.deepEqual(readTomatoes(answer(83, 85)), { critics: 83, audience: 85 });
    assert.deepEqual(readTomatoes({ ratings: [{ source: 'tomatoesaudience', value: 70, votes: 3 }] }), { critics: null, audience: 70 });
    assert.deepEqual(readTomatoes({ ratings: [{ source: 'tomatoes', value: 0, votes: 0 }, { source: 'popcorn', value: null }] }), { critics: null, audience: null });
    assert.equal(readTomatoes({ ratings: [{ source: 'tomatoes', value: 0, votes: 40 }] }).critics, 0, 'a real 0%');
    assert.deepEqual(readTomatoes({}), { critics: null, audience: null });
  });

  test('a film is looked up once by its TMDB id, then kept for a week', async () => {
    reply(() => json(answer(83, 85)));
    const film = await item('film');
    const both = await Promise.all([getTomatoes(db, film), getTomatoes(db, film)]);
    assert.deepEqual(both, [{ critics: 83, audience: 85 }, { critics: 83, audience: 85 }]);
    await getTomatoes(db, film);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].origin + seen[0].pathname, 'https://api.mdblist.com/tmdb/movie/603');
    assert.deepEqual([...seen[0].searchParams.keys()], ['apikey']);

    await db.run("UPDATE items SET scores_checked_at = datetime('now', '-8 days')");
    reply(() => json(answer(84, 86)));
    assert.deepEqual(await getTomatoes(db, film), { critics: 84, audience: 86 });
  });

  test('a week-old score is not shown when it cannot be refreshed', async () => {
    reply(() => json(answer(83, 85)));
    await getTomatoes(db, await item('film'));
    await db.run("UPDATE items SET scores_checked_at = datetime('now', '-8 days')");
    reply(() => json({}, 500));
    assert.equal(await getTomatoes(db, await item('film')), null);
  });

  test('matching to another title looks it up again', async () => {
    reply((u) => json(u.pathname.endsWith('/603') ? answer(83, 85) : answer(10, 20)));
    await getTomatoes(db, await item('film'));
    await resetCredits(db, await item('film'), '999');
    assert.deepEqual(await getTomatoes(db, await item('film')), { critics: 10, audience: 20 });
  });

  test("a show's episodes share one lookup, by an id any of them has", async () => {
    reply(() => json(answer(96, 97)));
    assert.deepEqual(await getTomatoes(db, await item('ep2')), { critics: 96, audience: 97 });
    assert.deepEqual(await getTomatoes(db, await item('ep1')), { critics: 96, audience: 97 });
    assert.deepEqual(seen.map((u) => u.pathname), ['/imdb/show/tt0903747']);
  });

  test('an unknown title is remembered as having no score', async () => {
    reply(() => json({ error: 'Not found' }, 404));
    assert.equal(await getTomatoes(db, await item('film')), null);
    assert.equal(await getTomatoes(db, await item('film')), null);
    assert.equal(seen.length, 1);
  });

  test('a spent allowance stops the asking, and a new key starts it again', async () => {
    reply(() => json({ error: 'Daily API limit exceeded!' }, 429, { 'retry-after': '3600' }));
    assert.equal(await getTomatoes(db, await item('film')), null);
    assert.equal(await getTomatoes(db, await item('ep1')), null);
    assert.equal(seen.length, 1);
    await setSetting(db, 'mdblist_api_key', 'another');
    reply(() => json(answer(83, 85)));
    assert.deepEqual(await getTomatoes(db, await item('film')), { critics: 83, audience: 85 });
  });

  test('nothing is asked without a key, when switched off, for home videos or without an id', async () => {
    reply(() => json(answer(83, 85)));
    assert.equal(await getTomatoes(db, await item('home')), null);
    assert.equal(await getTomatoes(db, await item('noid')), null);
    await setSetting(db, 'metadata_providers_off', '["mdblist"]');
    assert.equal(await getTomatoes(db, await item('film')), null);
    await db.run("DELETE FROM settings WHERE key IN ('metadata_providers_off', 'mdblist_api_key')");
    assert.equal(await getTomatoes(db, await item('film')), null);
    assert.equal(seen.length, 0);
  });

  test('the rating summary carries them only while world ratings are shown', async () => {
    reply(() => json(answer(83, null)));
    const shown = await getRatingSummary(db, await item('film'), 'u', { showExternal: true });
    assert.deepEqual(shown.rottenTomatoes, { critics: 83, audience: null });
    assert.equal(shown.external, null);
    assert.ok(!('rottenTomatoes' in await getRatingSummary(db, await item('film'), 'u', { showExternal: false })));
  });

  test('a key is checked before it is saved', async () => {
    reply(() => json({ username: 'x' }));
    assert.deepEqual(await verifyMdblistKey(' good '), { ok: true });
    assert.equal(seen[0].searchParams.get('apikey'), 'good');
    reply(() => json({ error: 'Invalid' }, 401));
    const bad = await verifyMdblistKey('bad');
    assert.equal(bad.ok, false);
    assert.match(bad.reason, /rejected/);
  });
});
