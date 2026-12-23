import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed, getJson } from './helpers/server.js';
import { normalizeNavigationPref, effectiveNavigation, BUILT_IN_DEFAULTS, NavigationError } from '../src/services/navigation.js';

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

describe('navigation layout shape', () => {
  test('unknown ids are dropped and the order always names every section', () => {
    const pref = normalizeNavigationPref({ order: ['you', 'nope', 'browse', 'you'], hidden: ['lists', 'x'], topbar: { hidden: ['movie', 'bogus'] } });
    assert.deepEqual(pref.order, ['you', 'browse', 'libraries', 'lists', 'collections']);
    assert.deepEqual(pref.hidden, ['lists']);
    assert.deepEqual(pref.topbar, { hidden: ['movie'] });
  });

  test('a wrong shape is refused', () => {
    assert.throws(() => normalizeNavigationPref('browse'), NavigationError);
    assert.throws(() => normalizeNavigationPref({ order: 'browse' }), NavigationError);
    assert.throws(() => normalizeNavigationPref({ hidden: [1] }), NavigationError);
    assert.throws(() => normalizeNavigationPref({ topbar: [] }), NavigationError);
  });

  test("a person's own layout counts only while the admin allows it; folding is always theirs", () => {
    const pref = { order: ['lists'], hidden: ['you'], collapsed: ['libraries'] };
    const open = effectiveNavigation(BUILT_IN_DEFAULTS, pref);
    assert.equal(open.order[0], 'lists');
    assert.deepEqual(open.hidden, ['you']);
    assert.equal(open.source, 'user');

    const locked = effectiveNavigation({ ...BUILT_IN_DEFAULTS, hidden: ['collections'], userCanChange: false }, pref, { stored: true });
    assert.deepEqual(locked.order, BUILT_IN_DEFAULTS.order);
    assert.deepEqual(locked.hidden, ['collections']);
    assert.deepEqual(locked.collapsed, ['libraries']);
    assert.equal(locked.source, 'admin');
  });
});

