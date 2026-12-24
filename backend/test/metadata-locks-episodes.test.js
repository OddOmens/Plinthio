import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { pathToFileURL, fileURLToPath } from 'url';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed } from './helpers/server.js';

// Picking a TMDB result in a show's series editor fills each episode from TMDB, except the
// fields someone locked on that episode.
const fakeTmdb = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'support/fakeTmdb.js')).href;
const season = {
  episodes: [
    { episode_number: 1, season_number: 1, name: 'TMDB Pilot', overview: 'TMDB first.', air_date: '2021-02-01', crew: [{ job: 'Director', name: 'Dee' }], guest_stars: [] },
    { episode_number: 2, season_number: 1, name: 'TMDB Second', overview: 'TMDB second.', air_date: '2021-02-08', crew: [], guest_stars: [] }
  ]
};
const EP1 = '1'.repeat(32);
const EP2 = '2'.repeat(32);

describe('series identify and episode locks', () => {
  let server;
  let admin;
  let db;
  const row = (itemId) => db.get('SELECT * FROM items WHERE id = ?', [itemId]);
  const post = (url, body) => fetch(`${server.baseUrl}/api${url}`, {
    method: 'POST', headers: { ...authed(admin.token), 'content-type': 'application/json' }, body: JSON.stringify(body)
  });

  before(async () => {
    server = await startTestServer({
      env: { TMDB_API_KEY: 'test-key', NODE_OPTIONS: `--import ${fakeTmdb}`, FAKE_TMDB: JSON.stringify({ '/3/tv/42/season/1': season }) }
    });
    admin = await setupAdmin(server.baseUrl);
    db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run("INSERT INTO libraries (id, name, path, type) VALUES ('tv', 'TV', '/tmp/episode-locks-tv', 'shows')");
    for (const [itemId, file, title, volume] of [[EP1, 'Show.S01E01.mkv', 'Pilot', 1.001], [EP2, 'Show.S01E02.mkv', 'Second', 1.002]]) {
      await db.run(
        `INSERT INTO items (id, library_id, title, path, media_type, format, series, volume, description, release_date)
         VALUES (?, 'tv', ?, ?, 'show', 'mkv', 'Show', ?, 'Old.', '2020-01-01')`,
        [itemId, title, `/tmp/episode-locks-tv/${file}`, volume]
      );
    }
  });

  after(async () => {
    await db.close();
    await server.stop();
  });

  test('a locked episode title and synopsis are kept; the rest follow TMDB', async () => {
    let res = await post(`/metadata/apply/${EP1}`, { title: 'Hand Pilot', description: 'Typed by hand.' });
    assert.equal(res.status, 200);

    res = await post('/metadata/apply-series', {
      applyToIds: [EP1, EP2], source: 'tmdb', externalId: '42', syncEpisodes: true, description: 'The show.'
    });
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal((await res.json()).updatedCount, 2);

    const [one, two] = [await row(EP1), await row(EP2)];
    assert.deepEqual([one.title, one.description], ['Hand Pilot', 'Typed by hand.']);
    assert.deepEqual([one.release_date, one.author], ['2021-02-01', 'Dee']);
    assert.ok(['title', 'description'].every((field) => JSON.parse(one.locked_fields).includes(field)));
    assert.deepEqual([two.title, two.description, two.release_date], ['TMDB Second', 'TMDB second.', '2021-02-08']);
  });

  test('a TMDB pick saved with a new series name reaches every episode, the first one too', async () => {
    await db.run("UPDATE items SET tmdb_id = NULL, credits_checked_at = CURRENT_TIMESTAMP WHERE library_id = 'tv'");
    const res = await post('/metadata/apply-series', { applyToIds: [EP1, EP2], source: 'tmdb', externalId: '77', series: 'Renamed Show' });
    assert.equal(res.status, 200, await res.clone().text());
    for (const itemId of [EP1, EP2]) {
      const stored = await row(itemId);
      assert.deepEqual([stored.series, stored.tmdb_id, stored.credits_checked_at], ['Renamed Show', '77', null], itemId);
    }
  });
});
