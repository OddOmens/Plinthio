import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import zlib from 'zlib';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';

// MyAnimeList's list export (and Kitsu's file in the same format) and AniList by username.
// The XML follows MyAnimeList's export, the JSON AniList's MediaListCollection answer; the
// lists are made up. AniList is played by a small server on 127.0.0.1, never the real one.
// The modules are loaded after DATA_DIR points at a scratch folder.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-anime-'));
process.env.DATA_DIR = scratch;
const myanimelist = (await import('../src/services/import/sources/myanimelist.js')).default;
const anilist = (await import('../src/services/import/sources/anilist.js')).default;
const { seasonOf } = await import('../src/services/import/sources/_anime.js');
const { openServer } = await import('../src/services/import/sources/_remote.js');
const { readUploads } = await import('../src/services/import/index.js');
const { normalizeBundle } = await import('../src/services/import/model.js');
const { buildPlan, planLists } = await import('../src/services/import/plan.js');
const { reconcile } = await import('../src/services/import/reconcile.js');

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import');
const fixture = (p) => fs.readFileSync(path.join(FIXTURES, p));
const ANIME_GZ = zlib.gzipSync(fixture('myanimelist/animelist.xml'));
const MANGA_XML = fixture('myanimelist/mangalist.xml');
const KITSU_XML = fixture('myanimelist/kitsu-animelist.xml');
const MAL_UPLOADS = [
  { originalname: 'animelist_1735000000_-_1.xml.gz', buffer: ANIME_GZ },
  { originalname: 'mangalist_1735000000_-_1.xml', buffer: MANGA_XML }
];

// The code a call fails with (a sync throw or a rejection), or null.
const codeOf = async (work) => {
  try {
    await (typeof work === 'function' ? work() : work);
  } catch (err) {
    return err.plinthioCode || err.code;
  }
  return null;
};
const byKey = (list, key) => list.find((x) => x.key === key);

describe('a season named in the title', () => {
  test('is that season of the show; a part partway through one is left whole', () => {
    assert.deepEqual(seasonOf('Attack on Titan Season 2'), { base: 'Attack on Titan', season: 2 });
    assert.deepEqual(seasonOf('Kaguya-sama wa Kokurasetai 2nd Season'), { base: 'Kaguya-sama wa Kokurasetai', season: 2 });
    assert.deepEqual(seasonOf('Dr. Stone: Third Season'), { base: 'Dr. Stone', season: 3 });
    assert.deepEqual(seasonOf('進撃の巨人 Season2'), { base: '進撃の巨人', season: 2 });
    assert.deepEqual(seasonOf('Mushoku Tensei (Season 2)'), { base: 'Mushoku Tensei', season: 2 });
    assert.equal(seasonOf('Attack on Titan Season 3 Part 2'), null);
    assert.equal(seasonOf('Sousou no Frieren'), null);
    assert.equal(seasonOf('Season 2'), null);
  });
});

