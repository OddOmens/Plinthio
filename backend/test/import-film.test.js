import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import AdmZip from 'adm-zip';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';

// Letterboxd's and Trakt's export ZIPs and IMDb's CSVs, written from their known layouts;
// none of it is anyone's real data. The modules load after DATA_DIR points at a scratch
// folder, as every import test does.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-film-'));
process.env.DATA_DIR = scratch;
const { readFile: readLetterboxd } = await import('../src/services/import/sources/letterboxd.js');
const { readFile: readImdb } = await import('../src/services/import/sources/imdb.js');
const { readFile: readTrakt } = await import('../src/services/import/sources/trakt.js');
const { readUploads, sourceList } = await import('../src/services/import/index.js');
const { buildPlan, planLists } = await import('../src/services/import/plan.js');
const { reconcile } = await import('../src/services/import/reconcile.js');

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import');
const fixture = (source, name) => fs.readFileSync(path.join(FIXTURES, source, name));
const upload = (source, name) => ({ originalname: name, buffer: fixture(source, name) });

// A ZIP of a fixture folder, as the app hands it out, plus any extra entries.
function zipOf(source, extra = {}) {
  const zip = new AdmZip();
  const dir = path.join(FIXTURES, source);
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    if (fs.statSync(path.join(dir, name)).isFile()) zip.addFile(name.split(path.sep).join('/'), fs.readFileSync(path.join(dir, name)));
  }
  for (const [name, text] of Object.entries(extra)) zip.addFile(name, Buffer.from(text));
  return zip.toBuffer();
}

const codeOf = async (run) => {
  try {
    await run();
  } catch (err) {
    return [err.plinthioCode, err.file];
  }
  return null;
};
const video = (bundle, key) => bundle.videos.find((v) => v.key === key);

test('the film trackers are listed with what they take', () => {
  const listed = Object.fromEntries(sourceList().filter((s) => ['letterboxd', 'imdb', 'trakt'].includes(s.id)).map((s) => [s.id, s]));
  assert.deepEqual(Object.values(listed).map((s) => [s.id, s.group, s.ns, s.input, s.accept]), [
    ['imdb', 'trackers', 'importTrackers', ['files'], ['.csv']],
    ['letterboxd', 'trackers', 'importTrackers', ['files'], ['.zip', '.csv']],
    ['trakt', 'trackers', 'importTrackers', ['files'], ['.zip', '.json']]
  ]);
  assert.equal(listed.trakt.maxFileBytes, 32 * 1024 * 1024);
});

