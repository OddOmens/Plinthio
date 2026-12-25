import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import zlib from 'zlib';
import AdmZip from 'adm-zip';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, freePort } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';

// What every import source builds on: finding the sources, reading uploads safely, reaching
// other servers under the rules, and the engine's films, shows and anime. The modules are
// loaded after DATA_DIR points at a scratch folder, since the SQLite helper copies uploads
// into the data folder's cache.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-base-'));
process.env.DATA_DIR = scratch;
const files = await import('../src/services/import/sources/_files.js');
const remote = await import('../src/services/import/sources/_remote.js');
const { SOURCES, sourceList, readUploads } = await import('../src/services/import/index.js');
const { normalizeBundle, starsFrom, progressPercent, matcher, bookImportKey } = await import('../src/services/import/model.js');
const { buildPlan, planLists } = await import('../src/services/import/plan.js');
const { reconcile } = await import('../src/services/import/reconcile.js');

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

describe('sources', () => {
  test('every module in sources/ is one, except the helpers', () => {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/services/import/sources');
    const expected = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('_')).map((f) => f.slice(0, -3)).sort();
    assert.deepEqual(Object.keys(SOURCES).sort(), expected);
    const bookorbit = sourceList().find((s) => s.id === 'bookorbit');
    assert.deepEqual(bookorbit, { id: 'bookorbit', group: 'reading', ns: 'importReading', input: ['files'], accept: ['.json', '.csv', '.md'], maxFiles: 6, maxFileBytes: 16 * 1024 * 1024, auth: [] });
  });

  test('scores on any scale become half stars', () => {
    assert.equal(starsFrom(7, 10), 3.5);
    assert.equal(starsFrom(8, 10), 4);
    assert.equal(starsFrom(85, 100), 4.5);
    assert.equal(starsFrom(1, 100), 0.5, 'the lowest score is still rated');
    assert.equal(starsFrom(3.5, 5), 3.5);
    assert.equal(starsFrom(0, 10), null, '0 means not rated');
    assert.equal(starsFrom('', 10), null);
    assert.equal(starsFrom(12, 10), 5);
  });

  test('a resume point is a share of this copy, or the other app’s percent when its length isn’t known', () => {
    assert.equal(progressPercent({ media_type: 'movie', duration: 2000 }, { seconds: 500, percent: 10 }), 25);
    assert.equal(progressPercent({ media_type: 'movie', duration: 0 }, { seconds: 500, percent: 10 }), 10);
    assert.equal(progressPercent({ media_type: 'show', duration: 0 }, { seconds: 500, percent: null }), null);
  });

  test('a bundle keeps what is valid and fills what a source leaves out', () => {
    const bundle = normalizeBundle({
      videos: [
        { type: 'movie', title: 'Heat', year: '1995', ids: { tmdb: '949', imdb: 'TT0113277', tvdb: 'x' }, rating: 4.3, watches: ['2024-02-30', '2024-03-01', '2024-03-01T21:00:00Z'] },
        { type: 'podcast', title: 'Not a video' },
        { type: 'show', title: '' }
      ],
      titles: [{ title: 'Dune', rating: 9, finishes: ['2025-01-02', 'soon'], highlights: [{ text: 'Fear is the mind-killer.', color: '#FF00FF' }, { text: 'I must not fear.', color: 'blue' }] }]
    });
    assert.equal(bundle.videos.length, 1);
    assert.deepEqual(bundle.videos[0].ids, { tmdb: '949', imdb: 'tt0113277', tvdb: null, anilist: null, mal: null });
    assert.equal(bundle.videos[0].year, 1995);
    assert.equal(bundle.videos[0].rating, 4.5);
    assert.deepEqual(bundle.videos[0].watches, ['2024-03-01', '2024-03-01T21:00:00.000Z']);
    assert.equal(bundle.titles[0].rating, 5, 'a source gives stars; out of range is clamped');
    assert.deepEqual(bundle.titles[0].finishes, ['2025-01-02']);
    assert.deepEqual(bundle.titles[0].highlights.map((h) => h.color), ['yellow', 'blue'], 'a colour the reader has no name for is yellow');
    assert.deepEqual(bundle.libraries, []);
  });

  test('reading time keeps one valid entry per hour, at most an hour long', () => {
    const [t] = normalizeBundle({ titles: [{ title: 'Dune', readingTime: [
      { hour: '2025-01-02 21:00:00', seconds: 900, pages: 12 },
      { hour: '2025-01-02 21:00:00', seconds: 60 },
      { hour: '2025-01-02 21:30:00', seconds: 60 },
      { hour: '2025-02-30 08:00:00', seconds: 60 },
      { hour: '2025-01-03 07:00:00', seconds: 0 },
      { hour: '2025-01-01 23:00:00', seconds: 5000, pages: -1 }
    ] }] }).titles;
    assert.deepEqual(t.readingTime, [
      { hour: '2025-01-01 23:00:00', seconds: 3600, pages: 0 },
      { hour: '2025-01-02 21:00:00', seconds: 900, pages: 12 }
    ]);
  });

  test('titles in any script match by title and author, and keep keys of their own', () => {
    const items = [
      { id: 'a', title: '鋼の錬金術師', author: '荒川弘' },
      { id: 'b', title: '進撃の巨人', author: '諫山創' },
      { id: 'c', title: 'Мастер и Маргарита', author: 'Михаил Булгаков' }
    ];
    const find = matcher(items);
    assert.deepEqual(find({ title: '進撃の巨人', author: '諫山創' }).map((i) => i.id), ['b']);
    assert.deepEqual(find({ title: 'Мастер и Маргарита', author: 'Михаил Булгаков' }).map((i) => i.id), ['c']);
    assert.deepEqual(find({ title: '進撃の巨人：特別編', author: '諫山創' }).map((i) => i.id), ['b'], 'cut before a full-width colon');
    assert.deepEqual(find({ title: 'ワンピース', author: '尾田栄一郎' }), []);
    assert.notEqual(bookImportKey({ title: '鋼の錬金術師' }), bookImportKey({ title: '進撃の巨人' }));
    assert.equal(bookImportKey({ title: 'Akira', series: 'Akira', volume: 1 }), bookImportKey({ title: 'Akira' }));
    assert.notEqual(bookImportKey({ title: 'Akira, Vol. 2', series: 'Akira', volume: 2 }), bookImportKey({ title: 'Akira, Vol. 3', series: 'Akira', volume: 3 }));
  });
});

