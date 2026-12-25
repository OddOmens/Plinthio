import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed, getJson } from './helpers/server.js';
import { seedItems } from './helpers/seed.js';

// Covers are served immutable and versioned by updated_at, so every title the stats and
// Recap payloads name for a cover must carry its updated_at, or changed art never shows.
async function sendJson(baseUrl, method, urlPath, token, body) {
  const res = await fetch(`${baseUrl}/api${urlPath}`, {
    method,
    headers: { ...authed(token), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

describe('stats cover versions', () => {
  const STAMP = '2026-05-01 10:00:00';
  let server;
  let token;

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    await seedItems(server.dataDir, 1, { mediaType: 'movie', libraryType: 'movies' });

    const save = (body) => sendJson(server.baseUrl, 'POST', '/progress/seed-00000', token, { duration: 1000, ...body });
    for (const currentTime of [10, 25, 40, 55, 70, 85]) await save({ currentTime });
    await save({ currentTime: 990 });
    await save({ currentTime: 5 });
    await save({ currentTime: 985 });

    const db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run("UPDATE items SET updated_at = ?, genres = 'Drama' WHERE id = 'seed-00000'", [STAMP]);
    await db.close();
  });

  after(async () => { await server.stop(); });

  test('Recap entries carry updatedAt next to itemId', async () => {
    const { status, body } = await getJson(server.baseUrl, '/stats/recap?period=all&tz=0', token);
    assert.equal(status, 200);
    const { top, replays, first } = body.me;
    for (const entry of [top.titles[0], top.movies[0], top.genres[0], replays[0], first]) {
      assert.equal(entry.itemId, 'seed-00000');
      assert.equal(entry.updatedAt, STAMP);
      assert.equal(entry.mediaType, 'movie', 'existing fields stay');
    }
  });

  test('the admin report carries it too', async () => {
    const { body } = await getJson(server.baseUrl, '/stats/recap/admin?period=all&tz=0', token);
    assert.equal(body.report.top.titles[0].updatedAt, STAMP);
  });

  test('breakdown rows carry their cover title\'s updated_at', async () => {
    for (const group of ['title', 'genre']) {
      const { body } = await getJson(server.baseUrl, `/stats/breakdown?period=all&group=${group}`, token);
      const row = body.rows[0];
      assert.equal(row.coverId, 'seed-00000', group);
      assert.equal(row.coverUpdatedAt, STAMP, group);
    }
  });
});