describe('MyAnimeList export', () => {
  test('anime and manga lists, gzipped as downloaded or unpacked', async () => {
    const anime = myanimelist.readFile('a.xml.gz', ANIME_GZ);
    assert.equal(anime.kind, 'animeList');
    assert.equal(anime.rows.length, 7);
    assert.equal(myanimelist.readFile('a.xml', zlib.gunzipSync(ANIME_GZ)).rows.length, 7);
    const manga = myanimelist.readFile('m.xml', MANGA_XML);
    assert.equal(manga.kind, 'mangaList');
    assert.equal(manga.rows.length, 3);

    const { files, bundle } = await readUploads('myanimelist', MAL_UPLOADS);
    assert.deepEqual(files.map((f) => [f.kind, f.rows]), [['animeList', 7], ['mangaList', 3]]);
    const v = (id) => byKey(bundle.videos, `mal:anime:${id}`);
    assert.deepEqual(
      { ids: v(52991).ids, status: v(52991).status, episodesWatched: v(52991).episodesWatched, rating: v(52991).rating, watches: v(52991).watches },
      { ids: { tmdb: null, imdb: null, tvdb: null, anilist: null, mal: '52991' }, status: 'watching', episodesWatched: 2, rating: 5, watches: [] }
    );
    assert.deepEqual([v(16498).status, v(16498).episodesWatched, v(16498).watches, v(16498).rating, v(16498).season], ['watched', 3, ['2014-01-02'], 4, null]);
    assert.deepEqual([v(25777).title, v(25777).season, v(25777).episodesWatched, v(25777).rating], ['Shingeki no Kyojin', 2, 1, null], 'the second season, by its show’s title');
    assert.deepEqual([v(32281).type, v(32281).episodesWatched, v(32281).watches, v(32281).rating], ['anime', null, ['2017-05-05'], 4.5], 'a film is watched, not counted in episodes');
    assert.equal(v(90001).status, 'want');
    assert.deepEqual([v(90002).status, v(90002).episodesWatched], ['dropped', 2], 'what was watched before dropping still counts');
    assert.deepEqual([v(90003).status, v(90003).episodesWatched], ['watching', null]);

    const t = (id) => byKey(bundle.titles, `mal:manga:${id}`);
    assert.deepEqual([t(2).series, t(2).mediaType, t(2).volumesRead, t(2).status, t(2).rating], ['Berserk', 'manga', 2, 'reading', 5]);
    assert.deepEqual([t(13).volumesRead, t(656).status, t(656).volumesRead], [0, 'want', 0]);
    assert.deepEqual(bundle.warnings, [{ code: 'chaptersOnly', file: 'mangalist_1735000000_-_1.xml' }], 'One Piece is counted in chapters only');
  });

  test('Kitsu’s file: a title MyAnimeList lacks has id 0, and scores can have a half', async () => {
    const { bundle } = await readUploads('myanimelist', [{ originalname: 'kitsu.xml', buffer: KITSU_XML }]);
    const only = byKey(bundle.videos, 'mal:anime:example kitsu only show');
    assert.deepEqual([only.ids.mal, only.status, only.episodesWatched, only.watches, only.rating], [null, 'watched', 12, ['2021-03-01'], 4]);
    assert.equal(byKey(bundle.videos, 'mal:anime:52991').episodesWatched, 3);
  });

  test('a file that is not a list export, a broken one, and one past the row budget', async () => {
    assert.equal(await codeOf(() => myanimelist.readFile('x.xml', Buffer.from('<?xml version="1.0"?><rss><channel/></rss>'))), 'P511');
    assert.equal(await codeOf(() => myanimelist.readFile('x.json', Buffer.from('{"anime": []}'))), 'P511');
    assert.equal(await codeOf(() => myanimelist.readFile('x.xml', Buffer.from('<myanimelist><anime><series_title>Cut'))), 'P511');
    assert.equal(await codeOf(() => myanimelist.readFile('x.gz', Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x01]))), 'P511');
    assert.equal(await codeOf(() => myanimelist.readFile('a.xml.gz', ANIME_GZ, { maxRows: 3 })), 'P512');
    // An empty list still says which list it is.
    const empty = myanimelist.readFile('e.xml', Buffer.from('<myanimelist><myinfo><user_export_type>2</user_export_type></myinfo></myanimelist>'));
    assert.deepEqual([empty.kind, empty.rows.length], ['mangaList', 0]);
    // DTD entities are never expanded.
    const bomb = '<?xml version="1.0"?><!DOCTYPE m [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]><myanimelist><anime><series_title>&b;</series_title></anime></myanimelist>';
    assert.equal(await codeOf(() => myanimelist.readFile('b.xml', Buffer.from(bomb))), 'P511');
  });
});