describe('reading Letterboxd', () => {
  const LEFT_OUT = {
    'deleted/lists/old-list.csv': fixture('letterboxd', 'lists/favourite-heists.csv').toString(),
    'likes/films.csv': 'Date,Name,Year,Letterboxd URI\n2024-01-01,Liked Only,2010,https://boxd.it/zz\n',
    'reviews.csv': 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2024-01-01,Reviewed Only,2011,https://boxd.it/yy,3,,Fine.,,2024-01-01\n',
    'profile.csv': 'Date Joined,Username,Given Name\n2020-01-01,someone,Some\n'
  };

  test('the export ZIP: diary dates, the current rating, watchlist and lists', async () => {
    const { files, bundle } = await readUploads('letterboxd', [{ originalname: 'letterboxd-export.zip', buffer: zipOf('letterboxd', LEFT_OUT) }]);
    assert.deepEqual(files, [{ name: 'letterboxd-export.zip', kind: 'export', rows: 13 }]);
    const heat = video(bundle, 'lb:heat|1995');
    assert.deepEqual([heat.type, heat.title, heat.year, heat.status, heat.watches, heat.rating], ['movie', 'Heat', 1995, 'watched', ['2023-01-05', '2025-06-10'], 5],
      'two diary entries are two watches; the ratings file has the rating now, and the watchlist doesn’t undo watched');
    assert.equal(video(bundle, 'lb:amelie|2001').rating, 3.5, 'a film rated only in the diary keeps that rating');
    assert.deepEqual([video(bundle, 'lb:arrival|2016').status, video(bundle, 'lb:arrival|2016').watches], ['watched', []], 'watched with no diary entry has no date');
    assert.equal(video(bundle, 'lb:perfect days|2023').status, 'want');
    const list = bundle.libraries[0];
    assert.deepEqual(bundle.libraries, [{ key: list.key, name: 'Favourite heists', file: 'lists/favourite-heists.csv' }]);
    assert.deepEqual(bundle.videos.filter((v) => v.libraries.includes(list.key)).map((v) => v.title), ['Heat', 'Rififi']);
    assert.ok(!bundle.videos.some((v) => /Only/.test(v.title)), 'likes, reviews and deleted lists are left out');
  });

  test('single files, told apart by their columns or, for watched and watchlist, their names', async () => {
    const { files } = await readUploads('letterboxd', ['diary.csv', 'ratings.csv', 'watched.csv', 'watchlist.csv', 'lists/favourite-heists.csv'].map((n) => upload('letterboxd', n)));
    assert.deepEqual(files.map((f) => [f.kind, f.rows]), [['diary', 4], ['ratings', 2], ['watched', 3], ['watchlist', 2], ['list', 2]]);
    const renamed = await readUploads('letterboxd', [{ originalname: 'my-diary-backup.csv', buffer: fixture('letterboxd', 'diary.csv') }]);
    assert.equal(renamed.files[0].kind, 'diary');
  });

  test('a file that isn’t Letterboxd’s, or past the row budget, is refused', async () => {
    assert.deepEqual(await codeOf(() => readLetterboxd('ratings.csv', fixture('imdb', 'ratings.csv'))), ['P511', 'ratings.csv']);
    assert.deepEqual(await codeOf(() => readLetterboxd('films.csv', fixture('letterboxd', 'watched.csv'))), ['P511', 'films.csv'], 'watched or watchlist: the name can’t say');
    assert.deepEqual(await codeOf(() => readLetterboxd('broken.zip', Buffer.from('PK\u0003\u0004 not really'))), ['P511', 'broken.zip']);
    assert.deepEqual(await codeOf(() => readLetterboxd('export.zip', zipOf('letterboxd'), { maxRows: 5 })), ['P512', 'export.zip']);
  });

  test('a small ZIP that unpacks to rows of nothing, or to more than an export holds, stops early', async () => {
    const blank = new AdmZip();
    blank.addFile('watched.csv', Buffer.from(`Date,Name,Year,Letterboxd URI\n${',,,\n'.repeat(1000000)}`));
    assert.deepEqual(await codeOf(() => readLetterboxd('export.zip', blank.toBuffer(), { maxRows: 200000 })), ['P512', 'export.zip']);
    const wide = new AdmZip();
    wide.addFile('watched.csv', Buffer.from(`Date,Name,Year,Letterboxd URI\n${','.repeat(100000)}\n`));
    assert.deepEqual(await codeOf(() => readLetterboxd('export.zip', wide.toBuffer())), ['P512', 'export.zip']);
    const large = new AdmZip();
    large.addFile('watched.csv', Buffer.alloc(17 * 1024 * 1024, 'a'));
    assert.deepEqual(await codeOf(() => readLetterboxd('export.zip', large.toBuffer())), ['P518', 'export.zip']);
  });
});

describe('reading IMDb', () => {
  test('ratings, the watchlist and a list, by their exact ids', async () => {
    const { files, bundle } = await readUploads('imdb', ['ratings.csv', 'WATCHLIST.csv', 'Nineties crime.csv'].map((n) => upload('imdb', n)));
    assert.deepEqual(files.map((f) => [f.kind, f.rows]), [['ratings', 3], ['watchlist', 2], ['list', 1]]);
    const heat = video(bundle, 'imdb:tt0113277');
    assert.deepEqual([heat.type, heat.ids.imdb, heat.status, heat.rating, heat.watches], ['movie', 'tt0113277', 'watched', 4.5, []], 'a rated film was seen, on no known day');
    const expanse = video(bundle, 'imdb:tt3230854');
    assert.deepEqual([expanse.type, expanse.status, expanse.rating], ['show', null, 4], 'a rated series isn’t marked watched');
    assert.equal(video(bundle, 'imdb:tt2543164').status, 'want', '“movie” as the newer exports spell it');
    assert.ok(!bundle.videos.some((v) => v.title === 'A Video Game' || /Dulcinea/.test(v.title)));
    assert.deepEqual(bundle.warnings, [{ code: 'episodes', file: 'ratings.csv' }], 'an episode names no show, so it is left out and said');
    assert.deepEqual(bundle.libraries, [{ key: 'imdb:list:2', name: 'Nineties crime', file: 'Nineties crime.csv' }]);
    assert.deepEqual(heat.libraries, ['imdb:list:2']);
  });

  test('a list still named by its id gets no name; another file is refused', async () => {
    const { bundle } = await readUploads('imdb', [{ originalname: 'ls012345678.csv', buffer: fixture('imdb', 'Nineties crime.csv') }]);
    assert.equal(bundle.libraries[0].name, null);
    assert.deepEqual(await codeOf(() => readImdb('watched.csv', fixture('letterboxd', 'watched.csv'))), ['P511', 'watched.csv']);
    assert.deepEqual(await codeOf(() => readImdb('ratings.csv', fixture('imdb', 'ratings.csv'), { maxRows: 2 })), ['P512', 'ratings.csv']);
  });
});

