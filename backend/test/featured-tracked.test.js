import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';
import { inSeason } from '../src/services/featured.js';
import { FEATURED_COLLECTIONS } from '../src/config/featuredCollections.js';

const fakeTmdb = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'support/fakeTmdb.js')).href;

describe('featured collection seasons', () => {
  const season = (from, to) => ({ season: { from, to } });
  test('a season within one year', () => {
    assert.equal(inSeason(season([10, 1], [10, 31]), new Date(2026, 9, 1)), true);
    assert.equal(inSeason(season([10, 1], [10, 31]), new Date(2026, 9, 31)), true);
    assert.equal(inSeason(season([10, 1], [10, 31]), new Date(2026, 10, 1)), false);
  });
  test('a season over New Year', () => {
    assert.equal(inSeason(season([12, 26], [1, 2]), new Date(2026, 11, 30)), true);
    assert.equal(inSeason(season([12, 26], [1, 2]), new Date(2027, 0, 2)), true);
    assert.equal(inSeason(season([12, 26], [1, 2]), new Date(2027, 0, 3)), false);
  });
  test('no season is never in season', () => {
    assert.equal(inSeason({}, new Date()), false);
  });
  test('every collection is well formed', () => {
    const ids = new Set();
    for (const c of FEATURED_COLLECTIONS) {
      assert.match(c.id, /^[a-z0-9-]+$/);
      assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
      ids.add(c.id);
      assert.ok(c.titles.length > 0);
      for (const [kind, title, year] of c.titles) {
        assert.ok(['movie', 'show'].includes(kind), `${c.id}: ${title}`);
        assert.ok(title && Number.isInteger(year), `${c.id}: ${title}`);
      }
    }
  });
});