describe('reading uploads', () => {
  test('a ZIP is read in memory, with caps on entries and on what they unpack to', () => {
    const zip = new AdmZip();
    zip.addFile('export/watched.csv', Buffer.from('Date,Name,Year\n2024-01-01,Heat,1995\n'));
    zip.addFile('export/big.bin', Buffer.alloc(2 * 1024 * 1024));
    zip.addFile('__MACOSX/export/._watched.csv', Buffer.from('fork'));
    const buffer = zip.toBuffer();
    assert.ok(files.isZip(buffer));
    assert.deepEqual(files.unzip(buffer).map((e) => [e.name, e.data.length]).sort(), [['export/big.bin', 2 * 1024 * 1024], ['export/watched.csv', 36]]);
    assert.deepEqual(files.unzip(buffer, { want: (n) => n.endsWith('.csv') }).map((e) => e.name), ['export/watched.csv']);
    const tooBig = (e) => e.plinthioCode === 'P518' && e.file === 'x.zip';
    assert.throws(() => files.unzip(buffer, { maxEntryBytes: 1024 * 1024, file: 'x.zip' }), tooBig);
    assert.throws(() => files.unzip(buffer, { maxTotalBytes: 1024 * 1024, file: 'x.zip' }), tooBig);
    assert.throws(() => files.unzip(buffer, { maxEntries: 2, file: 'x.zip' }), tooBig);
    assert.throws(() => files.unzip(Buffer.from('PK\x03\x04 not really'), { file: 'x.zip' }), (e) => e.plinthioCode === 'P511');
  });

  test('a ZIP entry that climbs out of the archive is left out', () => {
    // adm-zip cleans names it writes, so the name is patched into the finished archive.
    const zip = new AdmZip();
    zip.addFile('aa/evil.txt', Buffer.from('x'));
    zip.addFile('ok.txt', Buffer.from('y'));
    const buffer = Buffer.from(zip.toBuffer().toString('latin1').replaceAll('aa/evil.txt', '../evil.txt'), 'latin1');
    assert.deepEqual(files.unzip(buffer).map((e) => e.name), ['ok.txt']);
  });

  test('gzip has a cap too', () => {
    const packed = zlib.gzipSync(Buffer.alloc(5 * 1024 * 1024));
    assert.ok(files.isGzip(packed));
    assert.throws(() => files.gunzip(packed, { maxBytes: 1024 * 1024, file: 'list.xml.gz' }), (e) => e.plinthioCode === 'P518' && e.file === 'list.xml.gz');
    assert.equal(files.gunzip(zlib.gzipSync(Buffer.from('<x/>'))).toString(), '<x/>');
  });

  test('an uploaded SQLite file is read from a private copy that is removed afterwards', async () => {
    const dbPath = path.join(scratch, 'device.sqlite');
    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec("PRAGMA journal_mode = WAL; CREATE TABLE content (Title TEXT, ReadStatus INTEGER); INSERT INTO content VALUES ('Dune', 2), ('Emma', 0);");
    await db.close();
    const buffer = fs.readFileSync(dbPath);

    const rows = await files.withSqlite(buffer, async (upload) => {
      assert.ok((await upload.tables()).has('content'));
      assert.ok((await upload.columns('content')).has('readstatus'));
      return upload.all('SELECT Title FROM content WHERE ReadStatus = ?', [2]);
    }, { file: 'KoboReader.sqlite' });
    assert.deepEqual(rows, [{ Title: 'Dune' }]);
    await assert.rejects(files.withSqlite(buffer, (upload) => upload.all('INSERT INTO content VALUES (?, ?)', ['X', 1]), { file: 'k.sqlite' }), (e) => e.plinthioCode === 'P511');
    await assert.rejects(files.withSqlite(buffer, (upload) => upload.get("WITH n AS (SELECT 1) DELETE FROM content"), { file: 'k.sqlite' }), (e) => e.plinthioCode === 'P511');
    await assert.rejects(files.withSqlite(buffer, (upload) => upload.all('PRAGMA journal_mode = DELETE'), { file: 'k.sqlite' }), (e) => e.plinthioCode === 'P511');
    // A query that runs on and on is stopped.
    await assert.rejects(files.withSqlite(buffer, (upload) => upload.all('WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT COUNT(*) FROM c'), { timeoutMs: 200 }), (e) => e.plinthioCode === 'P512');
    // Rows are counted across every query on the file, and stop the reading past the budget.
    await assert.rejects(files.withSqlite(buffer, async (upload) => {
      assert.equal((await upload.all('SELECT Title FROM content')).length, 2);
      return upload.all('WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 100000) SELECT x FROM c');
    }, { file: 'k.sqlite', maxFileRows: 1000 }), (e) => e.plinthioCode === 'P512' && e.file === 'k.sqlite');
    await assert.rejects(files.withSqlite(Buffer.from('not a database'.padEnd(200)), () => null, { file: 'x.sqlite' }), (e) => e.plinthioCode === 'P511' && e.file === 'x.sqlite');
    assert.deepEqual(fs.readdirSync(path.join(scratch, 'cache', 'import')), [], 'no copy is left behind');

    // A source reading such a file answers later; the upload waits for it.
    SOURCES.device = {
      id: 'device',
      maxFileBytes: 128 * 1024 * 1024,
      readFile: (name, data) => files.withSqlite(data, async (upload) => ({ kind: 'books', rows: await upload.all('SELECT Title FROM content') }), { file: name }),
      toBundle: async (read) => ({ titles: read.flatMap((f) => f.rows.map((r) => ({ title: r.Title, status: 'read' }))) })
    };
    try {
      const { files: read, bundle } = await readUploads('device', [{ originalname: 'KoboReader.sqlite', buffer }]);
      assert.deepEqual(read, [{ name: 'KoboReader.sqlite', kind: 'books', rows: 2 }]);
      assert.deepEqual(bundle.titles.map((t) => t.title), ['Dune', 'Emma']);
    } finally {
      delete SOURCES.device;
    }
  });

  test('CSV and XML helpers', () => {
    const csv = files.readCsv(Buffer.from('﻿Const,Your Rating,Date Rated\ntt0133093,9,2024-01-01\n\n'));
    assert.deepEqual(csv.records, [{ const: 'tt0133093', yourrating: '9', daterated: '2024-01-01' }]);
    assert.throws(() => files.readCsv('a\n1\n2\n3', { maxRows: 2, file: 'r.csv' }), (e) => e.plinthioCode === 'P512' && e.file === 'r.csv');
    const xml = files.readXml('<?xml version="1.0"?><myanimelist><anime><series_title><![CDATA[Frieren & Co]]></series_title><my_score>9</my_score></anime></myanimelist>');
    const anime = files.xmlChildren(files.xmlChild(xml, 'myanimelist'), 'anime');
    assert.equal(files.xmlText(anime[0], 'series_title'), 'Frieren & Co');
    assert.throws(() => files.readXml('<a><b></a>', { file: 'l.xml' }), (e) => e.plinthioCode === 'P511' && e.file === 'l.xml');
    assert.throws(() => files.readXml('<a><b/><b/><b/></a>', { maxNodes: 2 }), (e) => e.plinthioCode === 'P512');
    // An entity the document defines is never expanded.
    assert.throws(() => files.readXml('<!DOCTYPE a [<!ENTITY x "boom">]><a>&x;</a>'), (e) => e.plinthioCode === 'P511');
  });
});