describe('reading Trakt', () => {
  test('the export ZIP: plays with their times, ratings at every level, paused points, watchlist and lists', async () => {
    const { files, bundle } = await readUploads('trakt', [{ originalname: 'trakt-export.zip', buffer: zipOf('trakt') }]);
    assert.deepEqual(files, [{ name: 'trakt-export.zip', kind: 'export', rows: 16 }]);
    const heat = video(bundle, 'trakt:movie:1050');
    assert.deepEqual([heat.ids.tmdb, heat.ids.imdb, heat.status, heat.watches, heat.rating], ['949', 'tt0113277', 'watched', ['2024-03-01T20:00:00.000Z', '2025-06-10T21:15:00.000Z'], 4]);
    assert.deepEqual(video(bundle, 'trakt:movie:172').watches, ['2022-12-24T18:00:00.000Z'], 'not in the history: the last watch stands in');
    const episode = video(bundle, 'trakt:show:77199:s1e2');
    assert.deepEqual([episode.type, episode.ids.tvdb, episode.season, episode.episode, episode.watches, episode.rating], ['show', '280619', 1, 2, ['2023-01-10T19:30:00.000Z'], 5],
      'an episode carries its show’s ids');
    assert.deepEqual(video(bundle, 'trakt:show:77199:s1e1').watches, ['2023-01-09T19:30:00.000Z']);
    const show = video(bundle, 'trakt:show:77199');
    assert.deepEqual([show.season, show.episode, show.rating, show.status], [null, null, 4.5, 'want'], 'a listed episode puts its show on the watchlist');
    assert.deepEqual(video(bundle, 'trakt:movie:210803').position, { percent: 42.5, seconds: null, page: null, updatedAt: '2026-11-30T21:00:00.000Z' });
    assert.equal(video(bundle, 'trakt:show:77199:s1e3').position.percent, 30);
    assert.deepEqual(bundle.libraries, [{ key: 'trakt:list:123', name: 'Heists', file: 'lists-list-123-heists.json' }]);
    assert.deepEqual(heat.libraries, ['trakt:list:123']);
  });

  test('single files by their shape, a list without its name, and files that aren’t Trakt’s', async () => {
    const names = ['watched-history-1.json', 'watched-movies-1.json', 'watched-shows.json', 'ratings-movies-1.json', 'lists-watchlist.json', 'lists-list-123-heists.json'];
    const { files, bundle } = await readUploads('trakt', names.map((n) => upload('trakt', n)));
    assert.deepEqual(files.map((f) => [f.kind, f.rows]), [['history', 4], ['watched', 2], ['watched', 2], ['ratings', 1], ['watchlist', 2], ['list', 1]]);
    assert.deepEqual(bundle.libraries, [{ key: 'trakt:list:123', name: null, file: 'lists-list-123-heists.json' }], 'lists-lists.json names it');
    assert.equal((await readTrakt('ratings-seasons.json', fixture('trakt', 'ratings-seasons.json'))).rows.length, 0, 'an empty file is still one of the export’s');
    assert.deepEqual(await codeOf(() => readTrakt('user-profile.json', fixture('trakt', 'user-profile.json'))), ['P511', 'user-profile.json']);
    assert.deepEqual(await codeOf(() => readTrakt('history.json', Buffer.from('[{"watched_at": '))), ['P511', 'history.json']);
    assert.deepEqual(await codeOf(() => readTrakt('export.zip', zipOf('trakt'), { maxRows: 3 })), ['P512', 'export.zip']);
  });

  test('a file of empty objects is refused before it is parsed', async () => {
    const empty = new AdmZip();
    empty.addFile('watched-history-1.json', Buffer.from(`[${'{},'.repeat(1000000)}{}]`));
    assert.deepEqual(await codeOf(() => readTrakt('export.zip', empty.toBuffer(), { maxRows: 1000 })), ['P512', 'export.zip']);
  });
});