describe('featured collections API', () => {
  let server;
  let admin;
  let viewerToken;
  let filmId;

  before(async () => {
    server = await startTestServer({ env: { TMDB_API_KEY: '' } });
    admin = await setupAdmin(server.baseUrl);
    ({ ids: { film: filmId } } = await insertRows(server.dataDir, {
      library: { type: 'movies' },
      items: [{ key: 'film', title: 'Home Alone', media_type: 'movie', format: 'mkv', tmdb_id: '771', release_date: '1990-11-16' }]
    }));
    // Looked up already (no TMDB key here, so nothing is fetched): two films and a show.
    const db = await openDb(server.dataDir);
    const christmas = FEATURED_COLLECTIONS.find((c) => c.id === 'christmas').titles;
    const showAt = christmas.findIndex((t) => t[0] === 'show');
    for (const [position, tmdbId, title, date] of [[0, '771', 'Home Alone', '1990-11-16'], [1, '10719', 'Elf', '2003-10-09'], [showAt, '119051', christmas[showAt][1], '2022-11-16']]) {
      const [kind, queryTitle, queryYear] = christmas[position];
      await db.run(
        `INSERT INTO featured_titles (collection_id, position, kind, query_title, query_year, tmdb_id, title, release_date, poster_url)
         VALUES ('christmas', ?, ?, ?, ?, ?, ?, ?, 'https://image.tmdb.org/t/p/w500/x.jpg')`,
        [position, kind, queryTitle, queryYear, tmdbId, title, date]
      );
    }
    await db.close();
    const made = await call(server.baseUrl, admin.token, 'POST', '/users', { username: 'kid', password: 'kid-password-123', role: 'viewer' });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const kidDb = await openDb(server.dataDir);
    await kidDb.run("UPDATE users SET kids_mode = 1 WHERE username = 'kid'");
    await kidDb.close();
    const login = await call(server.baseUrl, null, 'POST', '/auth/login', { username: 'kid', password: 'kid-password-123' });
    viewerToken = login.body.token;
  });

  after(async () => {
    await server?.stop();
  });

  test('owned titles come first, then suggestions to request', async () => {
    const res = await call(server.baseUrl, admin.token, 'GET', '/featured/christmas');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { entries, ownedCount, suggestionCount } = res.body.collection;
    assert.equal(ownedCount, 1);
    assert.equal(suggestionCount, 2);
    assert.equal(entries[0].item.id, filmId);
    assert.equal(entries[1].title, 'Elf');
    assert.equal(entries[1].item, null);
    assert.equal(entries[2].kind, 'show');
  });

  test('a request shows on its suggestion', async () => {
    const made = await call(server.baseUrl, admin.token, 'POST', '/requests', { mediaType: 'movie', source: 'tmdb', externalId: '10719', title: 'Elf' });
    assert.ok([200, 201].includes(made.status), JSON.stringify(made.body));
    const res = await call(server.baseUrl, admin.token, 'GET', '/featured/christmas');
    const elf = res.body.collection.entries.find((e) => e.tmdbId === '10719');
    assert.ok(elf.requestStatus);
  });

  test('Kids Mode accounts see no suggestions', async () => {
    const res = await call(server.baseUrl, viewerToken, 'GET', '/featured/christmas');
    assert.equal(res.status, 200);
    assert.equal(res.body.collection.suggestionCount, 0);
    assert.ok(res.body.collection.entries.every((e) => e.item));
  });

  test('saving makes a library of its own, in the same order', async () => {
    const res = await call(server.baseUrl, admin.token, 'POST', '/featured/christmas/save', { name: 'Our Christmas' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const list = await call(server.baseUrl, admin.token, 'GET', `/collections/${res.body.collection.id}`);
    assert.deepEqual(list.body.entries.map((e) => e.kind), ['item', 'external', 'external']);
    assert.equal(list.body.entries[1].external.title, 'Elf');
  });

  test('only admins change the switches; suggestions off and collections off', async () => {
    assert.equal((await call(server.baseUrl, viewerToken, 'PUT', '/featured/settings', { suggestions: false })).status, 403);
    assert.equal((await call(server.baseUrl, admin.token, 'PUT', '/featured/settings', { suggestions: 'no' })).status, 400);

    await call(server.baseUrl, admin.token, 'PUT', '/featured/settings', { suggestions: false });
    let res = await call(server.baseUrl, admin.token, 'GET', '/featured/christmas');
    assert.equal(res.body.collection.suggestionCount, 0);

    await call(server.baseUrl, admin.token, 'PUT', '/featured/settings', { suggestions: true, off: ['christmas', 'not-a-collection'] });
    const settings = await call(server.baseUrl, admin.token, 'GET', '/featured/settings');
    assert.deepEqual(settings.body.settings.off, ['christmas']);
    res = await call(server.baseUrl, admin.token, 'GET', '/featured/christmas');
    assert.equal(res.status, 404);
    const index = await call(server.baseUrl, admin.token, 'GET', '/featured');
    assert.ok(!index.body.collections.some((c) => c.id === 'christmas'));

    await call(server.baseUrl, admin.token, 'PUT', '/featured/settings', { off: [] });
    assert.equal((await call(server.baseUrl, admin.token, 'GET', '/featured/nope')).status, 404);
  });
});

describe('tracked titles', () => {
  let server;
  let admin;
  let viewerToken;

  before(async () => {
    const episodes = (n) => Array.from({ length: n }, (_, i) => ({ episode_number: i + 1, name: `Ep ${i + 1}`, air_date: '2011-04-17' }));
    server = await startTestServer({
      env: {
        TMDB_API_KEY: 'test-key',
        NODE_OPTIONS: `--import ${fakeTmdb}`,
        FAKE_TMDB: JSON.stringify({
          '/3/tv/1399': { id: 1399, name: 'Thrones', first_air_date: '2011-04-17', seasons: [{ season_number: 0, episode_count: 5 }, { season_number: 1, episode_count: 3 }, { season_number: 2, episode_count: 2 }] },
          '/3/tv/1399/season/1': { episodes: episodes(3) },
          '/3/tv/1399/season/2': { episodes: [...episodes(1), { episode_number: 2, name: 'Not out yet', air_date: '2999-01-01' }] }
        })
      }
    });
    admin = await setupAdmin(server.baseUrl);
    await call(server.baseUrl, admin.token, 'POST', '/users', { username: 'viewer', password: 'viewer-password-1', role: 'viewer' });
    viewerToken = (await call(server.baseUrl, null, 'POST', '/auth/login', { username: 'viewer', password: 'viewer-password-1' })).body.token;
  });

  after(async () => {
    await server?.stop();
  });

  const film = { mediaType: 'movie', source: 'tmdb', externalId: '550', title: 'Fight Club', releaseDate: '1999-10-15' };

  test('needs a media folder of its kind, and an editor', async () => {
    assert.equal((await call(server.baseUrl, viewerToken, 'POST', '/tracked', film)).status, 403);
    const res = await call(server.baseUrl, admin.token, 'POST', '/tracked', film);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /movies media folder/);
  });

  test('a film becomes a title kept as history, finished for whoever added it', async () => {
    await insertRows(server.dataDir, { library: { type: 'movies', path: '/tmp/tracked-movies' }, items: [] });
    const res = await call(server.baseUrl, admin.token, 'POST', '/tracked', film);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.created, true);
    assert.ok(res.body.item.offloaded_at);
    assert.equal(res.body.item.tmdb_id, '550');

    const db = await openDb(server.dataDir);
    const progress = await db.get('SELECT p.is_finished FROM user_progress p JOIN users u ON u.id = p.user_id WHERE u.username = ? AND p.item_id = ?', ['admin', res.body.item.id]);
    const finishes = await db.get('SELECT COUNT(*) AS n FROM play_finishes WHERE item_id = ?', [res.body.item.id]);
    await db.close();
    assert.equal(progress.is_finished, 1);
    // When it was watched isn't known, so today's stats don't get it.
    assert.equal(finishes.n, 0);

    // Hidden from the shelf like any offloaded title, but its page opens.
    const shelf = await call(server.baseUrl, admin.token, 'GET', '/items?mediaType=movie');
    assert.ok(!(shelf.body.items || []).some((i) => i.id === res.body.item.id));
    assert.equal((await call(server.baseUrl, admin.token, 'GET', `/items/${res.body.item.id}`)).status, 200);
    // Its art shows like any title kept as history; its file never plays.
    assert.equal((await call(server.baseUrl, admin.token, 'GET', `/media/cover/${res.body.item.id}`)).status, 200);

    const again = await call(server.baseUrl, admin.token, 'POST', '/tracked', film);
    assert.equal(again.status, 200);
    assert.equal(again.body.created, false);
    assert.equal(again.body.item.id, res.body.item.id);
  });

  test('a title in a library can be swapped for its tracked copy, in its place', async () => {
    const list = (await call(server.baseUrl, admin.token, 'POST', '/collections', { name: 'Watched', category: 'movies' })).body.collection;
    await call(server.baseUrl, admin.token, 'POST', `/collections/${list.id}/external`, { mediaType: 'movie', source: 'tmdb', externalId: '13', title: 'Forrest Gump' });
    const added = await call(server.baseUrl, admin.token, 'POST', `/collections/${list.id}/external`, { mediaType: 'movie', source: 'tmdb', externalId: '603', title: 'The Matrix' });
    await call(server.baseUrl, admin.token, 'POST', `/collections/${list.id}/external`, { mediaType: 'movie', source: 'tmdb', externalId: '680', title: 'Pulp Fiction' });

    // Before: Fight Club (tracked above) in a library as an outside title is matched to its row.
    await call(server.baseUrl, admin.token, 'POST', `/collections/${list.id}/external`, { mediaType: 'movie', source: 'tmdb', externalId: '550', title: 'Fight Club' });
    let open = await call(server.baseUrl, admin.token, 'GET', `/collections/${list.id}`);
    const fightClub = open.body.entries.find((e) => e.kind === 'external' && e.external.external_id === '550');
    assert.equal(fightClub.external.library_item.offloaded, true);

    const res = await call(server.baseUrl, admin.token, 'POST', '/tracked', {
      mediaType: 'movie', source: 'tmdb', externalId: '603', title: 'The Matrix', listId: list.id, replaceEntryId: added.body.id
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    open = await call(server.baseUrl, admin.token, 'GET', `/collections/${list.id}`);
    assert.deepEqual(open.body.entries.map((e) => (e.kind === 'item' ? e.item.title : e.external.title)), ['Forrest Gump', 'The Matrix', 'Pulp Fiction', 'Fight Club']);
    assert.equal(open.body.entries[1].kind, 'item');

    const wrong = await call(server.baseUrl, admin.token, 'POST', '/tracked', { mediaType: 'book', source: 'open-library', externalId: 'OL1W', title: 'Dune', listId: list.id });
    assert.equal(wrong.status, 400);
  });

  test('a show gets its aired episodes, specials and future ones left out', async () => {
    await insertRows(server.dataDir, { library: { type: 'shows', path: '/tmp/tracked-shows' }, items: [] });
    const res = await call(server.baseUrl, admin.token, 'POST', '/tracked', { mediaType: 'show', source: 'tmdb', externalId: '1399', title: 'Thrones' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.count, 4);
    const db = await openDb(server.dataDir);
    const rows = await db.all("SELECT series, volume, title FROM items WHERE tmdb_id = '1399' ORDER BY volume");
    await db.close();
    assert.deepEqual(rows.map((r) => r.volume), [1.001, 1.002, 1.003, 2.001]);
    assert.ok(rows.every((r) => r.series === 'Thrones'));

    const other = await call(server.baseUrl, admin.token, 'POST', '/tracked', { mediaType: 'show', source: 'tvmaze', externalId: '82', title: 'Thrones' });
    assert.equal(other.status, 400);
  });

  test('a book matches by title and author', async () => {
    await insertRows(server.dataDir, { library: { type: 'books', path: '/tmp/tracked-books' }, items: [] });
    const book = { mediaType: 'book', source: 'open-library', externalId: 'OL45883W', title: 'Dune', author: 'Frank Herbert' };
    const first = await call(server.baseUrl, admin.token, 'POST', '/tracked', book);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const second = await call(server.baseUrl, admin.token, 'POST', '/tracked', { ...book, source: 'google-books', externalId: 'abc' });
    assert.equal(second.body.created, false);
  });
});
