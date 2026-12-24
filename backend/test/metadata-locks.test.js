import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sharp from 'sharp';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed } from './helpers/server.js';

// What a person saves in the editor sticks: it's locked against scans and matches, a stale
// editor can't overwrite a newer save, and a series save only writes what was sent.
const id = (n) => String(n).repeat(32);
const MOVIE = id(1);
const EP1 = id(2);
const EP2 = id(3);
const VOL1 = id(4);
const VOL2 = id(5);
const SAGA_1 = id(6);
const SAGA_2 = id(7);

describe('metadata edits are kept', () => {
  let server;
  let admin;
  let db;

  const post = (url, body) => fetch(`${server.baseUrl}/api${url}`, {
    method: 'POST', headers: { ...authed(admin.token), 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const get = async (url) => (await fetch(`${server.baseUrl}/api${url}`, { headers: authed(admin.token) })).json();
  const row = (itemId) => db.get('SELECT * FROM items WHERE id = ?', [itemId]);

  before(async () => {
    server = await startTestServer({ env: { TMDB_API_KEY: '' } });
    admin = await setupAdmin(server.baseUrl);
    db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run("INSERT INTO libraries (id, name, path, type) VALUES ('films', 'Films', '/tmp/locks-films', 'movies')");
    await db.run("INSERT INTO libraries (id, name, path, type) VALUES ('tv', 'TV', '/tmp/locks-tv', 'shows')");
    await db.run("INSERT INTO libraries (id, name, path, type) VALUES ('comics', 'Manga', '/tmp/locks-manga', 'manga')");
    const insert = (itemId, lib, title, type, extra = {}) => db.run(
      `INSERT INTO items (id, library_id, title, path, media_type, format, series, volume, description, release_date, author, age_rating, language, cover_path, cover_source, credits_json, credits_checked_at)
       VALUES (?, ?, ?, ?, ?, 'mkv', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [itemId, lib, title, `/tmp/${lib}/${itemId}.mkv`, type, extra.series ?? null, extra.volume ?? null, extra.description ?? null,
        extra.release_date ?? null, extra.author ?? null, extra.age_rating ?? null, extra.language ?? null,
        extra.cover_path ?? null, extra.cover_source ?? null, extra.credits_json ?? null, extra.credits_json ? new Date().toISOString().replace('T', ' ').slice(0, 19) : null]
    );
    await insert(MOVIE, 'films', 'Frame Film', 'movie', { cover_path: `${MOVIE}.jpg`, cover_source: 'frame' });
    await insert(EP1, 'tv', 'Pilot', 'show', { series: 'Old Show', volume: 1.001, description: 'First.', release_date: '2020-01-01', author: 'Ann', age_rating: 'Teen', language: 'en' });
    await insert(EP2, 'tv', 'Second', 'show', { series: 'Old Show', volume: 1.002, description: 'Second.', release_date: '2020-01-08', author: 'Bob', age_rating: 'Teen', language: 'en' });
    await insert(VOL1, 'comics', 'Old Manga, Vol. 1', 'manga', { series: 'Old Manga', volume: 1 });
    await insert(VOL2, 'comics', 'A volume with its own name', 'manga', { series: 'Old Manga', volume: 2 });
    // Two films TMDB puts in one collection, with credits cached so nothing is looked up.
    const sagaCredits = JSON.stringify({ tmdbId: '1', collection: 'Saga Collection', collectionId: '77', keywords: [], backdropPath: null, cast: [], crew: [] });
    await insert(SAGA_1, 'films', 'Saga One', 'movie', { credits_json: sagaCredits });
    await insert(SAGA_2, 'films', 'Saga Two', 'movie', { credits_json: sagaCredits });
  });

  after(async () => {
    await db.close();
    await server.stop();
  });

  test('an uploaded cover is marked as uploaded, locked, and no longer counts as missing', async () => {
    const image = await sharp({ create: { width: 20, height: 30, channels: 3, background: { r: 200, g: 10, b: 10 } } }).png().toBuffer();
    const form = new FormData();
    form.append('cover', new Blob([image], { type: 'image/png' }), 'cover.png');
    const res = await fetch(`${server.baseUrl}/api/metadata/cover/${MOVIE}`, { method: 'POST', headers: authed(admin.token), body: form });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.message, 'Cover art updated');
    assert.deepEqual(body.item.locked_fields, ['cover']);

    const stored = await row(MOVIE);
    assert.equal(stored.cover_source, 'upload');
    assert.equal(stored.locked_fields, '["cover"]');

    const list = await get('/metadata/admin/items?libraryId=films');
    const listed = list.items.find((i) => i.id === MOVIE);
    assert.equal(listed.hasCover, true);
    assert.equal(listed.missingCover, false);
  });

  test('GET /items/:id lists the locked fields and the metadata stamp', async () => {
    const { item } = await get(`/items/${MOVIE}`);
    assert.deepEqual(item.locked_fields, ['cover']);
    assert.match(item.metadata_updated_at, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}$/);
    const { item: plain } = await get(`/items/${EP1}`);
    assert.deepEqual(plain.locked_fields, []);
  });

  test('every field a save writes is locked; locks: { field: false } unlocks one', async () => {
    let res = await post(`/metadata/apply/${MOVIE}`, { title: 'Hand Title', description: 'Typed by hand.' });
    assert.equal(res.status, 200);
    let { item } = await res.json();
    assert.deepEqual(item.locked_fields, ['title', 'description', 'cover']);

    // Unlocking wins even when the field is sent too.
    res = await post(`/metadata/apply/${MOVIE}`, { title: 'Hand Title 2', locks: { title: false, releaseDate: true } });
    ({ item } = await res.json());
    assert.equal(item.title, 'Hand Title 2');
    assert.deepEqual(item.locked_fields, ['description', 'release_date', 'cover']);

    // Locks alone are a valid save.
    res = await post(`/metadata/apply/${MOVIE}`, { locks: { releaseDate: false } });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).item.locked_fields, ['description', 'cover']);

    assert.equal((await post(`/metadata/apply/${MOVIE}`, { locks: { path: true } })).status, 400);
    assert.equal((await post(`/metadata/apply/${MOVIE}`, { locks: { title: 'yes' } })).status, 400);
    assert.equal((await post(`/metadata/apply/${MOVIE}`, {})).status, 400);
  });

  test('a save from a stale editor is refused with P407 and the current item', async () => {
    const { item } = await get(`/items/${MOVIE}`);
    const loaded = item.metadata_updated_at;

    let res = await post(`/metadata/apply/${MOVIE}`, { description: 'Saved on the phone.', expectedUpdatedAt: loaded });
    assert.equal(res.status, 200);
    const newer = (await res.json()).item.metadata_updated_at;
    assert.notEqual(newer, loaded);

    // The laptop still has the copy it loaded before the phone saved.
    res = await post(`/metadata/apply/${MOVIE}`, { description: 'Saved on the laptop.', expectedUpdatedAt: loaded });
    assert.equal(res.status, 409);
    const conflict = await res.json();
    assert.equal(conflict.code, 'P407');
    assert.equal(conflict.item.description, 'Saved on the phone.');
    assert.equal((await row(MOVIE)).description, 'Saved on the phone.');

    res = await post(`/metadata/apply/${MOVIE}`, { description: 'Saved on the laptop.', expectedUpdatedAt: conflict.item.metadata_updated_at });
    assert.equal(res.status, 200);
    assert.equal((await row(MOVIE)).description, 'Saved on the laptop.');

    // Chapter edits, conversions and rescans move updated_at but aren't a conflict.
    const before = await row(MOVIE);
    await db.run("UPDATE items SET updated_at = datetime('now', '+1 minute') WHERE id = ?", [MOVIE]);
    res = await post(`/metadata/apply/${MOVIE}`, { status: 'Released', expectedUpdatedAt: before.metadata_updated_at });
    assert.equal(res.status, 200);
  });

  test('a cover that fails to download is reported, and the other fields are still saved', async () => {
    const res = await post(`/metadata/apply/${MOVIE}`, { publisher: 'Studio', coverUrl: 'http://example.invalid/poster.jpg' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.coverError, 'The cover could not be downloaded, so the old one was kept.');
    assert.equal(body.item.publisher, 'Studio');
    assert.equal(body.item.cover_source, 'upload');
  });

  test('unlocking the cover lets automatic art replace an uploaded one again', async () => {
    const res = await post(`/metadata/apply/${MOVIE}`, { locks: { cover: false } });
    assert.equal(res.status, 200);
    const { item } = await res.json();
    assert.ok(!item.locked_fields.includes('cover'));
    assert.equal(item.cover_source, 'provider');

    await post(`/metadata/apply/${MOVIE}`, { locks: { cover: true } });
    assert.ok(JSON.parse((await row(MOVIE)).locked_fields).includes('cover'));
  });

  test('a series save writes only the fields it was sent', async () => {
    const res = await post('/metadata/apply-series', { applyToIds: [EP1, EP2], series: 'New Show', genres: ['Drama'] });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.updatedCount, 2);
    assert.equal(body.coverErrors, 0);
    const [one, two] = [await row(EP1), await row(EP2)];
    assert.deepEqual([one.series, two.series, one.genres], ['New Show', 'New Show', 'Drama']);
    assert.deepEqual([one.description, two.description], ['First.', 'Second.']);
    assert.deepEqual([one.release_date, two.release_date], ['2020-01-01', '2020-01-08']);
    assert.deepEqual([one.author, two.author], ['Ann', 'Bob']);
    assert.deepEqual([one.age_rating, one.language], ['Teen', 'en']);
    assert.equal(one.locked_fields, '["series","genres"]');
  });

  test('an invalid value in a series save writes nothing at all', async () => {
    const before = [await row(EP1), await row(EP2)];
    for (const body of [{ ageRating: 'Adults only' }, { language: 'Klingonish!' }, { locks: { nope: true } }]) {
      const res = await post('/metadata/apply-series', { applyToIds: [EP1, EP2], series: 'Should Not Stick', ...body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.deepEqual([await row(EP1), await row(EP2)], before);
  });

  test('a series save from a stale editor is refused', async () => {
    const { series } = await get(`/items/series/${encodeURIComponent('New Show')}?libraryId=tv`);
    const loaded = series.metadata_updated_at;
    assert.ok(loaded);
    let res = await post('/metadata/apply-series', { applyToIds: [EP1, EP2], status: 'Ended', expectedUpdatedAt: loaded });
    assert.equal(res.status, 200);
    res = await post('/metadata/apply-series', { applyToIds: [EP1, EP2], status: 'Cancelled', expectedUpdatedAt: loaded });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, 'P407');
    assert.equal((await row(EP1)).status, 'Ended');
  });

  test('the series page reports values all entries share, and their locks', async () => {
    let { series } = await get(`/items/series/${encodeURIComponent('New Show')}?libraryId=tv`);
    assert.equal(series.age_rating, 'Teen');
    assert.equal(series.language, 'en');
    assert.deepEqual(series.lockedFields, ['series', 'genres', 'status']);

    await post(`/metadata/apply/${EP2}`, { ageRating: 'Mature' });
    ({ series } = await get(`/items/series/${encodeURIComponent('New Show')}?libraryId=tv`));
    assert.equal(series.age_rating, null, 'entries disagree, so there is no series value');
    assert.ok(series.lockedFields.includes('age_rating'));
  });

  test('manga volume titles follow the series only when the series name changes', async () => {
    let res = await post('/metadata/apply-series', { applyToIds: [VOL1, VOL2], title: 'Old Manga', series: 'Old Manga', genres: 'Action' });
    assert.equal(res.status, 200);
    assert.deepEqual([(await row(VOL1)).title, (await row(VOL2)).title], ['Old Manga, Vol. 1', 'A volume with its own name']);

    res = await post('/metadata/apply-series', { applyToIds: [VOL1, VOL2], title: 'New Manga', series: 'New Manga' });
    assert.equal(res.status, 200);
    assert.deepEqual([(await row(VOL1)).title, (await row(VOL2)).title], ['New Manga, Vol. 1', 'New Manga, Vol. 2']);
  });

  test('renaming a manga series keeps a volume title someone typed', async () => {
    let res = await post(`/metadata/apply/${VOL2}`, { title: 'New Manga, Vol. 2: Romance Dawn' });
    assert.equal(res.status, 200);
    res = await post('/metadata/apply-series', { applyToIds: [VOL1, VOL2], series: 'Newer Manga' });
    assert.equal(res.status, 200);
    assert.deepEqual([(await row(VOL1)).title, (await row(VOL2)).title], ['Newer Manga, Vol. 1', 'New Manga, Vol. 2: Romance Dawn']);

    // The generated title was locked when written, and still follows the next rename.
    await post('/metadata/apply-series', { applyToIds: [VOL1, VOL2], series: 'Newest Manga' });
    assert.deepEqual([(await row(VOL1)).title, (await row(VOL2)).title], ['Newest Manga, Vol. 1', 'New Manga, Vol. 2: Romance Dawn']);
  });

  test('a series save reports covers it could not download', async () => {
    const res = await post('/metadata/apply-series', { applyToIds: [VOL1, VOL2], coverUrl: 'http://example.invalid/cover.jpg', status: 'Ongoing' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.coverErrors, 2);
    assert.equal((await row(VOL1)).status, 'Ongoing');
  });

  test('a film taken out of its collection by hand is not put back by its credits', async () => {
    // Opening a film groups both into their TMDB collection.
    await get(`/items/${SAGA_1}/credits`);
    assert.deepEqual([(await row(SAGA_1)).series, (await row(SAGA_2)).series], ['Saga Collection', 'Saga Collection']);

    const res = await post(`/metadata/apply/${SAGA_1}`, { series: '' });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).item.locked_fields, ['series']);

    await get(`/items/${SAGA_1}/credits`);
    await get(`/items/${SAGA_2}/credits`);
    assert.equal((await row(SAGA_1)).series, null);
    assert.equal((await row(SAGA_2)).series, 'Saga Collection');
  });

  test('a series renamed in its settings is locked under the new name', async () => {
    const res = await fetch(`${server.baseUrl}/api/series/tv/${encodeURIComponent('New Show')}/settings`, {
      method: 'PUT', headers: { ...authed(admin.token), 'content-type': 'application/json' }, body: JSON.stringify({ titleOverride: 'Renamed Show' })
    });
    assert.equal(res.status, 200, await res.clone().text());
    const stored = await row(EP1);
    assert.equal(stored.series, 'Renamed Show');
    assert.ok(JSON.parse(stored.locked_fields).includes('series'));
  });

  test('renaming a series in its editor renames the whole series, its extras and its settings', async () => {
    const [A, B, HIDDEN, EXTRA, OTHER] = ['a', 'b', 'c', 'd', 'e'].map((c) => c.repeat(32));
    await db.run("INSERT INTO libraries (id, name, path, type) VALUES ('tv2', 'TV 2', '/tmp/locks-tv2', 'shows')");
    for (const [itemId, title, volume, extraType] of [[A, 'One', 1.001, null], [B, 'Two', 1.002, null], [HIDDEN, 'Three', 1.003, null], [EXTRA, 'Trailer', null, 'trailer']]) {
      await db.run(
        `INSERT INTO items (id, library_id, title, path, media_type, format, series, volume, extra_type)
         VALUES (?, 'tv2', ?, ?, 'show', 'mkv', 'Shogun', ?, ?)`,
        [itemId, title, `/tmp/locks-tv2/${itemId}.mkv`, volume, extraType]
      );
    }
    // The same name in another library is a different show.
    await db.run(`INSERT INTO items (id, library_id, title, path, media_type, format, series, volume)
      VALUES (?, 'tv', 'Elsewhere', '/tmp/tv/elsewhere.mkv', 'show', 'mkv', 'Shogun', 1.001)`, [OTHER]);
    await db.run("INSERT INTO item_visibility (item_id, user_id, hidden_by) VALUES (?, NULL, 'admin')", [HIDDEN]);
    await db.run("INSERT INTO series_settings (id, library_id, series_name, reading_direction) VALUES ('ss1', 'tv2', 'Shogun', 'rtl')");
    await db.run("INSERT INTO kids_titles (id, library_id, series) VALUES ('k1', 'tv2', 'Shogun')");
    // Someone else hid the show, here and in every library.
    await db.run("INSERT INTO users (id, username, password_hash, role) VALUES ('viewer-1', 'viewer-1', 'x', 'viewer')");
    await db.run("INSERT INTO user_hidden_rules (id, user_id, kind, library_id, value) VALUES ('h1', 'viewer-1', 'series', 'tv2', 'shogun')");
    await db.run("INSERT INTO user_hidden_rules (id, user_id, kind, library_id, value) VALUES ('h2', 'viewer-1', 'series', '', 'Shogun')");

    const { series } = await get(`/items/series/Shogun?library=tv2`);
    assert.deepEqual(series.volumes.map((v) => v.id).sort(), [A, B]);
    const res = await post('/metadata/apply-series', { applyToIds: series.volumes.map((v) => v.id), series: 'Shōgun (2024)' });
    assert.equal(res.status, 200, await res.clone().text());

    for (const itemId of [A, B, HIDDEN, EXTRA]) {
      const stored = await row(itemId);
      assert.equal(stored.series, 'Shōgun (2024)', itemId);
      assert.ok(JSON.parse(stored.locked_fields).includes('series'));
    }
    assert.equal((await row(OTHER)).series, 'Shogun');
    assert.deepEqual(await db.all("SELECT series_name, reading_direction FROM series_settings WHERE library_id = 'tv2'"), [{ series_name: 'Shōgun (2024)', reading_direction: 'rtl' }]);
    assert.deepEqual(await db.all("SELECT series FROM kids_titles WHERE library_id = 'tv2'"), [{ series: 'Shōgun (2024)' }]);
    const rules = await db.all("SELECT library_id, value FROM user_hidden_rules WHERE user_id = 'viewer-1' AND kind = 'series' ORDER BY library_id");
    assert.deepEqual(rules, [{ library_id: '', value: 'Shogun' }, { library_id: 'tv2', value: 'Shōgun (2024)' }]);
  });

  test('renaming some entries of a series leaves the rest and its settings alone', async () => {
    const [A, B] = ['a', 'b'].map((c) => c.repeat(32));
    const res = await post('/metadata/apply-series', { applyToIds: [A], series: 'Split Off' });
    assert.equal(res.status, 200);
    assert.deepEqual([(await row(A)).series, (await row(B)).series], ['Split Off', 'Shōgun (2024)']);
    assert.equal((await db.get("SELECT COUNT(*) n FROM series_settings WHERE library_id = 'tv2' AND series_name = 'Shōgun (2024)'")).n, 1);
    assert.equal((await db.get("SELECT COUNT(*) n FROM kids_titles WHERE library_id = 'tv2' AND series = 'Shōgun (2024)'")).n, 1);
  });

  test('a series save takes a bounded number of ids', async () => {
    const res = await post('/metadata/apply-series', { applyToIds: Array.from({ length: 5001 }, (_, i) => String(i)), status: 'Ended' });
    assert.equal(res.status, 400);
  });

  test('tidying titles leaves a locked release date empty', async () => {
    await post(`/metadata/apply/${MOVIE}`, { title: 'Frame.Film.2019.1080p.BluRay', releaseDate: '', locks: { title: false } });
    const res = await post('/metadata/admin/batch-clean-titles', { itemIds: [MOVIE] });
    assert.equal((await res.json()).updatedCount, 1);
    const stored = await row(MOVIE);
    assert.deepEqual([stored.title, stored.release_date], ['Frame Film', null]);
    await post(`/metadata/apply/${MOVIE}`, { locks: { releaseDate: false } });
  });

  test('tidying titles leaves a locked title alone', async () => {
    await post(`/metadata/apply/${MOVIE}`, { title: 'Frame.Film.2019.1080p.BluRay' });
    let res = await post('/metadata/admin/batch-clean-titles', { itemIds: [MOVIE] });
    assert.equal((await res.json()).updatedCount, 0);
    assert.equal((await row(MOVIE)).title, 'Frame.Film.2019.1080p.BluRay');

    await post(`/metadata/apply/${MOVIE}`, { locks: { title: false } });
    res = await post('/metadata/admin/batch-clean-titles', { itemIds: [MOVIE] });
    assert.equal((await res.json()).updatedCount, 1);
    assert.equal((await row(MOVIE)).title, 'Frame Film');
  });
  test('the admin list sorts by title, date added or last edit, and says which it used', async () => {
    await db.run("UPDATE items SET created_at = '2020-01-01 00:00:00', metadata_updated_at = '2020-01-01 00:00:00.000' WHERE library_id = 'films'");
    await db.run("UPDATE items SET created_at = '2024-01-01 00:00:00' WHERE id = ?", [SAGA_2]);
    await db.run("UPDATE items SET metadata_updated_at = '2025-01-01 00:00:00.000' WHERE id = ?", [SAGA_1]);
    const ids = (list) => list.items.map((i) => i.id);

    const byTitle = await get('/metadata/admin/items?libraryId=films');
    assert.equal(byTitle.sort, 'title');
    assert.deepEqual(byTitle.items.map((i) => i.title), [...byTitle.items.map((i) => i.title)].sort((a, b) => a.localeCompare(b)));
    assert.equal(ids(await get('/metadata/admin/items?libraryId=films&sort=added'))[0], SAGA_2);
    assert.equal(ids(await get('/metadata/admin/items?libraryId=films&sort=edited'))[0], SAGA_1);
    assert.equal((await get('/metadata/admin/items?libraryId=films&sort=constructor')).sort, 'title');
  });
});
