import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed, getJson } from './helpers/server.js';

const id = (c) => c.repeat(32);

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

// Hiding a whole series or everything by an author, for one account, and the /hidden route
// the apps sync from.
describe('Hidden series and authors', () => {
  let server; let admin; let john; let kid; let db;
  const titles = async (token) => (await getJson(server.baseUrl, '/items', token)).body.items.map((i) => i.title).sort();

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run(`INSERT INTO libraries (id, name, path, type, kids_allowed) VALUES
      ('books', 'Books', '/tmp/b', 'books', 0), ('audio', 'Audiobooks', '/tmp/a', 'audiobooks', 0)`);
    const add = (i, lib, title, author, series, type = 'book') => db.run(
      `INSERT INTO items (id, library_id, title, author, series, path, media_type, format) VALUES (?, ?, ?, ?, ?, ?, ?, 'epub')`,
      [i, lib, title, author, series, `/tmp/${i}.epub`, type]
    );
    await add(id('a'), 'books', 'Dune', 'Frank Herbert', 'Dune');
    await add(id('b'), 'books', 'Dune Messiah', 'Frank Herbert', 'Dune');
    await add(id('c'), 'audio', 'Dune (audio)', 'Frank Herbert', 'Dune', 'audiobook');
    await add(id('d'), 'books', 'Leviathan Wakes', 'James S. A. Corey', 'The Expanse');
    await add(id('e'), 'audio', 'Caliban\'s War', 'James S. A. Corey', 'The Expanse', 'audiobook');
    await add(id('f'), 'books', 'Emma', 'Jane Austen', null);
    await add(id('g'), 'books', 'Secret Book', 'Hidden Writer', 'Secret Saga');
    // Secret Saga is hidden from everyone by an admin; nobody else may learn it exists.
    await db.run(`INSERT INTO item_visibility (item_id, user_id, hidden_by) VALUES (?, NULL, 'x')`, [id('g')]);

    await send(server.baseUrl, 'POST', '/users', admin.token, { username: 'john', password: 'john-password-1' });
    await send(server.baseUrl, 'POST', '/users', admin.token, { username: 'kid', password: 'kid-password-1' });
    john = (await login(server.baseUrl, 'john', 'john-password-1')).token;
    kid = (await login(server.baseUrl, 'kid', 'kid-password-1')).token;
  });
  after(async () => { await db.close(); await server.stop(); });

  test('hiding a series takes it out of every library, for that account only', async () => {
    const res = await send(server.baseUrl, 'POST', '/hidden/series', john, { name: 'the expanse' });
    assert.equal(res.status, 201);
    assert.equal(res.body.rule.name, 'The Expanse', 'stored with the library\'s spelling');
    assert.equal(res.body.rule.libraryId, null);
    assert.equal(res.body.rule.count, 2);

    assert.deepEqual(await titles(john), ['Dune', 'Dune (audio)', 'Dune Messiah', 'Emma']);
    assert.equal((await getJson(server.baseUrl, `/items/${id('e')}`, john)).status, 404, 'direct links too');
    assert.equal((await titles(kid)).length, 6, 'other accounts are unaffected');

    const again = await send(server.baseUrl, 'POST', '/hidden/series', john, { name: 'The Expanse' });
    assert.equal(again.status, 200, 'hiding twice is harmless');
    assert.equal(again.body.rule.id, res.body.rule.id);

    assert.equal((await send(server.baseUrl, 'DELETE', `/hidden/series/${res.body.rule.id}`, john)).status, 200);
    assert.equal((await titles(john)).length, 6);
  });

  test('a series can be hidden in one library only', async () => {
    const res = await send(server.baseUrl, 'POST', '/hidden/series', john, { name: 'Dune', libraryId: 'books' });
    assert.equal(res.status, 201);
    assert.equal(res.body.rule.libraryName, 'Books');
    assert.deepEqual(await titles(john), ['Caliban\'s War', 'Dune (audio)', 'Emma', 'Leviathan Wakes']);
    // Removed by name, for a client that didn't keep the id.
    assert.equal((await send(server.baseUrl, 'DELETE', '/hidden/series', john, { name: 'dune', libraryId: 'books' })).status, 200);
    assert.equal((await titles(john)).length, 6);
  });

  test('hiding an author hides books and audiobooks by them, including ones added later', async () => {
    const res = await send(server.baseUrl, 'POST', '/hidden/authors', john, { name: 'FRANK HERBERT' });
    assert.equal(res.status, 201);
    assert.equal(res.body.rule.count, 3);
    assert.deepEqual(await titles(john), ['Caliban\'s War', 'Emma', 'Leviathan Wakes']);

    await db.run(
      `INSERT INTO items (id, library_id, title, author, path, media_type, format) VALUES (?, 'books', 'Children of Dune', 'Frank Herbert', '/tmp/h.epub', 'book', 'epub')`,
      [id('h')]
    );
    assert.ok(!(await titles(john)).includes('Children of Dune'), 'a new book by them stays hidden');

    // Search and the author list leave them out too.
    const search = await getJson(server.baseUrl, '/items?search=Dune', john);
    assert.equal(search.body.items.length, 0);
    const authors = await getJson(server.baseUrl, '/items/authors', john);
    assert.ok(!authors.body.authors.some((a) => a.author === 'Frank Herbert'));

    assert.equal((await send(server.baseUrl, 'DELETE', `/hidden/authors/${res.body.rule.id}`, john)).status, 200);
    assert.ok((await titles(john)).includes('Children of Dune'));
  });

  test('names the account cannot see, or that do not exist, are refused the same way', async () => {
    const secret = await send(server.baseUrl, 'POST', '/hidden/series', john, { name: 'Secret Saga' });
    const missing = await send(server.baseUrl, 'POST', '/hidden/series', john, { name: 'No Such Saga' });
    assert.equal(secret.status, 404);
    assert.equal(missing.status, 404);
    assert.equal(secret.body.error, missing.body.error);

    assert.equal((await send(server.baseUrl, 'POST', '/hidden/authors', john, { name: '' })).status, 400);
    assert.equal((await send(server.baseUrl, 'POST', '/hidden/authors', john, { name: 'Jane Austen', libraryId: "x' OR 1=1" })).status, 400);
    assert.equal((await send(server.baseUrl, 'POST', '/hidden/constructor', john, { name: 'Emma' })).status, 404);
  });

  test('one account cannot remove another account\'s rule', async () => {
    const res = await send(server.baseUrl, 'POST', '/hidden/authors', john, { name: 'Jane Austen' });
    assert.equal((await send(server.baseUrl, 'DELETE', `/hidden/authors/${res.body.rule.id}`, kid)).status, 404);
    assert.ok(!(await titles(john)).includes('Emma'));
    await send(server.baseUrl, 'DELETE', `/hidden/authors/${res.body.rule.id}`, john);
  });

  test('GET /hidden gives the whole picture with a version the apps can sync on', async () => {
    await send(server.baseUrl, 'PATCH', '/users/preferences', john, { hiddenLibraries: ['audio'] });
    const series = await send(server.baseUrl, 'POST', '/hidden/series', john, { name: 'The Expanse' });
    await send(server.baseUrl, 'POST', '/hidden/titles', john, { itemId: id('f') });

    const first = await fetch(`${server.baseUrl}/api/hidden`, { headers: authed(john) });
    assert.equal(first.status, 200);
    const state = await first.json();
    assert.deepEqual(state.libraries, ['audio']);
    assert.equal(state.hideKids, false);
    assert.deepEqual(state.series.map((s) => s.name), ['The Expanse']);
    assert.deepEqual(state.authors, []);
    assert.deepEqual(state.titles.map((t) => t.title), ['Emma']);
    assert.match(state.version, /^[0-9a-f]{16}$/);
    assert.equal(first.headers.get('etag'), `"${state.version}"`);

    const unchanged = await fetch(`${server.baseUrl}/api/hidden`, { headers: { ...authed(john), 'if-none-match': `"${state.version}"` } });
    assert.equal(unchanged.status, 304, 'nothing changed: no body to download');

    await send(server.baseUrl, 'DELETE', `/hidden/series/${series.body.rule.id}`, john);
    const changed = await fetch(`${server.baseUrl}/api/hidden`, { headers: { ...authed(john), 'if-none-match': `"${state.version}"` } });
    assert.equal(changed.status, 200, 'any change gives a new version');
    assert.notEqual((await changed.json()).version, state.version);

    assert.equal((await send(server.baseUrl, 'DELETE', `/hidden/titles/${id('f')}`, john)).status, 200);
    await send(server.baseUrl, 'PATCH', '/users/preferences', john, { hiddenLibraries: [] });
    assert.equal((await titles(john)).length, 7);
  });

  test('rules go when the account is deleted', async () => {
    const res = await send(server.baseUrl, 'POST', '/hidden/authors', kid, { name: 'Jane Austen' });
    assert.equal(res.status, 201);
    const users = await getJson(server.baseUrl, '/users', admin.token);
    const kidId = users.body.users.find((u) => u.username === 'kid').id;
    assert.equal((await send(server.baseUrl, 'DELETE', `/users/${kidId}`, admin.token)).status, 200);
    const left = await db.get('SELECT COUNT(*) AS n FROM user_hidden_rules WHERE user_id = ?', [kidId]);
    assert.equal(left.n, 0);
  });
});