describe('reaching another server', () => {
  let upstream;
  let base;
  const user = { id: 'u1', role: 'user' };
  const admin = { id: 'a1', role: 'admin' };
  const settings = (hosts = []) => ({ get: async () => ({ value: JSON.stringify(hosts) }) });

  before(async () => {
    upstream = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(body); };
      if (url.pathname === '/info') return send(200, JSON.stringify({ name: 'Other', key: req.headers['x-api-key'] || null, agent: req.headers['user-agent'] }));
      if (url.pathname === '/locked') return send(401, '{}');
      if (url.pathname === '/busy') return send(429, '{}');
      if (url.pathname === '/page') return send(200, '<html>login</html>', 'text/html');
      if (url.pathname === '/big') return send(200, JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) }));
      if (url.pathname === '/empties') return send(200, `[${'{},'.repeat(2000000)}{}]`);
      if (url.pathname === '/hop') { res.writeHead(302, { location: '/info' }); return res.end(); }
      if (url.pathname === '/away') { res.writeHead(302, { location: 'http://elsewhere.invalid/info' }); return res.end(); }
      return send(500, 'broken');
    });
    await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${upstream.address().port}`;
  });
  after(() => new Promise((resolve) => upstream.close(resolve)));

  test('a local address is for admins, and for hosts an admin approved', async () => {
    await assert.rejects(remote.openServer(settings(), user, base), (e) => e.plinthioCode === 'P517');
    const asAdmin = await remote.openServer(settings(), admin, base, { headers: { 'x-api-key': 'k-123' } });
    const info = await asAdmin.json('/info');
    assert.equal(info.key, 'k-123');
    assert.equal(info.agent, 'Plinthio-Import/1.0', 'a generic agent, nothing about the server or person');
    const approved = await remote.openServer(settings(['127.0.0.1']), user, `${base}/`);
    assert.equal((await approved.json('info')).name, 'Other');
    // Cloud metadata and link-local addresses: never, whoever asks.
    await assert.rejects(remote.openServer(settings(['169.254.169.254']), admin, 'http://169.254.169.254/latest'), (e) => e.plinthioCode === 'P517');
  });

  test('each failure has its own code, and none repeats the query (which can hold a key)', async () => {
    const server = await remote.openServer(settings(), admin, base);
    await assert.rejects(server.json('/locked'), (e) => e.plinthioCode === 'P515');
    await assert.rejects(server.json('/busy'), (e) => e.plinthioCode === 'P520');
    await assert.rejects(server.json('/page'), (e) => e.plinthioCode === 'P516');
    await assert.rejects(server.json('/big', { maxBytes: 1024 * 1024 }), (e) => e.plinthioCode === 'P516');
    await assert.rejects(server.json('/empties'), (e) => e.plinthioCode === 'P512', 'an answer of empty objects is refused before it is parsed');
    await assert.rejects(server.json('/away'), (e) => e.plinthioCode === 'P516', 'no redirect to another host');
    assert.equal((await server.json('/hop')).name, 'Other', 'a redirect on the same host is followed');
    assert.equal(await server.json('/nothing', { allow: [500] }), null);
    await assert.rejects(server.json('/err', { query: { api_key: 'SECRET-KEY' } }), (e) => {
      assert.equal(e.plinthioCode, 'P516');
      assert.ok(!String(e.cause?.message).includes('SECRET-KEY'), e.cause?.message);
      return true;
    });
    const closed = await freePort();
    const gone = await remote.openServer(settings(), admin, `http://127.0.0.1:${closed}`);
    await assert.rejects(gone.json('/info'), (e) => e.plinthioCode === 'P514');
  });

  test('approved hosts are kept as host names', () => {
    assert.equal(remote.hostEntry('http://jellyfin.lan:8096/web/'), 'jellyfin.lan');
    assert.equal(remote.hostEntry('10.0.0.5'), '10.0.0.5');
    assert.equal(remote.hostEntry('[fd00::1]:13378'), 'fd00::1');
    assert.equal(remote.hostEntry('not a host'), null);
  });
});