// AniList's GraphQL endpoint as far as these imports use it: anime in two chunks, manga in one.
async function fakeAniList() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      requests.push({ method: req.method, url: req.url, headers: req.headers, body: parsed });
      const { userName, type, chunk } = parsed.variables || {};
      const send = (status, payload, contentType = 'application/json') => {
        res.writeHead(status, { 'content-type': contentType });
        res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
      };
      if (userName === 'nobody') return send(404, fixture('anilist/not-found.json').toString());
      if (userName === 'busy') return send(429, { errors: [{ message: 'Too Many Requests.', status: 429 }] });
      if (userName === 'proxied') return send(200, '<html><body>Sign in</body></html>', 'text/html');
      if (type === 'ANIME') return send(200, fixture(`anilist/anime-${chunk}.json`).toString());
      return send(200, fixture('anilist/manga.json').toString());
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  // The source asks graphql.anilist.co; here that address is the fake, reached under the
  // same client rules (status codes, size limits) through an admin's server client.
  const local = await openServer(null, { id: 'admin', role: 'admin' }, base);
  const publicStub = {
    json: (url, options) => {
      assert.equal(url, 'https://graphql.anilist.co');
      return local.json('/', options);
    }
  };
  return { server, requests, publicStub };
}

describe('AniList by username', () => {
  let fake;
  before(async () => { fake = await fakeAniList(); });
  after(() => new Promise((resolve) => fake.server.close(resolve)));

  const ctx = (username) => ({ username, public: fake.publicStub, user: { id: 'u1', role: 'user' }, maxRows: 200000 });

  test('anime and manga lists, every chunk, with custom lists as libraries', async () => {
    fake.requests.length = 0;
    const bundle = normalizeBundle(await anilist.fetchRemote(ctx('example_user')));
    assert.deepEqual(fake.requests.map((r) => [r.method, r.body.variables.type, r.body.variables.chunk, r.body.variables.perChunk]),
      [['POST', 'ANIME', 1, 500], ['POST', 'ANIME', 2, 500], ['POST', 'MANGA', 1, 500]]);
    assert.equal(fake.requests[0].headers['user-agent'], 'Plinthio-Import/1.0');

    const frieren = byKey(bundle.videos, 'anilist:154587');
    assert.deepEqual({ ids: frieren.ids, title: frieren.title, year: frieren.year, episodesWatched: frieren.episodesWatched, rating: frieren.rating, libraries: frieren.libraries }, {
      ids: { tmdb: null, imdb: null, tvdb: null, anilist: '154587', mal: '52991' },
      title: 'Frieren: Beyond Journey\'s End', year: 2023, episodesWatched: 3, rating: 4.5, libraries: ['anilist:list:comfort shows']
    });
    assert.deepEqual(frieren.altTitles, ['Sousou no Frieren', '葬送のフリーレン', 'Frieren at the Funeral']);
    const titan = byKey(bundle.videos, 'anilist:20958');
    assert.deepEqual([titan.title, titan.altTitles, titan.season, titan.year, titan.episodesWatched, titan.watches, titan.rating],
      ['Attack on Titan', ['Shingeki no Kyojin', '進撃の巨人'], 2, null, 2, ['2017-06-17'], 4]);
    const film = byKey(bundle.videos, 'anilist:21519');
    assert.deepEqual([film.episodesWatched, film.watches, film.rating, film.status], [null, [], null, 'watched'], 'a finish with no day is no dated watch');

    const berserk = byKey(bundle.titles, 'anilist:30002');
    assert.deepEqual([berserk.series, berserk.volumesRead, berserk.rating, berserk.status], ['Berserk', 3, 5, 'reading']);
    const overlord = byKey(bundle.titles, 'anilist:86164');
    assert.deepEqual([overlord.series, overlord.mediaType, overlord.status], ['Overlord', 'book', 'want']);
    assert.deepEqual(bundle.libraries, [{ key: 'anilist:list:comfort shows', name: 'Comfort shows', file: 'example_user' }]);
    assert.deepEqual(bundle.warnings, [{ code: 'chaptersOnly', file: 'example_user' }]);
  });

  test('no such account, a busy service, an answer that is not AniList’s, a name that is not one', async () => {
    assert.equal(await codeOf(anilist.fetchRemote(ctx('nobody'))), 'P519');
    assert.equal(await codeOf(anilist.fetchRemote(ctx('busy'))), 'P520');
    assert.equal(await codeOf(anilist.fetchRemote(ctx('proxied'))), 'P516');
    const before = fake.requests.length;
    assert.equal(await codeOf(anilist.fetchRemote(ctx('not a name!'))), 'P519');
    assert.equal(fake.requests.length, before, 'nothing is asked for a name AniList cannot have');
  });
});