describe('importing film trackers', () => {
  let server;
  let token;
  let ids;
  let db;

  const userRow = (username) => db.get('SELECT id, role, kids_mode, max_age_rating, allow_unrated FROM users WHERE username = ?', [username]);
  const run = async (user, bundle, { write = false } = {}) => {
    const plan = await buildPlan(db, user, bundle);
    if (!write) return { plan, counts: await reconcile(db, user, 'test', plan), lists: planLists(plan) };
    const { counts, writes } = await reconcile(db, user, 'test', plan, { write: true, libraryNames: Object.fromEntries(bundle.libraries.map((l) => [l.key, l.name || 'Imported'])) });
    await db.run('BEGIN');
    for (const [sql, params] of writes) await db.run(sql, params);
    await db.run('COMMIT');
    return { plan, counts };
  };
  const added = (counts) => Object.fromEntries(Object.entries(counts).filter(([, c]) => c.add).map(([k, c]) => [k, c.add]));

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    const episode = (key, volume) => ({ key, title: `Episode ${key}`, series: 'The Expanse', volume, media_type: 'show', format: 'mkv', duration: 2700, tvdb_id: '280619', tmdb_id: '63639', imdb_id: 'tt3230854', release_date: '2015-12-14' });
    ({ ids } = await insertRows(server.dataDir, {
      library: { type: 'movies' },
      items: [
        { key: 'heat', title: 'Heat', media_type: 'movie', format: 'mkv', tmdb_id: '949', imdb_id: 'tt0113277', release_date: '1995-12-15', duration: 10200 },
        { key: 'amelie', title: 'Amélie', media_type: 'movie', format: 'mp4', release_date: '2001-04-25', duration: 7300 },
        { key: 'arrival', title: 'Arrival', media_type: 'movie', format: 'mkv', tmdb_id: '329865', release_date: '2016-11-11', duration: 6960 },
        episode('ex101', 1.001), episode('ex102', 1.002), episode('ex103', 1.003)
      ]
    }));
    db = await openDb(server.dataDir);
    for (const username of ['imdbfan', 'letterboxder']) await call(server.baseUrl, token, 'POST', '/users', { username, password: `${username}-password-1` });
  });
  after(async () => {
    await db?.close();
    await server.stop();
  });

  test('Trakt: every play, ratings on episodes, resume points and the watchlist, once', async () => {
    const admin = await userRow('admin');
    const { bundle } = await readUploads('trakt', [{ originalname: 'trakt-export.zip', buffer: zipOf('trakt') }]);
    const { counts, lists } = await run(admin, bundle);
    assert.deepEqual(counts.watched, { add: 4, already: 0, kept: 0, missing: 1 }, 'Heat, Amélie by its title, two episodes; the other show isn’t here');
    assert.deepEqual(counts.plays, { add: 5, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(counts.resume, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 3, already: 0, kept: 0, missing: 0 }, 'Heat, S1E2, and the show’s on S1E1');
    assert.deepEqual(counts.watchlist, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(lists.unmatched, [{ title: 'Somewhere Else', year: 2020, reason: 'noMatch' }]);

    await run(admin, bundle, { write: true });
    assert.deepEqual(added((await run(admin, bundle)).counts), {}, 'a second import adds nothing');
    const plays = await db.all('SELECT finished_at FROM play_finishes WHERE item_id = ? AND user_id = ? ORDER BY finished_at', [ids.heat, admin.id]);
    assert.deepEqual(plays.map((p) => p.finished_at), ['2024-03-01 20:00:00', '2025-06-10 21:15:00']);
    assert.deepEqual(await db.get('SELECT progress_percent, is_finished FROM user_progress WHERE item_id = ? AND user_id = ?', [ids.arrival, admin.id]), { progress_percent: 42.5, is_finished: 0 });
    const ratings = await db.all('SELECT item_id, rating FROM user_ratings WHERE user_id = ? ORDER BY rating', [admin.id]);
    assert.deepEqual(ratings, [{ item_id: ids.heat, rating: 4 }, { item_id: ids.ex101, rating: 4.5 }, { item_id: ids.ex102, rating: 5 }]);
    const watchlist = await db.get("SELECT id FROM collections WHERE name = 'Watchlist' AND user_id = ?", [admin.id]);
    const outside = await db.all('SELECT media_type, source, external_id FROM list_external_entries WHERE collection_id = ? ORDER BY external_id', [watchlist.id]);
    assert.deepEqual(outside, [{ media_type: 'show', source: 'tmdb', external_id: '63639' }, { media_type: 'movie', source: 'tmdb', external_id: '976893' }]);
    const heists = await db.get("SELECT id FROM collections WHERE name = 'Heists' AND user_id = ?", [admin.id]);
    assert.deepEqual(await db.all('SELECT item_id FROM collection_items WHERE collection_id = ?', [heists.id]), [{ item_id: ids.heat }]);
  });

  test('IMDb: ratings by IMDb id, a series’ rating on its first episode, a local rating kept', async () => {
    const fan = await userRow('imdbfan');
    await db.run('INSERT INTO user_ratings (user_id, item_id, rating) VALUES (?, ?, 2)', [fan.id, ids.amelie]);
    const { bundle } = await readUploads('imdb', ['ratings.csv', 'WATCHLIST.csv', 'Nineties crime.csv'].map((n) => upload('imdb', n)));
    const { counts } = await run(fan, bundle, { write: true });
    assert.deepEqual(counts.watched, { add: 2, already: 0, kept: 0, missing: 0 }, 'Heat by its id, Amélie by title and year');
    assert.deepEqual(counts.ratings, { add: 2, already: 0, kept: 1, missing: 0 });
    assert.deepEqual(counts.watchlist, { add: 2, already: 0, kept: 0, missing: 0 }, 'Arrival is here; Perfect Days is kept to look out for');
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?', [fan.id, ids.ex101])).rating, 4);
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?', [fan.id, ids.amelie])).rating, 2);
    assert.equal(await db.get('SELECT 1 FROM user_progress WHERE user_id = ? AND item_id = ? AND is_finished = 1', [fan.id, ids.ex101]), undefined);
    assert.deepEqual(added((await run(fan, bundle)).counts), {});
  });

  test('Letterboxd through the import screen: preview, confirm with a library name, then nothing more', async () => {
    const login = await call(server.baseUrl, null, 'POST', '/auth/login', { username: 'letterboxder', password: 'letterboxder-password-1' });
    const as = login.body.token;
    const plan = async () => {
      const form = new FormData();
      form.append('source', 'letterboxd');
      form.append('files', new Blob([zipOf('letterboxd')]), 'letterboxd-export.zip');
      const res = await fetch(`${server.baseUrl}/api/import/plan`, { method: 'POST', headers: { authorization: `Bearer ${as}` }, body: form });
      return { status: res.status, body: await res.json() };
    };
    const preview = await plan();
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.counts.watched.add, 3, 'Heat, Amélie and Arrival, by title and year');
    assert.equal(preview.body.counts.plays.add, 3);
    const [library] = preview.body.libraries;
    assert.equal(library.name, 'Favourite heists');
    const done = await call(server.baseUrl, as, 'POST', `/import/runs/${preview.body.runId}/apply`, { libraryNames: { [library.key]: 'Heists I love' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));

    const me = await userRow('letterboxder');
    const plays = await db.all('SELECT finished_at FROM play_finishes WHERE item_id = ? AND user_id = ? ORDER BY finished_at', [ids.amelie, me.id]);
    assert.deepEqual(plays.map((p) => p.finished_at), ['2023-02-09 12:00:00']);
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE user_id = ? AND item_id = ?', [me.id, ids.heat])).rating, 5);
    const lists = await db.all("SELECT name FROM collections WHERE user_id = ? AND type != 'smart' ORDER BY name", [me.id]);
    assert.deepEqual(lists.map((l) => l.name), ['Heists I love', 'Watchlist']);

    // The preview offers the list's own name again; confirmed with the one chosen before, it
    // finds that library.
    const again = await plan();
    const twice = await call(server.baseUrl, as, 'POST', `/import/runs/${again.body.runId}/apply`, { libraryNames: { [again.body.libraries[0].key]: 'Heists I love' } });
    assert.deepEqual(Object.entries(twice.body.counts).filter(([, c]) => c.add).map(([k]) => k), [], 'a second import adds nothing');
  });
});
