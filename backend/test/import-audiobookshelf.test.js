import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import AdmZip from 'adm-zip';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';

// The fake server answers like Audiobookshelf's documented API (fixtures/import/audiobookshelf),
// and the backup is built here with the tables a 2.x backup's database has. None of it is
// anyone's real data.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-abs-'));
process.env.DATA_DIR = scratch;
const { default: abs } = await import('../src/services/import/sources/audiobookshelf.js');
const { openServer } = await import('../src/services/import/sources/_remote.js');
const { sourceList, readUploads } = await import('../src/services/import/index.js');
const { normalizeBundle } = await import('../src/services/import/model.js');
const { buildPlan } = await import('../src/services/import/plan.js');
const { reconcile } = await import('../src/services/import/reconcile.js');

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import/audiobookshelf');
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
const KEY = 'abs-key-123';
const ACCESS = 'jwt-access-456';
const admin = { id: 'a1', role: 'admin' };
const settings = { get: async () => ({ value: '[]' }) };

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

// /abs is a current server, /old one without the batch endpoint, /web a page that isn't one.
function fakeServer() {
  const items = fixture('items.json');
  const seen = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const [, prefix, ...rest] = url.pathname.split('/');
    const route = `/${rest.join('/')}`;
    seen.push(`${req.method} ${url.pathname}`);
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (prefix === 'web') return send(200, '<html><body>Sign in</body></html>', 'text/html');
      if (route === '/login' && req.method === 'POST') {
        const body = JSON.parse(raw || '{}');
        if (body.username !== 'reader' || body.password !== 'listen-pass') return send(401, 'Unauthorized', 'text/plain');
        const user = { id: 'usr_reader', username: 'reader', token: 'legacy' };
        if (req.headers['x-return-tokens'] === 'true') Object.assign(user, { accessToken: ACCESS, refreshToken: 'refresh-1' });
        return send(200, { user, userDefaultLibraryId: 'lib_books' });
      }
      if (route === '/logout' && req.method === 'POST') {
        seen.push(`signed out ${req.headers.authorization} ${req.headers['x-refresh-token']}`);
        return send(200, {});
      }
      if (![`Bearer ${KEY}`, `Bearer ${ACCESS}`].includes(req.headers.authorization)) return send(401, 'Unauthorized', 'text/plain');
      if (route === '/api/me') return send(200, fixture('me.json'));
      if (route === '/api/collections') return send(200, fixture('collections.json'));
      if (route === '/api/playlists') return send(200, fixture('playlists.json'));
      if (route === '/api/items/batch/get' && req.method === 'POST') {
        if (prefix === 'old') return send(404, 'Not Found', 'text/plain');
        const { libraryItemIds } = JSON.parse(raw);
        return send(200, { libraryItems: items.filter((i) => libraryItemIds.includes(i.id)) });
      }
      if (route.startsWith('/api/items/')) {
        const item = items.find((i) => i.id === decodeURIComponent(route.slice('/api/items/'.length)));
        return item ? send(200, item) : send(404, 'Not Found', 'text/plain');
      }
      if (route === '/api/me/listening-sessions') {
        const sessions = fixture('sessions.json');
        const page = Number(url.searchParams.get('page') || 0);
        return send(200, { total: sessions.length, numPages: 1, page, itemsPerPage: Number(url.searchParams.get('itemsPerPage')), sessions: page ? [] : sessions });
      }
      return send(404, 'Not Found', 'text/plain');
    });
  });
  return { server, seen };
}