describe('GET /api/nav', () => {
  let server; let admin; let john; let teen;

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    const db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run(`INSERT INTO libraries (id, name, path, type) VALUES
      ('movies', 'Movies', '/tmp/m', 'movies'), ('shows', 'Shows', '/tmp/s', 'shows')`);
    const add = (i, lib, title, type, { series = null, rating = null, extraOf = null } = {}) => db.run(
      `INSERT INTO items (id, library_id, title, series, path, media_type, format, age_rating, extra_of, extra_type)
       VALUES (?, ?, ?, ?, ?, ?, 'mkv', ?, ?, ?)`,
      [i, lib, title, series, `/tmp/${i}.mkv`, type, rating, extraOf, extraOf ? 'trailer' : null]
    );
    // Movies: two films on their own and a two-film saga, so three on the shelf.
    await add(id('a'), 'movies', 'Heist Film', 'movie', { rating: 'Everyone' });
    await add(id('b'), 'movies', 'Late Film', 'movie', { rating: 'Explicit' });
    await add(id('c'), 'movies', 'Saga One', 'movie', { series: 'Saga', rating: 'Everyone' });
    await add(id('d'), 'movies', 'Saga Two', 'movie', { series: 'Saga', rating: 'Everyone' });
    await add(id('e'), 'movies', 'Heist Film Trailer', 'movie', { extraOf: id('a') });
    // Hidden from everyone by an admin.
    await add(id('f'), 'movies', 'Pulled Film', 'movie', { rating: 'Everyone' });
    await db.run("INSERT INTO item_visibility (item_id, user_id, hidden_by) VALUES (?, NULL, 'admin')", [id('f')]);
    // Shows: five episodes of two shows, so two on the shelf.
    for (let n = 1; n <= 3; n++) await add(id(String(n)), 'shows', `Crime S01E0${n}`, 'show', { series: 'Crime Show', rating: 'Teen' });
    for (let n = 4; n <= 5; n++) await add(id(String(n)), 'shows', `Bluey S01E0${n}`, 'show', { series: 'Bluey', rating: 'Everyone' });
    await db.close();

    await send(server.baseUrl, 'POST', '/users', admin.token, { username: 'john', password: 'john-password-1' });
    john = (await login(server.baseUrl, 'john', 'john-password-1')).token;
    const t = await send(server.baseUrl, 'POST', '/users', admin.token, { username: 'teen', password: 'teen-password-1' });
    await send(server.baseUrl, 'PATCH', `/users/${t.body.user.id}`, admin.token, { maxAgeRating: 'Teen' });
    teen = (await login(server.baseUrl, 'teen', 'teen-password-1')).token;
  });
  after(async () => { await server.stop(); });

  const nav = async (token, fresh = true) => {
    const res = await getJson(server.baseUrl, `/nav${fresh ? '?fresh=1' : ''}`, token);
    assert.equal(res.status, 200);
    return res.body;
  };
  const countOf = (body, libraryId) => body.libraries.find((l) => l.id === libraryId)?.count;

  test('needs a sign-in', async () => {
    const res = await fetch(`${server.baseUrl}/api/nav`);
    assert.equal(res.status, 401);
  });

  test('libraries are counted as the shelf shows them: series once, extras and hidden titles not at all', async () => {
    const body = await nav(admin.token);
    assert.equal(countOf(body, 'movies'), 3);
    assert.equal(countOf(body, 'shows'), 2);
    assert.equal(body.libraries.find((l) => l.id === 'shows').mediaType, 'show');
    assert.deepEqual(body.mediaTypes, { movie: 3, show: 2 });
  });

  test('a hidden library drops out for that person only', async () => {
    assert.equal((await send(server.baseUrl, 'PATCH', '/users/preferences', john, { hiddenLibraries: ['shows'] })).status, 200);
    const body = await nav(john, false);
    assert.deepEqual(body.libraries.map((l) => l.id), ['movies']);
    assert.equal(body.mediaTypes.show, undefined);
    assert.equal(countOf(await nav(admin.token), 'shows'), 2, 'other accounts are unaffected');
    await send(server.baseUrl, 'PATCH', '/users/preferences', john, { hiddenLibraries: [] });
    assert.equal(countOf(await nav(john, false), 'shows'), 2, 'showing it again counts it again');
  });

  test("an age limit is counted in, and a hidden series doesn't count", async () => {
    assert.equal(countOf(await nav(teen), 'movies'), 2, 'the Explicit film is left out');
    const hide = await send(server.baseUrl, 'POST', '/hidden/series', john, { name: 'Bluey', libraryId: 'shows' });
    assert.ok([200, 201].includes(hide.status), JSON.stringify(hide.body));
    assert.equal(countOf(await nav(john), 'shows'), 1);
  });

  test("lists are the person's own, counted by what they can see", async () => {
    const mine = await send(server.baseUrl, 'POST', '/collections', admin.token, { name: 'Admin picks', type: 'readlist', category: 'movies' });
    await send(server.baseUrl, 'POST', `/collections/${mine.body.collection.id}/items`, admin.token, { itemId: id('a') });
    await send(server.baseUrl, 'POST', `/collections/${mine.body.collection.id}/items`, admin.token, { itemId: id('b') });

    const johns = await send(server.baseUrl, 'POST', '/collections', john, { name: 'Movie night', type: 'readlist', category: 'movies' });
    await send(server.baseUrl, 'POST', `/collections/${johns.body.collection.id}/items`, john, { itemId: id('a') });
    await send(server.baseUrl, 'POST', `/collections/${johns.body.collection.id}/items`, john, { itemId: id('c') });
    await send(server.baseUrl, 'POST', '/collections', john, { name: 'Shelf folder', type: 'collection' });

    const body = await nav(john);
    assert.deepEqual(body.lists.map((l) => l.name), ['Movie night', 'Shelf folder']);
    const night = body.lists.find((l) => l.name === 'Movie night');
    assert.deepEqual({ type: night.type, category: night.category, count: night.count }, { type: 'readlist', category: 'movies', count: 2 });
    assert.equal(body.lists.find((l) => l.name === 'Shelf folder').type, 'collection');
    assert.equal(body.lists[0].rules, undefined, 'rules stay on the server');

    // The same item hidden for john alone drops out of his count.
    assert.equal((await send(server.baseUrl, 'POST', `/items/${id('c')}/hide`, john, {})).status, 200);
    assert.equal((await nav(john)).lists.find((l) => l.name === 'Movie night').count, 1);

    const adminBody = await nav(admin.token);
    assert.deepEqual(adminBody.lists.map((l) => l.name), ['Admin picks']);
  });

  test('smart lists are counted in the background, never holding up the answer', async () => {
    const rules = { conditions: [{ field: 'mediaType', op: 'is', value: 'show' }] };
    const made = await send(server.baseUrl, 'POST', '/collections', admin.token, { name: 'All shows', type: 'smart', category: 'shows', rules });
    assert.equal(made.status, 201);
    const first = (await nav(admin.token)).lists.find((l) => l.name === 'All shows');
    assert.equal(first.type, 'smart');
    let count = first.count;
    for (let tries = 0; count == null && tries < 50; tries++) {
      await new Promise((r) => setTimeout(r, 100));
      count = (await nav(admin.token, false)).lists.find((l) => l.name === 'All shows').count;
    }
    assert.equal(count, 5);
  });

  test('navigation: a person keeps their own layout; bad shapes are refused', async () => {
    const bad = await send(server.baseUrl, 'PATCH', '/users/preferences', john, { navigation: { order: 'you' } });
    assert.equal(bad.status, 400);
    const ok = await send(server.baseUrl, 'PATCH', '/users/preferences', john, {
      navigation: { order: ['you', 'mystery', 'lists'], hidden: ['collections', 'mystery'], collapsed: ['libraries'], topbar: { hidden: ['anime'] } }
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.preferences.navigation.hidden, ['collections']);

    const body = await nav(john, false);
    assert.deepEqual(body.navigation.order, ['you', 'lists', 'browse', 'libraries', 'collections']);
    assert.deepEqual(body.navigation.hidden, ['collections']);
    assert.deepEqual(body.navigation.collapsed, ['libraries']);
    assert.deepEqual(body.navigation.topbar.hidden, ['anime']);
    assert.equal(body.navigation.source, 'user');
    assert.equal(body.userCanChange, true);
    assert.deepEqual(body.defaults.order, BUILT_IN_DEFAULTS.order);
  });

  test('navigation defaults: admins only, validated, and a lock overrides personal layouts', async () => {
    const denied = await send(server.baseUrl, 'PUT', '/nav/defaults', john, { order: ['you'] });
    assert.equal(denied.status, 403);
    assert.equal((await getJson(server.baseUrl, '/nav/defaults', john)).status, 403);
    const bad = await send(server.baseUrl, 'PUT', '/nav/defaults', admin.token, { userCanChange: 'no' });
    assert.equal(bad.status, 400);

    const saved = await send(server.baseUrl, 'PUT', '/nav/defaults', admin.token, { order: ['libraries'], hidden: ['you', 'what'], userCanChange: false });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.defaults, {
      order: ['libraries', 'browse', 'lists', 'collections', 'you'], hidden: ['you'], topbar: { hidden: [] }, userCanChange: false
    });
    assert.deepEqual((await getJson(server.baseUrl, '/nav/defaults', admin.token)).body.defaults, saved.body.defaults);

    const body = await nav(john, false);
    assert.equal(body.userCanChange, false);
    assert.deepEqual(body.navigation.order, saved.body.defaults.order);
    assert.deepEqual(body.navigation.hidden, ['you']);
    assert.deepEqual(body.navigation.topbar.hidden, [], 'the top bar follows the admin too');
    assert.deepEqual(body.navigation.collapsed, ['libraries'], 'folding stays personal');
    assert.equal(body.navigation.source, 'admin');

    await send(server.baseUrl, 'PUT', '/nav/defaults', admin.token, { userCanChange: true });
    assert.equal((await nav(john, false)).navigation.source, 'user');
  });
});