describe('importing films, shows and anime', () => {
  let server;
  let token;
  let ids;
  let db;
  let admin;

  const run = async (bundle, { write = false, as = admin } = {}) => {
    const plan = await buildPlan(db, as, normalizeBundle(bundle));
    if (!write) return { plan, counts: await reconcile(db, as, 'test', plan), lists: planLists(plan) };
    const { counts, writes } = await reconcile(db, as, 'test', plan, { write: true });
    await db.run('BEGIN');
    for (const [sql, params] of writes) await db.run(sql, params);
    await db.run('COMMIT');
    return { plan, counts };
  };
  const added = (counts) => Object.fromEntries(Object.entries(counts).filter(([, c]) => c.add).map(([k, c]) => [k, c.add]));

  const MOVIES = [
    { type: 'movie', key: 'm1', title: 'Heat', year: 1995, ids: { tmdb: '949' }, status: 'watched', watches: ['2024-03-01T21:00:00Z', '2025-06-10'], rating: 4 },
    // No ids: found by title and a year one off (release dates differ by country).
    { type: 'movie', key: 'm2', title: 'Amelie', year: 2002, position: { seconds: 1800, updatedAt: '2026-12-01T10:00:00Z' } },
    { type: 'movie', key: 'm3', title: 'Not Here', year: 2020, ids: { tmdb: '555' }, status: 'want' },
    { type: 'movie', key: 'm4', title: 'Heat', year: 1995, status: 'want' }
  ];
  const SHOWS = [
    { type: 'show', key: 'e1', title: 'The Expanse', ids: { tvdb: '280619' }, season: 1, episode: 2, watches: ['2023-01-10'] },
    { type: 'show', key: 'e2', title: 'The Expanse', ids: { tvdb: '280619' }, season: 1, episode: 3, position: { seconds: 600 }, status: 'watching' },
    { type: 'show', key: 's1', title: 'the expanse', rating: 4.5, status: 'want' },
    { type: 'anime', key: 'a1', title: 'Sousou no Frieren', altTitles: ['Frieren: Beyond Journey’s End'], ids: { anilist: '154587', mal: '52991' }, episodesWatched: 2, status: 'watching', watches: ['2024-01-05'] },
    // Found by its English title alone.
    { type: 'anime', key: 'a2', title: 'Kusuriya no Hitorigoto', altTitles: ['The Apothecary Diaries'], status: 'watched' },
    { type: 'show', key: 'e3', title: 'The Expanse', ids: { tvdb: '280619' }, season: 9, episode: 1, status: 'watched' }
  ];

  before(async () => {
    // What an import was reading when the server last stopped: another app's database.
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-test-'));
    fs.mkdirSync(path.join(dataDir, 'cache', 'import', 'db-left'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'cache', 'import', 'db-left', 'upload.sqlite'), 'accounts and tokens');
    server = await startTestServer({ dataDir });
    ({ token } = await setupAdmin(server.baseUrl));
    const show = (key, series, volume, extra = {}) => ({ key, title: `Episode ${key}`, series, volume, media_type: 'show', format: 'mkv', duration: 2700, ...extra });
    ({ ids } = await insertRows(server.dataDir, {
      library: { type: 'movies' },
      items: [
        { key: 'heat', title: 'Heat', media_type: 'movie', format: 'mkv', tmdb_id: '949', release_date: '1995-12-15', duration: 10200 },
        { key: 'heat-4k', title: 'Heat', media_type: 'movie', format: 'mkv', tmdb_id: '949', release_date: '1995-12-15', duration: 10200 },
        { key: 'amelie', title: 'Amélie', media_type: 'movie', format: 'mp4', release_date: '2001-04-25', duration: 7300 },
        show('ex101', 'The Expanse', 1.001, { tvdb_id: '280619', tmdb_id: '63639', release_date: '2015-12-14' }),
        show('ex102', 'The Expanse', 1.002, { tvdb_id: '280619', tmdb_id: '63639' }),
        show('ex103', 'The Expanse', 1.003, { tvdb_id: '280619', tmdb_id: '63639' }),
        show('ex201', 'The Expanse', 2.001, { tvdb_id: '280619', tmdb_id: '63639' }),
        show('fr01', 'Frieren', 1.001, { media_type: 'anime', anilist_id: '154587' }),
        show('fr02', 'Frieren', 1.002, { media_type: 'anime', anilist_id: '154587' }),
        show('fr03', 'Frieren', 1.003, { media_type: 'anime', anilist_id: '154587' }),
        show('ap01', 'The Apothecary Diaries', 1.001, { media_type: 'anime' }),
        show('ap02', 'The Apothecary Diaries', 1.002, { media_type: 'anime' })
      ]
    }));
    db = await openDb(server.dataDir);
    admin = await db.get("SELECT id, role, kids_mode, max_age_rating, allow_unrated FROM users WHERE username = 'admin'");
  });
  after(async () => {
    await db?.close();
    await server.stop();
  });

  test('copies an import left behind when the server stopped are removed as it starts', () => {
    assert.equal(fs.existsSync(path.join(server.dataDir, 'cache', 'import')), false);
  });

  test('films match by id (every copy) or by title and year; a watchlist keeps what is not here', async () => {
    const { plan, counts, lists } = await run({ videos: MOVIES });
    const heat = plan.videos.find((v) => v.key === 'm1');
    assert.deepEqual(heat.targets.map((t) => t.itemId).sort(), [ids.heat, ids['heat-4k']].sort());
    assert.deepEqual(counts.watched, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.plays, { add: 4, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.resume, { add: 1, already: 0, kept: 0, missing: 0 }, 'Amélie, by its title a year off');
    assert.deepEqual(counts.watchlist, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(lists.unmatched, [], 'a title only on the watchlist is not missing');
  });

  test('episodes by show id and number, a tracker’s count of episodes, and a show’s rating on its first episode', async () => {
    const { counts, plan, lists } = await run({ videos: SHOWS });
    const targets = (key) => plan.videos.find((v) => v.key === key).targets;
    assert.deepEqual(targets('e1').map((t) => t.itemId), [ids.ex102]);
    assert.deepEqual(targets('a1').filter((t) => t.watched).map((t) => t.itemId), [ids.fr01, ids.fr02]);
    assert.deepEqual(targets('a1').find((t) => t.itemId === ids.fr02).watches, ['2024-01-05'], 'the date goes on the last episode watched');
    assert.deepEqual(targets('s1').map((t) => [t.itemId, t.rating]), [[ids.ex101, 4.5]]);
    assert.deepEqual(targets('a2').map((t) => t.itemId), [ids.ap01, ids.ap02]);
    assert.deepEqual(counts.watched, { add: 5, already: 0, kept: 0, missing: 1 }, 'S1E2, two of Frieren, both Apothecary; season 9 isn’t here');
    assert.deepEqual(counts.resume, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(lists.unmatched, [{ title: 'The Expanse', year: null, reason: 'noEpisode' }]);
  });

  test('applied once, then again adds nothing; the watchlist links the show by its TMDB id', async () => {
    const all = { videos: [...MOVIES, ...SHOWS] };
    await run(all, { write: true });
    const again = await run(all);
    assert.deepEqual(added(again.counts), {});
    assert.equal(again.counts.plays.already, 6);

    const finishes = await db.all('SELECT item_id, finished_at, estimated FROM play_finishes WHERE item_id = ? ORDER BY finished_at', [ids.heat]);
    assert.deepEqual(finishes, [{ item_id: ids.heat, finished_at: '2024-03-01 21:00:00', estimated: 1 }, { item_id: ids.heat, finished_at: '2025-06-10 12:00:00', estimated: 1 }]);
    const resume = await db.get('SELECT "current_time", duration, progress_percent, is_finished FROM user_progress WHERE item_id = ?', [ids.ex103]);
    assert.deepEqual(resume, { current_time: 600, duration: 2700, progress_percent: 22.22, is_finished: 0 });
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE item_id = ?', [ids['heat-4k']])).rating, 4);
    const list = await db.get("SELECT id, type, category FROM collections WHERE name = 'Watchlist'");
    assert.deepEqual({ type: list.type, category: list.category }, { type: 'collection', category: null });
    assert.deepEqual(await db.all('SELECT item_id FROM collection_items WHERE collection_id = ?', [list.id]), [{ item_id: ids.heat }]);
    const outside = await db.all('SELECT media_type, source, external_id, title FROM list_external_entries WHERE collection_id = ? ORDER BY title', [list.id]);
    assert.deepEqual(outside, [
      { media_type: 'movie', source: 'tmdb', external_id: '555', title: 'Not Here' },
      { media_type: 'show', source: 'tmdb', external_id: '63639', title: 'the expanse' }
    ]);
    // The web app, iOS and TV read the same rows the players write.
    const item = await call(server.baseUrl, token, 'GET', `/items/${ids.ex102}`);
    assert.equal(item.body.item.is_finished, 1);
  });

  test('a resume point further along here, or a rating given here, is kept', async () => {
    await db.run('UPDATE user_progress SET "current_time" = 1200, progress_percent = 44 WHERE item_id = ?', [ids.ex103]);
    await db.run('UPDATE user_ratings SET rating = 2 WHERE item_id = ?', [ids.heat]);
    const { counts } = await run({ videos: [SHOWS[1], { ...MOVIES[0], watches: [] }] });
    assert.deepEqual(counts.resume, { add: 0, already: 0, kept: 1, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 0, already: 1, kept: 1, missing: 0 });
  });

  test('a show hidden from this person, or above their limit, has no match', async () => {
    await call(server.baseUrl, token, 'POST', '/users', { username: 'viewer', password: 'viewer-password-1' });
    const viewer = await db.get("SELECT id, role, kids_mode, max_age_rating, allow_unrated FROM users WHERE username = 'viewer'");
    await db.run("INSERT INTO user_hidden_rules (user_id, library_id, kind, value) VALUES (?, '', 'series', 'The Expanse')", [viewer.id]);
    await db.run("UPDATE items SET age_rating = 'Mature' WHERE id = ?", [ids.amelie]);
    const { counts, lists } = await run({ videos: [SHOWS[0], MOVIES[1]] }, { as: { ...viewer, max_age_rating: 'Teen' } });
    assert.equal(counts.watched.missing + counts.plays.missing, 2);
    assert.equal(counts.resume.missing, 1);
    assert.deepEqual(lists.unmatched.map((u) => u.title).sort(), ['Amelie', 'The Expanse']);
  });

  test('books: a series counted in volumes, audiobook seconds and bookmarks', async () => {
    const { ids: books } = await insertRows(server.dataDir, {
      items: [
        { key: 'v1', title: 'Frieren, Vol. 1', series: 'Frieren', volume: 1, media_type: 'manga', format: 'cbz', total_pages: 180 },
        { key: 'v2', title: 'Frieren, Vol. 2', series: 'Frieren', volume: 2, media_type: 'manga', format: 'cbz', total_pages: 180 },
        { key: 'v3', title: 'Frieren, Vol. 3', series: 'Frieren', volume: 3, media_type: 'manga', format: 'cbz', total_pages: 180 },
        { key: 'mist', title: 'Mistborn', author: 'Brandon Sanderson', media_type: 'audiobook', format: 'm4b', duration: 36000, path: '/media/audiobooks/Brandon Sanderson/Mistborn/Mistborn.m4b' }
      ]
    });
    const bundle = {
      titles: [
        { key: 'mal:1', title: 'Frieren', series: 'Frieren', mediaType: 'manga', volumesRead: 2, rating: 4.5 },
        { key: 'abs:1', title: 'Mistborn (Unabridged)', path: '/audiobooks/Mistborn/Mistborn.m4b', progress: { seconds: 9000, updatedAt: '2026-11-01T08:00:00Z' }, bookmarks: [{ seconds: 120, title: 'Ash falls' }, { seconds: 120.4, title: 'Same place' }] }
      ]
    };
    const { counts } = await run(bundle, { write: true });
    assert.equal(counts.finished.add, 2);
    assert.equal(counts.bookmarks.add, 1, 'the same second is one bookmark');
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE item_id = ?', [books.v1])).rating, 4.5);
    assert.deepEqual(await db.get('SELECT "current_time", progress_percent FROM user_progress WHERE item_id = ?', [books.mist]), { current_time: 9000, progress_percent: 25 });
    assert.deepEqual(await db.get('SELECT type, position, title FROM bookmarks WHERE item_id = ?', [books.mist]), { type: 'audiobook', position: 120, title: 'Ash falls' });
    assert.deepEqual(added((await run(bundle)).counts), {});
  });

  test('a server import asks for an address, and a files app refuses one', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/import/plan', { source: 'bookorbit', server: { url: 'http://192.168.1.5', apiKey: 'k' } });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'P001');
  });

  test('an AniList pick keeps its AniList and MyAnimeList ids on the whole series', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/metadata/apply-series', {
      applyToIds: [ids.ap01, ids.ap02], source: 'anilist', externalId: '161645', malId: '54492', description: 'A palace apothecary solves mysteries.'
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const rows = await db.all('SELECT anilist_id, mal_id FROM items WHERE id IN (?, ?)', [ids.ap01, ids.ap02]);
    assert.deepEqual(rows, [{ anilist_id: '161645', mal_id: '54492' }, { anilist_id: '161645', mal_id: '54492' }]);
    // Now found by the id alone, whatever the title says.
    const { plan } = await run({ videos: [{ type: 'anime', key: 'x', title: 'Something Else Entirely', ids: { mal: '54492' }, status: 'watched' }] });
    assert.equal(plan.videos[0].targets.length, 2);
  });

  test('admins choose the servers everyone may import from', async () => {
    const saved = await call(server.baseUrl, token, 'PUT', '/settings/import-servers', { hosts: ['http://jellyfin.lan:8096', '10.0.0.5', '', 'jellyfin.lan'] });
    assert.deepEqual(saved.body, { hosts: ['jellyfin.lan', '10.0.0.5'] });
    assert.deepEqual((await call(server.baseUrl, token, 'GET', '/settings/import-servers')).body, { hosts: ['jellyfin.lan', '10.0.0.5'] });
    assert.equal((await call(server.baseUrl, token, 'PUT', '/settings/import-servers', { hosts: ['not a host'] })).body.code, 'P001');
    const login = await call(server.baseUrl, null, 'POST', '/auth/login', { username: 'viewer', password: 'viewer-password-1' });
    assert.equal((await call(server.baseUrl, login.body.token, 'GET', '/settings/import-servers')).status, 403);
  });
});