// A backup's database: the tables and columns the importer reads, as a 2.x server has them.
async function backupDatabase(file, { users = [['usr_reader', 'reader']], progressFor = 'usr_reader' } = {}) {
  const db = await open({ filename: file, driver: sqlite3.Database });
  await db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, pash TEXT, type TEXT, token TEXT, bookmarks JSON, createdAt DATETIME, updatedAt DATETIME);
    CREATE TABLE libraryItems (id TEXT PRIMARY KEY, path TEXT, mediaId TEXT, mediaType TEXT, isFile BOOLEAN, title TEXT, libraryId TEXT);
    CREATE TABLE books (id TEXT PRIMARY KEY, title TEXT, subtitle TEXT, isbn TEXT, asin TEXT, duration FLOAT, audioFiles JSON, ebookFile JSON, chapters JSON);
    CREATE TABLE authors (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE bookAuthors (id TEXT PRIMARY KEY, bookId TEXT, authorId TEXT, createdAt DATETIME);
    CREATE TABLE series (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE bookSeries (id TEXT PRIMARY KEY, sequence TEXT, bookId TEXT, seriesId TEXT);
    CREATE TABLE podcasts (id TEXT PRIMARY KEY, title TEXT, author TEXT);
    CREATE TABLE podcastEpisodes (id TEXT PRIMARY KEY, podcastId TEXT, title TEXT, audioFile JSON);
    CREATE TABLE mediaProgresses (id TEXT PRIMARY KEY, mediaItemId TEXT, mediaItemType TEXT, duration FLOAT, currentTime FLOAT, isFinished BOOLEAN,
      hideFromContinueListening BOOLEAN, ebookLocation TEXT, ebookProgress FLOAT, finishedAt DATETIME, extraData JSON, createdAt DATETIME, updatedAt DATETIME, userId TEXT);
    CREATE TABLE collections (id TEXT PRIMARY KEY, name TEXT, libraryId TEXT);
    CREATE TABLE collectionBooks (id TEXT PRIMARY KEY, "order" INTEGER, bookId TEXT, collectionId TEXT);
    CREATE TABLE playlists (id TEXT PRIMARY KEY, name TEXT, userId TEXT, libraryId TEXT);
    CREATE TABLE playlistMediaItems (id TEXT PRIMARY KEY, mediaItemId TEXT, mediaItemType TEXT, "order" INTEGER, playlistId TEXT);
  `);
  for (const [id, username] of users) {
    const bookmarks = id === progressFor ? JSON.stringify([{ libraryItemId: 'li_wok', title: 'Highstorm', time: 3600, createdAt: 1762002000000 }]) : '[]';
    await db.run('INSERT INTO users (id, username, pash, type, token, bookmarks) VALUES (?, ?, ?, ?, ?, ?)', [id, username, 'not-a-hash', 'user', 'not-a-token', bookmarks]);
  }
  const audio = (p) => JSON.stringify([{ index: 1, metadata: { path: p } }]);
  await db.exec(`
    INSERT INTO libraryItems VALUES ('li_wok', '/audiobooks/Brandon Sanderson/The Way of Kings', 'bk_wok', 'book', 0, 'The Way of Kings', 'lib');
    INSERT INTO libraryItems VALUES ('li_phm', '/audiobooks/Andy Weir/Project Hail Mary', 'bk_phm', 'book', 0, 'Project Hail Mary', 'lib');
    INSERT INTO libraryItems VALUES ('li_sea', '/podcasts/Sea Stories', 'pod_sea', 'podcast', 0, 'Sea Stories', 'lib_p');
    INSERT INTO authors VALUES ('au_bs', 'Brandon Sanderson'), ('au_aw', 'Andy Weir');
    INSERT INTO bookAuthors VALUES ('ba1', 'bk_wok', 'au_bs', '2024-01-01 10:00:00.000 +00:00'), ('ba2', 'bk_phm', 'au_aw', '2024-01-01 10:00:00.000 +00:00');
    INSERT INTO series VALUES ('se_sa', 'The Stormlight Archive');
    INSERT INTO bookSeries VALUES ('bs1', '1', 'bk_wok', 'se_sa');
    INSERT INTO podcasts VALUES ('pod_sea', 'Sea Stories', 'Harbour Radio');
    INSERT INTO collections VALUES ('col_cosmere', 'Cosmere', 'lib');
    INSERT INTO collectionBooks VALUES ('cb1', 1, 'bk_wok', 'col_cosmere');
    INSERT INTO playlists VALUES ('pl_commute', 'Commute', '${progressFor}', 'lib');
    INSERT INTO playlistMediaItems VALUES ('pm1', 'ep_12', 'podcastEpisode', 1, 'pl_commute');
  `);
  await db.run("INSERT INTO books (id, title, isbn, duration, audioFiles, ebookFile) VALUES ('bk_wok', 'The Way of Kings', NULL, 160000, ?, ?)",
    [audio('/audiobooks/Brandon Sanderson/The Way of Kings/The Way of Kings - Part 1.m4b'), JSON.stringify({ metadata: { path: '/audiobooks/Brandon Sanderson/The Way of Kings/The Way of Kings.epub' } })]);
  await db.run("INSERT INTO books (id, title, isbn, duration, audioFiles, ebookFile) VALUES ('bk_phm', 'Project Hail Mary', '9780593135204', 58000, ?, NULL)", [audio('/audiobooks/Andy Weir/Project Hail Mary/phm.mp3')]);
  await db.run("INSERT INTO podcastEpisodes VALUES ('ep_12', 'pod_sea', 'Episode 12: Tides', ?)", [JSON.stringify({ metadata: { path: '/podcasts/Sea Stories/ep12.mp3' } })]);
  const progress = 'INSERT INTO mediaProgresses (id, mediaItemId, mediaItemType, duration, currentTime, isFinished, ebookProgress, finishedAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  await db.run(progress, ['mp1', 'bk_wok', 'book', 160000, 40000, 0, 0.3, null, '2025-12-01 12:00:00.000 +00:00', progressFor]);
  await db.run(progress, ['mp2', 'bk_phm', 'book', 58000, 58000, 1, 0, '2025-05-15 10:00:00.000 +00:00', '2025-05-15 10:00:00.000 +00:00', progressFor]);
  await db.run(progress, ['mp3', 'ep_12', 'podcastEpisode', 3000, 1200, 0, null, null, '2025-12-04 12:00:00.000 +00:00', progressFor]);
  await db.run(progress, ['mp4', 'bk_removed', 'book', 1000, 100, 0, null, null, '2025-12-04 12:00:00.000 +00:00', progressFor]);
  await db.close();
  return fs.readFileSync(file);
}

const backupZip = (database) => {
  const zip = new AdmZip();
  zip.addFile('details', Buffer.from('2.17.0\n'));
  zip.addFile('absdatabase.sqlite', database);
  zip.addFile('metadata-items/li_wok/cover.jpg', Buffer.from('not really a picture'));
  return zip.toBuffer();
};

const byKey = (bundle) => Object.fromEntries(bundle.titles.map((t) => [t.key, t]));

describe('Audiobookshelf', () => {
  let fake;
  let base;

  before(async () => {
    fake = fakeServer();
    await new Promise((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${fake.server.address().port}`;
  });
  after(() => new Promise((resolve) => fake.server.close(resolve)));

  const fetchWith = async (extra, prefix = 'abs') => abs.fetchRemote({ server: await openServer(settings, admin, `${base}/${prefix}`), maxRows: 1000, ...extra });

  test('is listed as a server, with its backup file as the other way in', () => {
    const listed = sourceList().find((s) => s.id === 'audiobookshelf');
    assert.deepEqual(listed, {
      id: 'audiobookshelf', group: 'servers', ns: 'importServers', input: ['server', 'files'],
      accept: ['.audiobookshelf', '.zip', '.sqlite'], maxFiles: 6, maxFileBytes: 128 * 1024 * 1024, auth: ['apiKey', 'password']
    });
  });

  test('from the server: progress, finishes, bookmarks, ebook progress, podcast episodes and lists', async () => {
    const bundle = await fetchWith({ apiKey: KEY });
    const t = byKey(bundle);
    assert.deepEqual(Object.keys(t).sort(), ['abs:li_dune', 'abs:li_elantris', 'abs:li_hobbit', 'abs:li_phm', 'abs:li_sea:ep_12', 'abs:li_wok', 'abs:li_wok:ebook']);

    const wok = t['abs:li_wok'];
    assert.equal(wok.mediaType, 'audiobook');
    assert.equal(wok.author, 'Brandon Sanderson');
    assert.equal(wok.path, '/audiobooks/Brandon Sanderson/The Way of Kings/The Way of Kings - Part 1.m4b', 'the first part, by its index');
    assert.deepEqual([wok.series, wok.volume], ['The Stormlight Archive', 1]);
    assert.equal(wok.status, 'reading');
    assert.deepEqual(wok.progress, { seconds: 40000, percent: 25, updatedAt: '2025-12-01T12:00:00.000Z' });
    assert.deepEqual(wok.bookmarks, [
      { seconds: 3600, title: 'Highstorm', createdAt: '2025-11-01T13:00:00.000Z' },
      { seconds: 21600.5, title: 'Bridge Four', createdAt: '2025-11-13T02:46:40.000Z' }
    ]);
    assert.deepEqual(wok.libraries, []);
    assert.equal(t['abs:li_wok:ebook'].mediaType, 'book');
    assert.equal(t['abs:li_wok:ebook'].progress.percent, 30);

    const phm = t['abs:li_phm'];
    assert.equal(phm.status, 'read');
    assert.deepEqual(phm.finishes, ['2025-05-15']);
    assert.equal(phm.progress, undefined, 'a finished book has no place to resume');
    assert.equal(phm.isbn, '9780593135204');
    assert.deepEqual(phm.libraries, ['abs:playlist:pl_commute']);

    assert.equal(t['abs:li_dune'].mediaType, 'book', 'no audio: read in the ebook reader');
    assert.equal(t['abs:li_dune'].progress.percent, 42);

    const episode = t['abs:li_sea:ep_12'];
    assert.deepEqual([episode.title, episode.author, episode.mediaType, episode.path], ['Episode 12: Tides', 'Harbour Radio', 'podcast', '/podcasts/Sea Stories/ep12.mp3']);
    assert.equal(episode.progress.seconds, 1200);
    assert.deepEqual(episode.libraries, ['abs:playlist:pl_commute']);

    assert.deepEqual([t['abs:li_hobbit'].title, t['abs:li_hobbit'].author], ['The Hobbit', 'J. R. R. Tolkien'], 'a removed book, from its listening sessions');
    assert.deepEqual(t['abs:li_elantris'].libraries, ['abs:collection:col_cosmere'], 'in a collection, nothing played');
    assert.deepEqual(bundle.libraries, [
      { key: 'abs:collection:col_cosmere', name: 'Cosmere', file: '127.0.0.1' },
      { key: 'abs:playlist:pl_commute', name: 'Commute', file: '127.0.0.1' }
    ]);
    assert.deepEqual(bundle.warnings, [{ code: 'notFound', file: '127.0.0.1' }], 'progress on an item gone without a trace');
  });

  test('signing in with a password asks for the token, and an older server is asked item by item', async () => {
    fake.seen.length = 0;
    const bundle = await fetchWith({ username: 'reader', password: 'listen-pass' }, 'old');
    assert.equal(bundle.titles.length, 7);
    assert.ok(fake.seen.includes('POST /old/api/items/batch/get'));
    assert.ok(fake.seen.includes('GET /old/api/items/li_wok'));
    assert.equal(fake.seen.at(-1), `signed out Bearer ${ACCESS} refresh-1`, 'the session it signed in for is ended');
  });

  test('a refused key, a wrong password and a page that is not Audiobookshelf', async () => {
    await assert.rejects(fetchWith({ apiKey: 'wrong-key-789' }), (e) => {
      assert.equal(e.plinthioCode, 'P515');
      assert.ok(!String(e.cause?.message).includes('wrong-key-789'));
      return true;
    });
    await assert.rejects(fetchWith({ username: 'reader', password: 'nope' }), (e) => e.plinthioCode === 'P515' && !String(e.cause?.message).includes('nope'));
    await assert.rejects(fetchWith({ apiKey: KEY }, 'web'), (e) => e.plinthioCode === 'P516');
  });

  test('a backup, or its database alone, brings the same', async () => {
    const database = await backupDatabase(path.join(scratch, 'one.sqlite'));
    for (const [name, buffer] of [['2025-12-20T0100.audiobookshelf', backupZip(database)], ['absdatabase.sqlite', database]]) {
      const { files, bundle } = await readUploads('audiobookshelf', [{ originalname: name, buffer }]);
      assert.deepEqual(files, [{ name, kind: 'backup', rows: 4 }]);
      const t = byKey(bundle);
      assert.deepEqual(Object.keys(t).sort(), ['abs:li_phm', 'abs:li_sea:ep_12', 'abs:li_wok', 'abs:li_wok:ebook']);
      assert.equal(t['abs:li_wok'].progress.seconds, 40000);
      assert.equal(t['abs:li_wok'].progress.percent, 25);
      assert.equal(t['abs:li_wok'].author, 'Brandon Sanderson');
      assert.equal(t['abs:li_wok'].path, '/audiobooks/Brandon Sanderson/The Way of Kings/The Way of Kings - Part 1.m4b');
      assert.deepEqual(t['abs:li_wok'].libraries, ['abs:collection:col_cosmere']);
      assert.deepEqual(t['abs:li_wok'].bookmarks.map((b) => b.seconds), [3600]);
      assert.equal(t['abs:li_wok:ebook'].progress.percent, 30);
      assert.deepEqual([t['abs:li_phm'].status, t['abs:li_phm'].finishes], ['read', ['2025-05-15']]);
      assert.deepEqual([t['abs:li_sea:ep_12'].title, t['abs:li_sea:ep_12'].libraries], ['Episode 12: Tides', ['abs:playlist:pl_commute']]);
      assert.deepEqual(bundle.warnings, [{ code: 'notFound', file: name }]);
    }
    assert.deepEqual(fs.readdirSync(path.join(scratch, 'cache', 'import')), [], 'no copy is left behind');
  });

  test('a backup of several accounts takes only this person’s', async () => {
    const database = await backupDatabase(path.join(scratch, 'two.sqlite'), { users: [['usr_admin', 'root'], ['usr_reader', 'Reader']] });
    // Only one account has anything: that one.
    const file = await abs.readFile('b.audiobookshelf', backupZip(database), { maxRows: 1000 });
    assert.equal(abs.toBundle([{ name: 'b', ...file }]).titles.length, 4);

    const both = await backupDatabase(path.join(scratch, 'both.sqlite'), { users: [['usr_admin', 'root'], ['usr_reader', 'reader']] });
    const shared = await abs.readFile('both.sqlite', both, { maxRows: 1000 });
    // Someone else's progress, so both accounts have some.
    shared.rows.push({ ...shared.rows[0], userId: 'usr_admin' });
    assert.deepEqual(abs.toBundle([{ name: 'both.sqlite', ...shared }]), { titles: [], libraries: [], warnings: [{ code: 'whichAccount', file: 'both.sqlite' }] });
    const mine = abs.toBundle([{ name: 'both.sqlite', ...shared }], { username: 'READER' });
    assert.equal(mine.titles.length, 4);
    assert.deepEqual(abs.toBundle([{ name: 'both.sqlite', ...shared }], { username: 'root' }).titles.map((t) => t.key), ['abs:li_wok', 'abs:li_wok:ebook']);
  });

  test('a file that is not a backup, or holds too much', async () => {
    const notAbs = new AdmZip();
    notAbs.addFile('library.json', Buffer.from('{}'));
    await assert.rejects(abs.readFile('export.zip', notAbs.toBuffer(), { maxRows: 1000 }), (e) => e.plinthioCode === 'P511' && e.file === 'export.zip');
    await assert.rejects(abs.readFile('notes.sqlite', Buffer.from('hello'), { maxRows: 1000 }), (e) => e.plinthioCode === 'P511');
    const other = path.join(scratch, 'other.sqlite');
    const db = await open({ filename: other, driver: sqlite3.Database });
    await db.exec('CREATE TABLE content (Title TEXT)');
    await db.close();
    await assert.rejects(abs.readFile('KoboReader.sqlite', fs.readFileSync(other), { maxRows: 1000 }), (e) => e.plinthioCode === 'P511');
    const database = await backupDatabase(path.join(scratch, 'big.sqlite'));
    await assert.rejects(abs.readFile('big.sqlite', database, { maxRows: 3 }), (e) => e.plinthioCode === 'P512');
  });
});

