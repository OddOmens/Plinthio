import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed, getJson } from './helpers/server.js';

const id = (n) => String(n).padStart(32, '0');

async function send(baseUrl, method, url, token, body) {
  const res = await fetch(`${baseUrl}/api${url}`, {
    method, headers: { ...authed(token), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function login(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
  return res.json();
}

// 100 films numbered 1–100, a show with two episodes, a book series, and an empty folder.
describe('What an admin lets an account see', () => {
  let server; let admin; let db;
  const users = {};
  const titles = async (token) => (await getJson(server.baseUrl, '/items?limit=500', token)).body.items.map((i) => i.title);
  const films = async (token) => (await titles(token)).filter((t) => t.startsWith('Film ')).map((t) => Number(t.slice(5))).sort((a, b) => a - b);
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const setAccess = (who, access, token = admin.token) => send(server.baseUrl, 'PUT', `/users/${users[who].id}/access`, token, { access });

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run(`INSERT INTO libraries (id, name, path, type) VALUES
      ('movies', 'Movies', '/tmp/m', 'movies'), ('shows', 'Shows', '/tmp/s', 'shows'), ('books', 'Books', '/tmp/b', 'books')`);
    const add = (n, lib, title, type, series = null, extraOf = null) => db.run(
      `INSERT INTO items (id, library_id, title, series, path, media_type, format, extra_of, extra_type) VALUES (?, ?, ?, ?, ?, ?, 'mkv', ?, ?)`,
      [id(n), lib, title, series, `/tmp/${n}.mkv`, type, extraOf, extraOf ? 'trailer' : null]
    );
    for (const n of range(1, 100)) await add(n, 'movies', `Film ${n}`, 'movie');
    await add(201, 'shows', 'Harbour S01E01', 'show', 'Harbour');
    await add(202, 'shows', 'Harbour S01E02', 'show', 'Harbour');
    await add(203, 'shows', 'Static S01E01', 'show', 'Static');
    await add(301, 'books', 'Tides 1', 'book', 'Tides');
    await add(302, 'books', 'Loose Book', 'book');

    for (const name of ['usera', 'userb', 'editor']) {
      const made = await send(server.baseUrl, 'POST', '/users', admin.token, { username: name, password: `${name}-password-1`, role: name === 'editor' ? 'editor' : 'viewer' });
      users[name] = { id: made.body.user.id, token: (await login(server.baseUrl, name, `${name}-password-1`)).token };
    }
  });
  after(async () => { await db.close(); await server.stop(); });

  test('the example: A gets 1–25, B gets 26–100 and hides 80–100 itself', async () => {
    const chosen = (nums) => nums.map((n) => ({ kind: 'item', value: id(n) }));
    const a = await setAccess('usera', { newFolders: 'none', folders: [{ libraryId: 'movies', mode: 'only', titles: chosen(range(1, 25)) }] });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const b = await setAccess('userb', { newFolders: 'none', folders: [{ libraryId: 'movies', mode: 'except', titles: chosen(range(1, 25)) }] });
    assert.equal(b.status, 200);

    assert.deepEqual(await films(users.usera.token), range(1, 25));
    assert.deepEqual(await films(users.userb.token), range(26, 100));
    for (const n of range(80, 100)) {
      assert.equal((await send(server.baseUrl, 'POST', `/items/${id(n)}/hide`, users.userb.token, {})).status, 200);
    }
    assert.deepEqual(await films(users.userb.token), range(26, 79));
    assert.equal((await films(admin.token)).length, 100, 'the admin still sees everything');

    // B can bring its own hides back, never what the admin kept from it.
    assert.equal((await send(server.baseUrl, 'POST', `/items/${id(80)}/unhide`, users.userb.token, {})).status, 200);
    assert.ok((await films(users.userb.token)).includes(80));
    await send(server.baseUrl, 'POST', `/items/${id(1)}/unhide`, users.userb.token, {});
    assert.ok(!(await films(users.userb.token)).includes(1));
  });

  test('titles kept from an account are gone everywhere, not just from lists', async () => {
    const token = users.usera.token;
    assert.equal((await getJson(server.baseUrl, `/items/${id(50)}`, token)).status, 404, 'direct link');
    assert.equal((await getJson(server.baseUrl, `/items/${id(5)}`, token)).status, 200);
    const search = await getJson(server.baseUrl, '/items?search=Film%205', token);
    assert.deepEqual(search.body.items.map((i) => i.title), ['Film 5']);
    // Folders with nothing it can see aren't named at all.
    const libraries = (await getJson(server.baseUrl, '/libraries', token)).body.libraries.map((l) => l.id);
    assert.deepEqual(libraries, ['movies']);
    const libB = (await getJson(server.baseUrl, '/libraries', users.userb.token)).body.libraries;
    assert.deepEqual(libB.map((l) => [l.id, l.item_count]), [['movies', 75]]);
  });

  test('a series counts whole, later episodes included, and extras follow their film', async () => {
    const r = await setAccess('usera', {
      newFolders: 'none',
      folders: [
        { libraryId: 'movies', mode: 'only', titles: [{ kind: 'item', value: id(1) }] },
        { libraryId: 'shows', mode: 'only', titles: [{ kind: 'series', value: 'Harbour' }] },
        { libraryId: 'books', mode: 'all' }
      ]
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await db.run(`INSERT INTO items (id, library_id, title, series, path, media_type, format) VALUES (?, 'shows', 'Harbour S01E03', 'Harbour', '/tmp/204.mkv', 'show', 'mkv')`, [id(204)]);
    await db.run(`INSERT INTO items (id, library_id, title, path, media_type, format, extra_of, extra_type) VALUES (?, 'movies', 'Film 1 trailer', '/tmp/t1.mkv', 'movie', 'mkv', ?, 'trailer'), (?, 'movies', 'Film 2 trailer', '/tmp/t2.mkv', 'movie', 'mkv', ?, 'trailer')`, [id(901), id(1), id(902), id(2)]);

    const seen = (await titles(users.usera.token)).sort();
    assert.deepEqual(seen, ['Film 1', 'Harbour S01E01', 'Harbour S01E02', 'Harbour S01E03', 'Loose Book', 'Tides 1']);
    assert.equal((await getJson(server.baseUrl, `/items/${id(901)}`, users.usera.token)).status, 200, 'its film\'s trailer');
    assert.equal((await getJson(server.baseUrl, `/items/${id(902)}`, users.usera.token)).status, 404, 'another film\'s trailer');
  });

  test('folders added later follow "new folders"', async () => {
    await db.run("INSERT INTO libraries (id, name, path, type) VALUES ('anime', 'Anime', '/tmp/a', 'anime')");
    await db.run(`INSERT INTO items (id, library_id, title, path, media_type, format) VALUES (?, 'anime', 'Comet', '/tmp/c.mkv', 'anime', 'mkv')`, [id(401)]);
    assert.ok(!(await titles(users.usera.token)).includes('Comet'), 'A: new folders hidden');
    const current = (await getJson(server.baseUrl, `/users/${users.userb.id}/access`, admin.token)).body.access;
    assert.equal((await setAccess('userb', { ...current, newFolders: 'all' })).status, 200);
    assert.ok((await titles(users.userb.token)).includes('Comet'), 'B: new folders shown');
  });

  test('a renamed series stays chosen', async () => {
    await db.run("UPDATE items SET series = 'Harbour Lights' WHERE series = 'Harbour'");
    const { renameAccessSeries } = await import('../src/services/folderAccess.js');
    await renameAccessSeries(db, 'shows', 'Harbour', 'Harbour Lights');
    assert.ok((await titles(users.usera.token)).includes('Harbour S01E01'));
    const access = (await getJson(server.baseUrl, `/users/${users.usera.id}/access`, admin.token)).body.access;
    const shows = access.folders.find((f) => f.libraryId === 'shows');
    assert.deepEqual(shows.titles.map((t) => [t.kind, t.value, t.count]), [['series', 'Harbour Lights', 3]]);
  });

  test('side routes answer like the title does not exist', async () => {
    // A is limited to Film 1, the Harbour Lights series and all of Books here; Anime is hidden.
    const token = users.usera.token;
    const missing = await getJson(server.baseUrl, `/collections/for-item/${id(999)}`, token);
    const kept = await getJson(server.baseUrl, `/collections/for-item/${id(50)}`, token);
    assert.equal(kept.status, 404);
    assert.deepEqual(kept.body, missing.body, 'same answer as a missing id');
    assert.equal((await getJson(server.baseUrl, `/ratings/${id(50)}`, token)).status, 404);
    assert.equal((await getJson(server.baseUrl, `/media/video/${id(50)}/playback-info`, token)).body.code, 'P300');
    assert.equal((await getJson(server.baseUrl, `/items/${id(2)}/extras`, token)).status, 404);
    assert.equal((await getJson(server.baseUrl, '/items/series/Static', token)).status, 404);
    assert.equal((await getJson(server.baseUrl, `/items/${id(1)}/extras`, token)).status, 200);

    const opds = await (await fetch(`${server.baseUrl}/api/opds`, { headers: authed(token) })).text();
    assert.match(opds, /Books/);
    const nav = (await getJson(server.baseUrl, '/nav', token)).body;
    assert.deepEqual(nav.libraries.map((l) => [l.id, l.count]).sort(), [['books', 2], ['movies', 1], ['shows', 1]]);

    await send(server.baseUrl, 'PATCH', '/customization', admin.token, { partyModeEnabled: true });
    const party = await send(server.baseUrl, 'POST', '/party', admin.token, { itemId: id(50) });
    assert.ok(party.body.party?.code, `party created (status ${party.status})`);
    assert.equal((await getJson(server.baseUrl, `/party/${party.body.party.code}`, token)).body.code, 'P603');
  });

  test('an editor limited straight in the database is not an editor', async () => {
    await db.run("UPDATE users SET folder_access = 'none' WHERE id = ?", [users.editor.id]);
    await db.run("INSERT INTO user_library_access (user_id, library_id, mode) VALUES (?, 'books', 'all')", [users.editor.id]);
    const fresh = (await login(server.baseUrl, 'editor', 'editor-password-1')).token;
    assert.equal((await getJson(server.baseUrl, '/metadata/admin/items', fresh)).status, 403);
    assert.deepEqual((await titles(fresh)).sort(), ['Loose Book', 'Tides 1']);
    await db.run('UPDATE users SET folder_access = NULL WHERE id = ?', [users.editor.id]);
    await db.run('DELETE FROM user_library_access WHERE user_id = ?', [users.editor.id]);
  });

  test('the picker lists series and loose titles, and searches', async () => {
    const shows = (await getJson(server.baseUrl, '/users/access/titles/shows', admin.token)).body;
    assert.deepEqual(shows.series.map((s) => [s.name, s.count]), [['Harbour Lights', 3], ['Static', 1]]);
    const found = (await getJson(server.baseUrl, '/users/access/titles/movies?q=Film%209', admin.token)).body;
    assert.deepEqual(found.titles.map((t) => t.title).sort(), ['Film 9', 'Film 90', 'Film 91', 'Film 92', 'Film 93', 'Film 94', 'Film 95', 'Film 96', 'Film 97', 'Film 98', 'Film 99']);
    assert.equal((await getJson(server.baseUrl, '/users/access/titles/shows', users.usera.token)).status, 403);
  });

  test('rules: admins only, never yourself, admins or editors; bad input refused', async () => {
    assert.equal((await setAccess('userb', null, users.usera.token)).status, 403, 'only admins set it');
    assert.equal((await send(server.baseUrl, 'PUT', `/users/${admin.user.id}/access`, admin.token, { access: { newFolders: 'none', folders: [] } })).status, 400, 'not yourself');
    assert.equal((await setAccess('editor', { newFolders: 'none', folders: [] })).status, 400, 'not an editor');
    assert.equal((await send(server.baseUrl, 'PATCH', `/users/${users.usera.id}/role`, admin.token, { role: 'editor' })).status, 400, 'a limited account can\'t become an editor');
    assert.equal((await setAccess('usera', { newFolders: 'none', folders: [{ libraryId: 'nope', mode: 'all' }] })).status, 400);
    assert.equal((await setAccess('usera', { newFolders: 'none', folders: [{ libraryId: 'shows', mode: 'only', titles: [{ kind: 'series', value: 'Not A Show' }] }] })).status, 400);
    assert.equal((await setAccess('usera', { newFolders: 'none', folders: [{ libraryId: 'shows', mode: 'some' }] })).status, 400);
    assert.equal((await setAccess('usera', { newFolders: 'maybe', folders: [] })).status, 400);
  });

  test('everything everywhere is no limit, and clearing gives it all back', async () => {
    const all = await setAccess('usera', { newFolders: 'all', folders: [{ libraryId: 'movies', mode: 'all' }] });
    assert.equal(all.body.access, null);
    assert.equal((await films(users.usera.token)).length, 100);
    await setAccess('usera', { newFolders: 'none', folders: [] });
    assert.deepEqual(await titles(users.usera.token), [], 'nothing at all');
    assert.equal((await setAccess('usera', null)).status, 200);
    assert.equal((await films(users.usera.token)).length, 100);
    const listed = (await getJson(server.baseUrl, '/users', admin.token)).body.users.find((u) => u.id === users.usera.id);
    assert.equal(listed.folder_access, null);
  });
});
