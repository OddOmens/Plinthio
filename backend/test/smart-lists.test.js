import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';
import { validateRules, onePerSeries, RulesError } from '../src/services/smartCollections.js';

describe('smart list rules', () => {
  test('clean rules pass and defaults fill in', () => {
    const rules = validateRules({ conditions: [{ field: 'genre', op: 'contains', value: ' Fantasy ' }] });
    assert.deepEqual(rules, { match: 'all', conditions: [{ field: 'genre', op: 'contains', value: 'Fantasy' }], sort: 'title', limit: null, perSeries: false });
  });

  test('unknown fields, operators and bad values are refused', () => {
    assert.throws(() => validateRules({ conditions: [{ field: 'i.id; DROP TABLE items', op: 'is', value: 'x' }] }), RulesError);
    assert.throws(() => validateRules({ conditions: [{ field: 'rating', op: 'contains', value: 3 }] }), RulesError);
    assert.throws(() => validateRules({ conditions: [{ field: 'rating', op: 'gte', value: 9 }] }), RulesError);
    assert.throws(() => validateRules({ conditions: [{ field: 'mediaType', op: 'is', value: 'podcastz' }] }), RulesError);
    assert.throws(() => validateRules({ conditions: [{ field: 'title', op: 'is', value: '' }] }), RulesError);
    assert.throws(() => validateRules({ limit: 0 }), RulesError);
    assert.throws(() => validateRules({ sort: 'path' }), RulesError);
    assert.throws(() => validateRules([]), RulesError);
  });

  test('isSet needs no value', () => {
    const rules = validateRules({ conditions: [{ field: 'series', op: 'isSet', value: 'ignored' }] });
    assert.deepEqual(rules.conditions, [{ field: 'series', op: 'isSet' }]);
  });

  test('one per series keeps the first unfinished volume, in list order', () => {
    const rows = [
      { id: 'a2', series: 'A', library_id: 'l', volume: 2, is_finished: 0 },
      { id: 'x', series: null, library_id: 'l' },
      { id: 'a1', series: 'A', library_id: 'l', volume: 1, is_finished: 1 },
      { id: 'b3', series: 'B', library_id: 'l', volume: 3, is_finished: 0 },
      { id: 'b1', series: 'b', library_id: 'l', volume: 1, is_finished: 0 }
    ];
    assert.deepEqual(onePerSeries(rows).map((r) => r.id), ['a2', 'x', 'b1']);
  });
});

