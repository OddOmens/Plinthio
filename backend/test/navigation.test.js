import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed, getJson } from './helpers/server.js';
import {
  normalizeNavigationPref, normalizeNavigationDefaults, effectiveNavigation, BUILT_IN_DEFAULTS, NavigationError
} from '../src/services/navigation.js';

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
    const pref = normalizeNavigationPref({ version: 2, order: ['libraries', 'nope', 'libraries'], hidden: ['libraries', 'x'], topbar: { hidden: ['movie', 'bogus'] } });
    assert.deepEqual(pref.order, ['libraries', 'browse']);
    assert.deepEqual(pref.hidden, ['libraries']);
    assert.deepEqual(pref.topbar, { hidden: ['movie'] });
    assert.equal(pref.version, 2, 'saved with the version, so the ids are read in their current meaning');
  });

  test('a wrong shape is refused', () => {
    assert.throws(() => normalizeNavigationPref('browse'), NavigationError);
    assert.throws(() => normalizeNavigationPref({ order: 'browse' }), NavigationError);
    assert.throws(() => normalizeNavigationPref({ hidden: [1] }), NavigationError);
    assert.throws(() => normalizeNavigationPref({ topbar: [] }), NavigationError);
  });

  test('a layout from 1.17.0 or earlier: lists and collections become libraries, the old libraries and you go', () => {
    const old = {
      order: ['you', 'browse', 'libraries', 'lists', 'collections'],
      hidden: ['libraries', 'you', 'lists'],
      collapsed: ['libraries', 'collections']
    };
    const stored = normalizeNavigationPref(old, { stored: true });
    assert.deepEqual(stored.order, ['browse', 'libraries']);
    assert.deepEqual(stored.hidden, [], 'one of the two hidden is not enough to hide them all');
    assert.deepEqual(stored.collapsed, ['libraries'], 'folded when either was');

    const bothHidden = normalizeNavigationPref({ order: ['lists', 'browse'], hidden: ['lists', 'collections'] }, { stored: true });
    assert.deepEqual(bothHidden.order, ['libraries', 'browse']);
    assert.deepEqual(bothHidden.hidden, ['libraries']);

    // Stored without the version, 'libraries' meant the media folders.
    assert.deepEqual(normalizeNavigationPref({ hidden: ['libraries'] }, { stored: true }).hidden, []);
    assert.deepEqual(normalizeNavigationPref({ hidden: ['libraries'], version: 2 }, { stored: true }).hidden, ['libraries']);
    // Sent by an older app: read the old way only when it names an old section.
    assert.deepEqual(normalizeNavigationPref({ hidden: ['you', 'libraries'] }).hidden, []);
    assert.deepEqual(normalizeNavigationPref({ hidden: ['libraries'] }).hidden, ['libraries']);
  });

  test('admin defaults from 1.17.0 or earlier are read the same way', () => {
    const defaults = normalizeNavigationDefaults(
      { order: ['collections', 'browse', 'libraries', 'lists', 'you'], hidden: ['you', 'libraries'], userCanChange: false },
      { stored: true }
    );
    assert.deepEqual(defaults, { order: ['libraries', 'browse'], hidden: [], topbar: { hidden: [] }, userCanChange: false });
  });

  test("a person's own layout counts only while the admin allows it; folding is always theirs", () => {
    const pref = { version: 2, order: ['libraries'], hidden: ['browse'], collapsed: ['libraries'] };
    const open = effectiveNavigation(BUILT_IN_DEFAULTS, pref);
    assert.deepEqual(open.order, ['libraries', 'browse']);
    assert.deepEqual(open.hidden, ['browse']);
    assert.equal(open.source, 'user');

    const locked = effectiveNavigation({ ...BUILT_IN_DEFAULTS, hidden: ['libraries'], userCanChange: false }, pref, { stored: true });
    assert.deepEqual(locked.order, BUILT_IN_DEFAULTS.order);
    assert.deepEqual(locked.hidden, ['libraries']);
    assert.deepEqual(locked.collapsed, ['libraries']);
    assert.equal(locked.source, 'admin');

    const old = effectiveNavigation(BUILT_IN_DEFAULTS, { order: ['lists', 'browse', 'libraries', 'collections', 'you'], collapsed: ['libraries'] });
    assert.deepEqual(old.order, ['libraries', 'browse'], "a stored layout's old ids are mapped when it's read");
    assert.deepEqual(old.collapsed, [], 'the media folders it folded are gone');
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

  test('an offloaded title still counts, as the library page lists it, whatever the type', async () => {
    const made = {};
    for (const type of ['collection', 'readlist']) {
      made[type] = (await send(server.baseUrl, 'POST', '/collections', admin.token, { name: `Kept ${type}`, type, category: 'movies' })).body.collection;
      await send(server.baseUrl, 'POST', `/collections/${made[type].id}/items`, admin.token, { itemId: id('d') });
    }
    const db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run("UPDATE items SET offloaded_at = datetime('now') WHERE id = ?", [id('d')]);
    try {
      const lists = (await nav(admin.token)).lists;
      for (const type of ['collection', 'readlist']) assert.equal(lists.find((l) => l.id === made[type].id).count, 1, type);
    } finally {
      await db.run('UPDATE items SET offloaded_at = NULL WHERE id = ?', [id('d')]);
      for (const type of ['collection', 'readlist']) await send(server.baseUrl, 'DELETE', `/collections/${made[type].id}`, admin.token);
      await db.close();
    }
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

  test('lists, smart lists and folders all come back together, with whether each is on Home', async () => {
    const folder = (await nav(john)).lists.find((l) => l.name === 'Shelf folder');
    assert.equal(folder.pinnedHome, false);
    assert.equal((await send(server.baseUrl, 'PUT', `/collections/${folder.id}`, john, { pinnedHome: true })).status, 200);
    const body = await nav(john);
    assert.equal(body.lists.find((l) => l.id === folder.id).pinnedHome, true);
    assert.equal(body.lists[0].pinned_home, undefined);
    assert.ok(Array.isArray(body.libraries), 'the media folders are still sent for older clients');
  });

  test('navigation: a person keeps their own layout; bad shapes are refused', async () => {
    const bad = await send(server.baseUrl, 'PATCH', '/users/preferences', john, { navigation: { order: 'libraries' } });
    assert.equal(bad.status, 400);
    const ok = await send(server.baseUrl, 'PATCH', '/users/preferences', john, {
      navigation: { version: 2, order: ['libraries', 'mystery'], hidden: ['browse', 'mystery'], collapsed: ['libraries'], topbar: { hidden: ['anime'] } }
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.preferences.navigation.hidden, ['browse']);

    const body = await nav(john, false);
    assert.deepEqual(body.navigation.order, ['libraries', 'browse']);
    assert.deepEqual(body.navigation.hidden, ['browse']);
    assert.deepEqual(body.navigation.collapsed, ['libraries']);
    assert.deepEqual(body.navigation.topbar.hidden, ['anime']);
    assert.equal(body.navigation.source, 'user');
    assert.equal(body.userCanChange, true);
    assert.deepEqual(body.defaults.order, BUILT_IN_DEFAULTS.order);
  });

  test('navigation: an older app sending the old section ids gets them mapped', async () => {
    const res = await send(server.baseUrl, 'PATCH', '/users/preferences', john, {
      navigation: { order: ['you', 'lists', 'browse', 'libraries', 'collections'], hidden: ['you'], collapsed: ['libraries'] }
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.preferences.navigation, { version: 2, order: ['libraries', 'browse'], hidden: [], collapsed: [] });
    assert.deepEqual((await nav(john, false)).navigation.order, ['libraries', 'browse']);
  });

  test('navigation defaults: admins only, validated, and a lock overrides personal layouts', async () => {
    await send(server.baseUrl, 'PATCH', '/users/preferences', john, { navigation: { version: 2, order: ['browse'], collapsed: ['libraries'] } });
    const denied = await send(server.baseUrl, 'PUT', '/nav/defaults', john, { order: ['libraries'] });
    assert.equal(denied.status, 403);
    assert.equal((await getJson(server.baseUrl, '/nav/defaults', john)).status, 403);
    const bad = await send(server.baseUrl, 'PUT', '/nav/defaults', admin.token, { userCanChange: 'no' });
    assert.equal(bad.status, 400);

    const saved = await send(server.baseUrl, 'PUT', '/nav/defaults', admin.token, { order: ['libraries'], hidden: ['browse', 'what'], userCanChange: false });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.defaults, {
      order: ['libraries', 'browse'], hidden: ['browse'], topbar: { hidden: [] }, userCanChange: false
    });
    assert.deepEqual((await getJson(server.baseUrl, '/nav/defaults', admin.token)).body.defaults, saved.body.defaults,
      'read back in the current meaning, not as an old layout');

    const body = await nav(john, false);
    assert.equal(body.userCanChange, false);
    assert.deepEqual(body.navigation.order, saved.body.defaults.order);
    assert.deepEqual(body.navigation.hidden, ['browse']);
    assert.deepEqual(body.navigation.topbar.hidden, [], 'the top bar follows the admin too');
    assert.deepEqual(body.navigation.collapsed, ['libraries'], 'folding stays personal');
    assert.equal(body.navigation.source, 'admin');

    await send(server.baseUrl, 'PUT', '/nav/defaults', admin.token, { userCanChange: true });
    assert.equal((await nav(john, false)).navigation.source, 'user');
  });

  test('navigation defaults saved by 1.17.0 or earlier are read with the old meanings', async () => {
    const db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run(
      "INSERT INTO settings (key, value) VALUES ('navigation_defaults', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [JSON.stringify({ order: ['lists', 'browse', 'libraries', 'collections', 'you'], hidden: ['libraries', 'you'], topbar: { hidden: [] }, userCanChange: true })]
    );
    await db.close();
    const res = await getJson(server.baseUrl, '/nav/defaults', admin.token);
    assert.deepEqual(res.body.defaults, { order: ['libraries', 'browse'], hidden: [], topbar: { hidden: [] }, userCanChange: true });
  });
});