describe('Audiobookshelf into the library', () => {
  let server;
  let token;
  let db;
  let user;
  let ids;
  let fake;
  let base;

  before(async () => {
    fake = fakeServer();
    await new Promise((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${fake.server.address().port}`;
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        // The same folder, mounted elsewhere: found by its path.
        { key: 'wok', title: 'Way of Kings', author: 'Sanderson', media_type: 'audiobook', format: 'm4b', duration: 160000, path: '/media/audiobooks/The Way of Kings/The Way of Kings - Part 1.m4b' },
        { key: 'wok-epub', title: 'The Way of Kings', author: 'Brandon Sanderson', path: '/media/books/The Way of Kings/The Way of Kings.epub' },
        { key: 'phm', title: 'Project Hail Mary', author: 'Andy Weir', isbn: '9780593135204', media_type: 'audiobook', format: 'mp3', duration: 58000 },
        { key: 'dune', title: 'Dune', author: 'Frank Herbert' },
        { key: 'hobbit', title: 'The Hobbit', author: 'J. R. R. Tolkien', media_type: 'audiobook', format: 'm4b', duration: 40000 }
      ]
    }));
    db = await openDb(server.dataDir);
    user = await db.get("SELECT id, role, kids_mode, max_age_rating, allow_unrated FROM users WHERE username = 'admin'");
  });
  after(async () => {
    await db?.close();
    await server?.stop();
    await new Promise((resolve) => fake.server.close(resolve));
  });

  test('applied once, then again adds nothing', async () => {
    const bundle = normalizeBundle(await abs.fetchRemote({ server: await openServer(settings, admin, `${base}/abs`), apiKey: KEY, maxRows: 1000 }));
    const plan = await buildPlan(db, user, bundle);
    const matched = Object.fromEntries(plan.titles.map((t) => [t.key, t.itemId]));
    assert.equal(matched['abs:li_wok'], ids.wok);
    assert.equal(matched['abs:li_wok:ebook'], ids['wok-epub']);
    assert.equal(matched['abs:li_phm'], ids.phm);
    assert.equal(matched['abs:li_dune'], ids.dune);
    assert.equal(matched['abs:li_hobbit'], ids.hobbit);

    const { counts, writes } = await reconcile(db, user, 'audiobookshelf', plan, { write: true });
    assert.deepEqual(counts.finished, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.reads, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.equal(counts.progress.add, 4, 'Way of Kings (audio and EPUB), Dune and The Hobbit');
    assert.equal(counts.bookmarks.add, 2);
    // Named as on that server: Project Hail Mary, and Elantris and the episode as titles to find.
    assert.equal(counts.libraries.add, 3);
    await db.run('BEGIN');
    for (const [sql, params] of writes) await db.run(sql, params);
    await db.run('COMMIT');

    assert.deepEqual(await db.get('SELECT "current_time", progress_percent FROM user_progress WHERE item_id = ?', [ids.wok]), { current_time: 40000, progress_percent: 25 });
    assert.equal((await db.get('SELECT progress_percent FROM user_progress WHERE item_id = ?', [ids['wok-epub']])).progress_percent, 30);
    assert.equal((await db.get('SELECT progress_percent FROM user_progress WHERE item_id = ?', [ids.dune])).progress_percent, 42);
    assert.equal((await db.get('SELECT is_finished FROM user_progress WHERE item_id = ?', [ids.phm])).is_finished, 1);
    assert.equal((await db.get('SELECT finished_at FROM play_finishes WHERE item_id = ?', [ids.phm])).finished_at, '2025-05-15 12:00:00');

    const again = await reconcile(db, user, 'audiobookshelf', await buildPlan(db, user, bundle));
    for (const kind of ['finished', 'reads', 'progress', 'bookmarks']) assert.equal(again[kind].add, 0, kind);
  });

  test('through the import routes', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/import/plan', { source: 'audiobookshelf', server: { url: `${base}/abs`, apiKey: KEY } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.files, [{ name: '127.0.0.1', kind: 'server', rows: 7 }]);
    assert.deepEqual(res.body.warnings, [{ code: 'notFound', file: '127.0.0.1' }]);
    const done = await call(server.baseUrl, token, 'POST', `/import/runs/${res.body.runId}/apply`, { libraryNames: { 'abs:playlist:pl_commute': 'Commute' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.counts.progress.add, 0, 'already brought in above');
    assert.deepEqual(done.body.counts.libraries, { add: 0, already: 3, kept: 0, missing: 0 });
  });
});
