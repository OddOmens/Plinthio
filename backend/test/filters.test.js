import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed, getJson } from './helpers/server.js';
import { seedItems } from './helpers/seed.js';

describe('shelf search and filters', () => {
  let server;
  let admin;

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    await seedItems(server.dataDir, 6);
    const db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run("UPDATE items SET genres = 'Action'");
    await db.run("UPDATE items SET genres = 'Melodrama', description = 'A tale of time travel' WHERE id = 'seed-00000'");
    await db.run("UPDATE items SET genres = 'Comedy, Drama' WHERE id = 'seed-00001'");
    await db.run("UPDATE items SET created_at = datetime('now', '-60 days') WHERE id NOT IN ('seed-00005')");
    // A lowercase title sorts among the others, not after every capital.
    await db.run("UPDATE items SET title = 'seeded title 00004b' WHERE id = 'seed-00004'");
    await db.run("UPDATE items SET release_date = '2001-01-01' WHERE id = 'seed-00001'");
    await db.run("UPDATE items SET release_date = '2010-06-01' WHERE id = 'seed-00002'");
    await db.run("UPDATE items SET artists = 'Narrated by Kate Reading', author = 'Time Lord' WHERE id = 'seed-00003'");
    await db.close();

    const post = (id, body) => fetch(`${server.baseUrl}/api/progress/${id}`, {
      method: 'POST',
      headers: { ...authed(admin.token), 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    await post('seed-00002', { currentPage: 50, totalPages: 180 });
    await post('seed-00003', { isFinished: true });
  });

  after(async () => { await server.stop(); });

  const ids = async (qs) => (await getJson(server.baseUrl, `/items?${qs}`, admin.token)).body.items.map((i) => i.id);

  test('search reaches descriptions', async () => {
    assert.deepEqual(await ids('search=time%20travel'), ['seed-00000']);
  });

  test('progress filters', async () => {
    assert.deepEqual(await ids('progress=in_progress'), ['seed-00002']);
    assert.deepEqual(await ids('progress=finished'), ['seed-00003']);
    const unread = await ids('progress=unread');
    assert.equal(unread.length, 4);
    assert.ok(!unread.includes('seed-00002') && !unread.includes('seed-00003'));
  });

  test('genre filter matches whole genres only', async () => {
    assert.deepEqual(await ids('genre=Drama'), ['seed-00001']);
    const genres = (await getJson(server.baseUrl, '/items/genres', admin.token)).body.genres.map((g) => g.name);
    assert.ok(genres.includes('Drama') && genres.includes('Melodrama') && genres.includes('Comedy'));
  });

  test('recently added and sort orders', async () => {
    assert.deepEqual(await ids('addedWithinDays=7'), ['seed-00005']);
    assert.equal((await ids('sort=added'))[0], 'seed-00005');
    // Items with progress come first (most recently touched first), then everything else.
    assert.deepEqual((await ids('sort=recent')).slice(0, 2).sort(), ['seed-00002', 'seed-00003']);
  });

  test('title sort ignores case, and order flips it', async () => {
    const asc = await ids('');
    assert.deepEqual(asc, ['seed-00000', 'seed-00001', 'seed-00002', 'seed-00003', 'seed-00004', 'seed-00005']);
    assert.deepEqual(await ids('sort=title&order=asc'), asc);
    assert.deepEqual(await ids('sort=title&order=desc'), [...asc].reverse());
    assert.deepEqual(await ids('order=sideways'), asc, 'an unknown order keeps the default');
  });

  test('order flips the other sorts, keeping undated titles last', async () => {
    assert.equal((await ids('sort=added&order=asc')).at(-1), 'seed-00005');
    assert.deepEqual((await ids('sort=release')).slice(0, 2), ['seed-00002', 'seed-00001']);
    const releaseAsc = await ids('sort=release&order=asc');
    assert.deepEqual(releaseAsc.slice(0, 2), ['seed-00001', 'seed-00002']);
    assert.equal(releaseAsc.length, 6);
    const items = (await getJson(server.baseUrl, '/items?sort=release', admin.token)).body.items;
    assert.equal(items[0].release_date, '2010-06-01', 'cards get the release date');
  });

  test('searchIn narrows which fields search looks at', async () => {
    assert.deepEqual(await ids('search=time'), ['seed-00000', 'seed-00003'], 'all fields by default');
    assert.deepEqual(await ids('search=time&searchIn=all'), ['seed-00000', 'seed-00003']);
    assert.deepEqual(await ids('search=time&searchIn=title'), []);
    assert.deepEqual(await ids('search=time&searchIn=author'), ['seed-00003']);
    assert.deepEqual(await ids('search=kate%20reading&searchIn=author'), ['seed-00003'], 'narrators and artists count as people');
    assert.deepEqual(await ids('search=00004b&searchIn=title'), ['seed-00004']);
    assert.equal((await ids('search=series%201&searchIn=series')).length, 1);
    assert.deepEqual(await ids('search=time&searchIn=bogus'), ['seed-00000', 'seed-00003'], 'an unknown scope searches everything');
  });
});