describe('matched to the library and applied', () => {
  let server;
  let token;
  let ids;
  let db;
  let admin;
  let fake;

  const run = async (bundle, { write = false } = {}) => {
    const plan = await buildPlan(db, admin, normalizeBundle(bundle));
    if (!write) return { plan, counts: await reconcile(db, admin, 'test', plan), lists: planLists(plan) };
    const { counts, writes } = await reconcile(db, admin, 'test', plan, { write: true, libraryNames: Object.fromEntries(plan.libraries.map((l) => [l.key, l.name])) });
    await db.run('BEGIN');
    for (const [sql, params] of writes) await db.run(sql, params);
    await db.run('COMMIT');
    return { plan, counts };
  };
  const added = (counts) => Object.fromEntries(Object.entries(counts).filter(([, c]) => c.add).map(([k, c]) => [k, c.add]));
  const watchedIn = (plan, key) => plan.videos.find((v) => v.key === key).targets.filter((t) => t.watched).map((t) => t.itemId);

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    fake = await fakeAniList();
    const ep = (key, series, volume, extra = {}) => ({ key, title: `Episode ${key}`, series, volume, media_type: 'anime', format: 'mkv', duration: 1440, ...extra });
    ({ ids } = await insertRows(server.dataDir, {
      library: { type: 'movies' },
      items: [
        ep('fr101', 'Frieren', 1.001, { anilist_id: '154587', mal_id: '52991', release_date: '2023-09-29' }),
        ep('fr102', 'Frieren', 1.002, { anilist_id: '154587', mal_id: '52991' }),
        ep('fr103', 'Frieren', 1.003, { anilist_id: '154587', mal_id: '52991' }),
        ep('fr104', 'Frieren', 1.004, { anilist_id: '154587', mal_id: '52991' }),
        ep('snk101', 'Shingeki no Kyojin', 1.001, { release_date: '2013-04-07' }),
        ep('snk102', 'Shingeki no Kyojin', 1.002),
        ep('snk103', 'Shingeki no Kyojin', 1.003),
        ep('snk201', 'Shingeki no Kyojin', 2.001, { release_date: '2017-04-01' }),
        ep('snk202', 'Shingeki no Kyojin', 2.002),
        ep('snk203', 'Shingeki no Kyojin', 2.003),
        { key: 'yourname', title: 'Kimi no Na wa.', media_type: 'anime', format: 'mkv', release_date: '2016-08-26', duration: 6400 }
      ]
    }));
    const { ids: books } = await insertRows(server.dataDir, {
      library: { type: 'books', path: '/tmp/rows-books' },
      items: [
        { key: 'berserk1', title: 'Berserk, Vol. 1', series: 'Berserk', volume: 1, media_type: 'manga', format: 'cbz', total_pages: 220 },
        { key: 'berserk2', title: 'Berserk, Vol. 2', series: 'Berserk', volume: 2, media_type: 'manga', format: 'cbz', total_pages: 220 },
        { key: 'berserk3', title: 'Berserk, Vol. 3', series: 'Berserk', volume: 3, media_type: 'manga', format: 'cbz', total_pages: 220 },
        { key: 'overlord1', title: 'Overlord, Vol. 1', series: 'Overlord', volume: 1, media_type: 'book', format: 'epub' },
        { key: 'overlord2', title: 'Overlord, Vol. 2', series: 'Overlord', volume: 2, media_type: 'book', format: 'epub' }
      ]
    });
    Object.assign(ids, books);
    db = await openDb(server.dataDir);
    admin = await db.get("SELECT id, role, kids_mode, max_age_rating, allow_unrated FROM users WHERE username = 'admin'");
  });
  after(async () => {
    await db?.close();
    await new Promise((resolve) => fake.server.close(resolve));
    await server.stop();
  });

  test('MyAnimeList: episodes counted from the start, a later season by number, a film, volumes read', async () => {
    const { bundle } = await readUploads('myanimelist', MAL_UPLOADS);
    const { plan, counts, lists } = await run(bundle);
    assert.deepEqual(watchedIn(plan, 'mal:anime:52991'), [ids.fr101, ids.fr102], 'by its MyAnimeList id');
    assert.deepEqual(watchedIn(plan, 'mal:anime:16498'), [ids.snk101, ids.snk102, ids.snk103], 'by title; only its own three episodes');
    assert.deepEqual(watchedIn(plan, 'mal:anime:25777'), [ids.snk201]);
    assert.deepEqual(watchedIn(plan, 'mal:anime:32281'), [ids.yourname]);
    assert.deepEqual(counts.watched, { add: 7, already: 0, kept: 0, missing: 1 }, 'the dropped show is not here');
    assert.deepEqual(counts.plays, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 4, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(counts.finished, { add: 2, already: 0, kept: 0, missing: 0 }, 'Berserk volumes 1 and 2');
    assert.equal(counts.watchlist.add, 1);
    assert.deepEqual(lists.unmatched.map((u) => u.title).sort(), ['Example Dropped Show', 'Example Paused Show', 'One Piece', 'Vagabond']);
  });

  test('MyAnimeList through the import card: applied once, then again adds nothing', async () => {
    const plan = async () => {
      const form = new FormData();
      form.append('source', 'myanimelist');
      for (const u of MAL_UPLOADS) form.append('files', new Blob([u.buffer]), u.originalname);
      const res = await fetch(`${server.baseUrl}/api/import/plan`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
      return { status: res.status, body: await res.json() };
    };
    const preview = await plan();
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual(preview.body.files.map((f) => f.kind), ['animeList', 'mangaList']);
    const done = await call(server.baseUrl, token, 'POST', `/import/runs/${preview.body.runId}/apply`, {});
    assert.equal(done.status, 200, JSON.stringify(done.body));

    const finished = await db.all('SELECT item_id FROM user_progress WHERE user_id = ? AND is_finished = 1', [admin.id]);
    assert.deepEqual(finished.map((r) => r.item_id).sort(), [ids.fr101, ids.fr102, ids.snk101, ids.snk102, ids.snk103, ids.snk201, ids.yourname, ids.berserk1, ids.berserk2].sort());
    const plays = await db.all('SELECT item_id, finished_at FROM play_finishes WHERE user_id = ? ORDER BY finished_at', [admin.id]);
    assert.deepEqual(plays, [{ item_id: ids.snk103, finished_at: '2014-01-02 12:00:00' }, { item_id: ids.yourname, finished_at: '2017-05-05 12:00:00' }]);
    const ratings = await db.all('SELECT item_id, rating FROM user_ratings WHERE user_id = ?', [admin.id]);
    assert.deepEqual(new Map(ratings.map((r) => [r.item_id, r.rating])), new Map([[ids.snk101, 4], [ids.yourname, 4.5], [ids.fr101, 5], [ids.berserk1, 5]]));

    const again = await plan();
    assert.deepEqual(added(again.body.counts), {});
  });

  test('AniList: an English title finds the show by its other title, custom lists become libraries', async () => {
    const bundle = await anilist.fetchRemote({ username: 'example_user', public: fake.publicStub, user: { id: admin.id, role: 'admin' }, maxRows: 200000 });
    const { plan, counts } = await run(bundle);
    assert.deepEqual(watchedIn(plan, 'anilist:154587'), [ids.fr101, ids.fr102, ids.fr103]);
    assert.deepEqual(watchedIn(plan, 'anilist:20958'), [ids.snk201, ids.snk202], 'Attack on Titan Season 2 is the second season of Shingeki no Kyojin');
    assert.deepEqual(watchedIn(plan, 'anilist:21519'), [ids.yourname], 'Your Name. by its romaji title');
    assert.equal(counts.toRead.add, 1, 'Overlord’s first volume');
    assert.equal(counts.libraries.add, 1);

    await run(bundle, { write: true });
    const list = await db.get("SELECT id FROM collections WHERE name = 'Comfort shows'");
    assert.ok(list);
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?', [admin.id, ids.berserk1])).rating, 5);
    assert.deepEqual(added((await run(bundle)).counts), {});
  });

  test('the import card refuses a name AniList cannot have before asking AniList', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/import/plan', { source: 'anilist', username: 'not a name!' });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'P519');
  });
});