describe('smart lists API', () => {
  let server;
  let token;
  let ids;

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    ({ ids } = await insertRows(server.dataDir, {
      library: { type: 'audiobooks' },
      items: [
        { key: 'long', title: 'Long Fantasy', author: 'Ann', media_type: 'audiobook', format: 'm4b', duration: 20 * 3600, genres: 'Fantasy, Adventure', release_date: '2019-04-01' },
        { key: 'short', title: 'Short Fantasy', author: 'Ann', media_type: 'audiobook', format: 'mp3', duration: 4 * 3600, genres: 'Fantasy', release_date: '2023-01-01' },
        { key: 'melo', title: 'Melodrama Story', author: 'Bob', media_type: 'audiobook', format: 'm4b', duration: 6 * 3600, genres: 'Melodrama', release_date: '2021' },
        { key: 'book', title: '100% Book_Title', author: 'Cy', media_type: 'book', format: 'epub', total_pages: 300, genres: 'Fantasy' }
      ]
    }));
    const db = await openDb(server.dataDir);
    const me = await db.get("SELECT id FROM users WHERE username = 'admin'");
    await db.run('INSERT INTO user_progress (user_id, item_id, progress_percent, is_finished) VALUES (?, ?, 100, 1)', [me.id, ids.long]);
    await db.run('INSERT INTO user_ratings (user_id, item_id, rating) VALUES (?, ?, 4.5)', [me.id, ids.long]);
    await db.close();
  });

  after(async () => { await server.stop(); });

  const titles = (items) => items.map((i) => i.title);

  test('rules pick titles live: genre, duration, progress, media type', async () => {
    const rules = {
      conditions: [
        { field: 'mediaType', op: 'is', value: 'audiobook' },
        { field: 'genre', op: 'contains', value: 'fantasy' },
        { field: 'progress', op: 'is', value: 'unread' },
        { field: 'durationHours', op: 'lte', value: 10 }
      ]
    };
    const created = await call(server.baseUrl, token, 'POST', '/collections', { name: 'Quick fantasy listens', type: 'smart', category: 'listen', rules });
    assert.equal(created.status, 201);
    assert.equal(created.body.collection.type, 'smart');

    const opened = await call(server.baseUrl, token, 'GET', `/collections/${created.body.collection.id}`);
    assert.equal(opened.status, 200);
    assert.deepEqual(titles(opened.body.items), ['Short Fantasy']);
    assert.equal(opened.body.entries[0].kind, 'item');

    const listed = await call(server.baseUrl, token, 'GET', '/collections?type=smart&category=listen');
    assert.equal(listed.body.collections.length, 1);
    assert.equal(listed.body.collections[0].item_count, 1);
    assert.equal(listed.body.collections[0].previews.length, 1);
  });

  test('genre matching is whole-genre and LIKE wildcards in values are literal', async () => {
    const drama = await call(server.baseUrl, token, 'POST', '/collections/smart/preview', { rules: { conditions: [{ field: 'genre', op: 'contains', value: 'drama' }] } });
    assert.equal(drama.body.count, 0, '"Drama" must not match "Melodrama"');
    const pct = await call(server.baseUrl, token, 'POST', '/collections/smart/preview', { rules: { conditions: [{ field: 'title', op: 'contains', value: '100%' }] } });
    assert.deepEqual(titles(pct.body.items), ['100% Book_Title']);
    const underscore = await call(server.baseUrl, token, 'POST', '/collections/smart/preview', { rules: { conditions: [{ field: 'title', op: 'contains', value: 'k_t' }] } });
    assert.deepEqual(titles(underscore.body.items), ['100% Book_Title']);
    const noMatch = await call(server.baseUrl, token, 'POST', '/collections/smart/preview', { rules: { conditions: [{ field: 'title', op: 'contains', value: 'o_t' }] } });
    assert.equal(noMatch.body.count, 0, '_ is not a wildcard');
  });

  test('any-of, ratings, release years and sorting', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/collections/smart/preview', {
      rules: {
        match: 'any',
        conditions: [{ field: 'rating', op: 'gte', value: 4 }, { field: 'releaseYear', op: 'gte', value: 2022 }],
        sort: 'release'
      }
    });
    assert.deepEqual(titles(res.body.items), ['Short Fantasy', 'Long Fantasy']);
    const rated = await call(server.baseUrl, token, 'POST', '/collections/smart/preview', { rules: { conditions: [{ field: 'rating', op: 'isSet' }] } });
    assert.deepEqual(titles(rated.body.items), ['Long Fantasy']);
    const limited = await call(server.baseUrl, token, 'POST', '/collections/smart/preview', { rules: { sort: 'title', limit: 2 } });
    assert.equal(limited.body.count, 2);
  });

  test('bad rules answer P508 and nothing is saved', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/collections', { name: 'Broken', type: 'smart', rules: { conditions: [{ field: 'nope', op: 'is', value: 1 }] } });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'P508');
    const listed = await call(server.baseUrl, token, 'GET', '/collections?type=smart');
    assert.ok(!listed.body.collections.some((c) => c.name === 'Broken'));
  });

  test('a smart list takes no hand-added titles and is not offered in Add to list', async () => {
    const created = await call(server.baseUrl, token, 'POST', '/collections', { name: 'All', type: 'smart', category: 'listen', rules: {} });
    const add = await call(server.baseUrl, token, 'POST', `/collections/${created.body.collection.id}/items`, { itemId: ids.short });
    assert.equal(add.status, 400);
    assert.equal(add.body.code, 'P508');
    const forItem = await call(server.baseUrl, token, 'GET', `/collections/for-item/${ids.short}`);
    assert.ok(!forItem.body.folders.some((f) => f.id === created.body.collection.id));
  });

  test('editing rules, renaming and pinning to Home', async () => {
    const created = await call(server.baseUrl, token, 'POST', '/collections', { name: 'Ann', type: 'smart', category: 'listen', rules: { conditions: [{ field: 'author', op: 'is', value: 'ann' }] } });
    const id = created.body.collection.id;
    const updated = await call(server.baseUrl, token, 'PUT', `/collections/${id}`, { name: 'By Ann', rules: { conditions: [{ field: 'author', op: 'is', value: 'Ann' }], sort: 'duration' }, pinnedHome: true });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.collection.name, 'By Ann');
    assert.equal(updated.body.collection.pinned_home, true);

    // A plain list pinned too, after it.
    const plain = await call(server.baseUrl, token, 'POST', '/collections', { name: 'Favourites', type: 'readlist', category: 'read' });
    await call(server.baseUrl, token, 'POST', `/collections/${plain.body.collection.id}/items`, { itemId: ids.book });
    await call(server.baseUrl, token, 'PUT', `/collections/${plain.body.collection.id}`, { pinnedHome: true });

    const home = await call(server.baseUrl, token, 'GET', '/collections/home');
    assert.equal(home.status, 200);
    assert.deepEqual(home.body.shelves.map((s) => s.collection.name), ['By Ann', 'Favourites']);
    assert.deepEqual(titles(home.body.shelves[0].items), ['Short Fantasy', 'Long Fantasy'], 'sorted by duration');
    assert.deepEqual(titles(home.body.shelves[1].items), ['100% Book_Title']);

    // Reorder Home, then unpin.
    await call(server.baseUrl, token, 'PUT', `/collections/${plain.body.collection.id}`, { homePosition: 0 });
    await call(server.baseUrl, token, 'PUT', `/collections/${id}`, { homePosition: 1 });
    const reordered = await call(server.baseUrl, token, 'GET', '/collections/home');
    assert.deepEqual(reordered.body.shelves.map((s) => s.collection.name), ['Favourites', 'By Ann']);
    await call(server.baseUrl, token, 'PUT', `/collections/${id}`, { pinnedHome: false });
    const after = await call(server.baseUrl, token, 'GET', '/collections/home');
    assert.deepEqual(after.body.shelves.map((s) => s.collection.name), ['Favourites']);

    const rulesOnPlain = await call(server.baseUrl, token, 'PUT', `/collections/${plain.body.collection.id}`, { rules: {} });
    assert.equal(rulesOnPlain.body.code, 'P508');
  });

  test("other people's lists can't be read or changed", async () => {
    const created = await call(server.baseUrl, token, 'POST', '/collections', { name: 'Mine', type: 'smart', rules: {} });
    const other = await call(server.baseUrl, token, 'POST', '/users', { username: 'viewer1', password: 'viewer-password-1', role: 'viewer' });
    assert.ok(other.status === 201 || other.status === 200, JSON.stringify(other.body));
    const login = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'viewer1', password: 'viewer-password-1' }) });
    const viewerToken = (await login.json()).token;
    const read = await call(server.baseUrl, viewerToken, 'GET', `/collections/${created.body.collection.id}`);
    assert.equal(read.status, 404);
    const put = await call(server.baseUrl, viewerToken, 'PUT', `/collections/${created.body.collection.id}`, { name: 'Taken' });
    assert.equal(put.status, 404);
  });
});
