import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call } from './helpers/rows.js';

// Every library filled by hand has the same abilities, whatever type older clients made it
// as; the category is only a media scope.
describe('libraries filled by hand', () => {
  let server;
  let token;
  let ids;

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    ({ ids } = await insertRows(server.dataDir, {
      library: { type: 'books' },
      items: [
        { key: 'film', title: 'A Film', media_type: 'movie', format: 'mkv' },
        { key: 'novel', title: 'A Novel', media_type: 'book', format: 'epub' }
      ]
    }));
  });

  after(async () => { await server.stop(); });

  const api = (method, path, body) => call(server.baseUrl, token, method, path, body);
  const make = async (body) => {
    const res = await api('POST', '/collections', body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.collection;
  };
  const external = (mediaType, externalId, title) => ({ mediaType, source: 'tmdb', externalId, title, coverUrl: 'https://image.example/poster.jpg' });

  test('old clients that send no category still get a reading list', async () => {
    const list = await make({ name: 'To read', type: 'readlist' });
    assert.equal(list.type, 'readlist');
    assert.equal(list.category, 'read');
    const smart = await make({ name: 'Unread', type: 'smart', rules: {} });
    assert.equal(smart.category, 'read');
    const nulled = await make({ name: 'Also to read', type: 'readlist', category: null });
    assert.equal(nulled.category, 'read');
  });

  test("category 'all' makes a library for any media", async () => {
    const plain = await make({ name: 'Anything', category: 'all' });
    assert.equal(plain.type, 'collection');
    assert.equal(plain.category, null);

    // Stored as a collection: a readlist's empty category is filled in as 'read' on startup.
    const list = await make({ name: 'Any list', type: 'readlist', category: 'all' });
    assert.equal(list.type, 'collection');
    assert.equal(list.category, null);

    const smart = await make({ name: 'Everything unread', type: 'smart', category: 'all', rules: { conditions: [{ field: 'progress', op: 'is', value: 'unread' }] } });
    assert.equal(smart.type, 'smart');
    assert.equal(smart.category, null);
    const opened = await api('GET', `/collections/${smart.id}`);
    assert.deepEqual(opened.body.items.map((i) => i.id).sort(), [ids.film, ids.novel].sort());

    const bad = await api('POST', '/collections', { name: 'Nope', category: 'everything' });
    assert.equal(bad.status, 400);
  });

  test('a collection keeps titles not on the server, in one order with its titles', async () => {
    const lib = await make({ name: 'Date night' });
    assert.equal((await api('POST', `/collections/${lib.id}/items`, { itemId: ids.novel })).status, 200);
    const film = await api('POST', `/collections/${lib.id}/external`, external('movie', '603', 'The Matrix'));
    assert.equal(film.status, 201, JSON.stringify(film.body));
    assert.equal((await api('POST', `/collections/${lib.id}/items`, { itemId: ids.film })).status, 200);

    let opened = await api('GET', `/collections/${lib.id}`);
    assert.deepEqual(opened.body.entries.map((e) => e.kind), ['item', 'external', 'item']);

    const reversed = [...opened.body.entries].reverse().map((e) => ({ kind: e.kind, id: e.id }));
    assert.equal((await api('PUT', `/collections/${lib.id}/reorder`, { entries: reversed })).status, 200);
    opened = await api('GET', `/collections/${lib.id}`);
    assert.deepEqual(opened.body.entries.map((e) => e.id), reversed.map((e) => e.id));

    const again = await api('POST', `/collections/${lib.id}/external`, external('movie', '603', 'The Matrix'));
    assert.equal(again.body.code, 'P502');
    const unknownType = await api('POST', `/collections/${lib.id}/external`, external('hologram', '1', 'Odd'));
    assert.equal(unknownType.status, 400);

    assert.equal((await api('DELETE', `/collections/${lib.id}/external/${film.body.id}`)).status, 200);
    opened = await api('GET', `/collections/${lib.id}`);
    assert.equal(opened.body.entries.length, 2);
  });

  test('a collection with a media scope takes only that kind, on the server or not', async () => {
    const lib = await make({ name: 'Films only', type: 'collection', category: 'movies' });
    assert.equal(lib.category, 'movies');
    assert.equal((await api('POST', `/collections/${lib.id}/items`, { itemId: ids.film })).status, 200);
    assert.equal((await api('POST', `/collections/${lib.id}/items`, { itemId: ids.novel })).body.code, 'P501');
    assert.equal((await api('POST', `/collections/${lib.id}/external`, external('show', '1399', 'A Show'))).body.code, 'P501');

    const forNovel = await api('GET', `/collections/for-item/${ids.novel}`);
    assert.ok(!forNovel.body.folders.some((f) => f.id === lib.id));
    const forFilm = await api('GET', `/collections/for-item/${ids.film}`);
    assert.equal(forFilm.body.folders.find((f) => f.id === lib.id).in_collection, 1);
  });

  test('for-external says which libraries hold a title not on the server', async () => {
    const watch = await make({ name: 'Watchlist' });
    const reads = await make({ name: 'Reads', type: 'readlist', category: 'read' });
    const added = await api('POST', `/collections/${watch.id}/external`, external('movie', '27205', 'Inception'));

    const res = await api('GET', '/collections/for-external?source=tmdb&externalId=27205&mediaType=movie');
    assert.equal(res.status, 200);
    const row = res.body.folders.find((f) => f.id === watch.id);
    assert.equal(row.in_collection, 1);
    assert.equal(row.entry_id, added.body.id);
    assert.ok(!res.body.folders.some((f) => f.id === reads.id), 'a reading library is no place for a film');
    assert.ok(!res.body.folders.some((f) => f.type === 'smart'));

    assert.equal((await api('GET', '/collections/for-external?source=tmdb')).status, 400);
  });

  test('every library comes back in one call with artwork and what it holds', async () => {
    const lib = await make({ name: 'Mixed bag' });
    await api('POST', `/collections/${lib.id}/items`, { itemId: ids.novel });
    await api('POST', `/collections/${lib.id}/external`, external('show', '1396', 'A Chemistry Show'));

    const res = await api('GET', '/collections');
    assert.equal(res.status, 200);
    const types = new Set(res.body.collections.map((c) => c.type));
    assert.ok(types.has('collection') && types.has('readlist') && types.has('smart'));
    const mixed = res.body.collections.find((c) => c.id === lib.id);
    assert.equal(mixed.item_count, 2);
    assert.equal(mixed.previews.length, 2);
    assert.deepEqual([...mixed.media_types].sort(), ['book', 'show']);
    const smart = res.body.collections.find((c) => c.name === 'Everything unread');
    assert.deepEqual([...smart.media_types].sort(), ['book', 'movie']);

    // Older calls by type still answer as before.
    const lists = await api('GET', '/collections?type=readlist&category=read');
    assert.ok(lists.body.collections.every((c) => c.type === 'readlist' && c.category === 'read'));
  });

  test('the OPDS reading lists feed has every library for reading, whatever type made it', async () => {
    await make({ name: 'Bedside stack', type: 'collection', category: 'read' });
    await make({ name: 'Cinema nights', type: 'collection', category: 'movies' });
    const res = await fetch(`${server.baseUrl}/api/opds/readlists`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    const xml = await res.text();
    assert.match(xml, /Bedside stack/);
    assert.match(xml, /To read/);
    assert.doesNotMatch(xml, /Cinema nights/);
    assert.doesNotMatch(xml, /Mixed bag/);
  });
  test('the reading export takes the books from libraries for any media', async () => {
    const mixed = await make({ name: 'Weekend', category: 'all' });
    assert.ok((await api('POST', `/collections/${mixed.id}/items`, { itemId: ids.novel })).status < 300);
    assert.ok((await api('POST', `/collections/${mixed.id}/items`, { itemId: ids.film })).status < 300);
    assert.ok((await api('POST', `/collections/${mixed.id}/external`, { mediaType: 'book', source: 'openlibrary', externalId: 'OL1W', title: 'Wanted Book' })).status < 300);
    assert.ok((await api('POST', `/collections/${mixed.id}/external`, external('movie', '77', 'Wanted Film'))).status < 300);
    const res = await fetch(`${server.baseUrl}/api/reading/export.csv`, { headers: { authorization: `Bearer ${token}` } });
    const csv = await res.text();
    assert.match(csv, /A Novel/);
    assert.match(csv, /Wanted Book/);
    assert.doesNotMatch(csv, /A Film/);
    assert.doesNotMatch(csv, /Wanted Film/);
  });
});
