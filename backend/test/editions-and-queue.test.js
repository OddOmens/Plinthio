import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';
import { normalizeTitle, authorKey, matchKeys, mapPosition, progressPercent } from '../src/services/companions.js';
import { cleanChapters } from '../src/routes/editions.js';
import { fetchAudibleChapters } from '../src/services/audible.js';

describe('edition matching helpers', () => {
  test('titles lose edition noise, authors compare by name words', () => {
    assert.equal(normalizeTitle('The Way of Kings (Unabridged)'), 'way of kings');
    assert.equal(normalizeTitle('Piranesi: A Novel'), 'piranesi');
    assert.equal(normalizeTitle('Les Misérables'), 'les miserables');
    assert.equal(authorKey('Le Guin, Ursula K.'), authorKey('Ursula K. Le Guin'));
    assert.equal(authorKey('Neil Gaiman & Terry Pratchett'), authorKey('Terry Pratchett, Neil Gaiman'));
    assert.ok(matchKeys({ title: 'Dune: Deluxe Edition', author: 'Frank Herbert' }).includes(matchKeys({ title: 'Dune', author: 'Herbert, Frank' })[0]));
  });

  test('positions map by share, snapping back to a chapter that just began', () => {
    const audio = { media_type: 'audiobook', duration: 10000 };
    assert.deepEqual(mapPosition(50, audio), { seconds: 5000, percent: 50 });
    const chapters = [{ start: 0 }, { start: 4950 }, { start: 6000 }];
    assert.deepEqual(mapPosition(50, audio, chapters), { seconds: 4950, percent: 49.5 }, 'chapter began 50 s earlier: start it');
    assert.equal(mapPosition(58, audio, chapters).seconds, 5800, 'chapter began 850 s earlier: stay put');
    assert.deepEqual(mapPosition(150, { media_type: 'book' }), { percent: 100 });
    assert.equal(progressPercent(audio, { current_time: 2500 }), 25);
    assert.equal(progressPercent({ media_type: 'book' }, { progress_percent: 12.5 }), 12.5);
    assert.equal(progressPercent(audio, { is_finished: 1 }), 100);
  });

  test('chapters are checked, ordered, and end where the next begins', () => {
    const { chapters } = cleanChapters([{ title: 'Two', start: 600 }, { title: '', start: 0 }], 1200);
    assert.deepEqual(chapters, [
      { index: 0, title: 'Chapter 2', start: 0, end: 600 },
      { index: 1, title: 'Two', start: 600, end: 1200 }
    ]);
    assert.ok(cleanChapters([], 100).error);
    assert.ok(cleanChapters([{ start: 150 }], 100).error, 'past the end');
    assert.ok(cleanChapters([{ start: 1 }, { start: 1 }], 100).error, 'duplicate start');
    assert.ok(cleanChapters([{ start: -1 }], 100).error);
  });

  test('Audnexus chapters become seconds; a bad ASIN asks nothing', async () => {
    const realFetch = globalThis.fetch;
    let asked = 0;
    globalThis.fetch = async (url) => {
      asked++;
      assert.match(String(url), /api\.audnex\.us\/books\/B0TESTASIN\/chapters\?region=uk/);
      return new Response(JSON.stringify({
        runtimeLengthMs: 7200000,
        chapters: [
          { title: 'Opening Credits', startOffsetMs: 0, lengthMs: 30000 },
          { title: 'Chapter 1', startOffsetMs: 30000, lengthMs: 3570000 },
          { title: 'Chapter 2', startOffsetMs: 3600000, lengthMs: 3600000 }
        ]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    try {
      const found = await fetchAudibleChapters('b0testasin', { region: 'uk' });
      assert.equal(found.runtime, 7200);
      assert.deepEqual(found.chapters.map((c) => [c.title, c.start, c.end]), [['Opening Credits', 0, 30], ['Chapter 1', 30, 3600], ['Chapter 2', 3600, 7200]]);
      assert.equal(await fetchAudibleChapters('../../etc'), null);
      assert.equal(asked, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('linked editions, chapters and Up Next', () => {
  let server;
  let token;
  let ids;
  let viewerToken;

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    const books = await insertRows(server.dataDir, {
      library: { type: 'books' },
      items: [
        { key: 'kings-book', title: 'The Way of Kings', author: 'Brandon Sanderson', media_type: 'book', total_pages: 1000 },
        { key: 'dune-book-1', title: 'Dune', author: 'Frank Herbert', media_type: 'book' },
        { key: 'dune-book-2', title: 'Dune', author: 'Frank Herbert', media_type: 'book', format: 'pdf' },
        { key: 'isbn-book', title: 'Different Title', author: 'X', isbn: '9780000000001', media_type: 'book' }
      ]
    });
    const audio = await insertRows(server.dataDir, {
      library: { type: 'audiobooks' },
      items: [
        { key: 'kings-audio', title: 'The Way of Kings (Unabridged)', author: 'Sanderson, Brandon', media_type: 'audiobook', format: 'm4b', duration: 10000 },
        { key: 'dune-audio', title: 'Dune', author: 'Frank Herbert', media_type: 'audiobook', format: 'm4b', duration: 5000 },
        { key: 'isbn-audio', title: 'Another Title', author: 'Y', isbn: '9780000000001', media_type: 'audiobook', format: 'mp3', duration: 3000 },
        { key: 'lone-audio', title: 'Lonely', author: 'Z', media_type: 'audiobook', format: 'mp3', duration: 600 }
      ]
    });
    ids = { ...books.ids, ...audio.ids };
    await call(server.baseUrl, token, 'POST', '/users', { username: 'viewer2', password: 'viewer-password-2', role: 'viewer' });
    const login = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'viewer2', password: 'viewer-password-2' }) });
    viewerToken = (await login.json()).token;
  });

  after(async () => { await server.stop(); });

  test('matching links one-to-one pairs only, by title or ISBN', async () => {
    const forbidden = await call(server.baseUrl, viewerToken, 'POST', '/items/companions/match');
    assert.equal(forbidden.status, 403);
    const res = await call(server.baseUrl, token, 'POST', '/items/companions/match');
    assert.equal(res.body.linked, 2);
    const kings = await call(server.baseUrl, token, 'GET', `/items/${ids['kings-book']}`);
    assert.equal(kings.body.item.companion.id, ids['kings-audio']);
    const isbn = await call(server.baseUrl, token, 'GET', `/items/${ids['isbn-audio']}`);
    assert.equal(isbn.body.item.companion.id, ids['isbn-book']);
    const dune = await call(server.baseUrl, token, 'GET', `/items/${ids['dune-audio']}`);
    assert.equal(dune.body.item.companion, null, 'two ebooks of Dune: no guess');
    const again = await call(server.baseUrl, token, 'POST', '/items/companions/match');
    assert.equal(again.body.linked, 0);
  });

  test('the companion answers with the mapped place, and handoff saves it', async () => {
    await call(server.baseUrl, viewerToken, 'POST', `/progress/${ids['kings-book']}`, { currentPage: 400, totalPages: 1000, progressPercent: 40 });
    const res = await call(server.baseUrl, viewerToken, 'GET', `/items/${ids['kings-book']}/companion`);
    assert.equal(res.status, 200);
    assert.equal(res.body.companion.id, ids['kings-audio']);
    assert.equal(res.body.fromPercent, 40);
    assert.deepEqual(res.body.position, { seconds: 4000, percent: 40 });
    assert.equal(res.body.thisIsNewer, true);

    const hand = await call(server.baseUrl, viewerToken, 'POST', `/items/${ids['kings-book']}/companion/handoff`);
    assert.equal(hand.status, 200);
    const audio = await call(server.baseUrl, viewerToken, 'GET', `/items/${ids['kings-audio']}`);
    assert.equal(audio.body.item.current_time, 4000);

    // And back: 75% through the audio lands 75% through the book, without a stale cfi.
    await call(server.baseUrl, viewerToken, 'POST', `/items/${ids['kings-audio']}/companion/handoff`, { percent: 75 });
    const book = await call(server.baseUrl, viewerToken, 'GET', `/items/${ids['kings-book']}`);
    assert.equal(book.body.item.progress_percent, 75);
    assert.equal(book.body.item.current_page, 750);
    assert.equal(book.body.item.current_page_cfi, null);

    const bad = await call(server.baseUrl, viewerToken, 'POST', `/items/${ids['kings-book']}/companion/handoff`, { percent: 900 });
    assert.equal(bad.status, 400);
    const none = await call(server.baseUrl, viewerToken, 'GET', `/items/${ids['lone-audio']}/companion`);
    assert.equal(none.body.companion, null);
  });

  test('editors link and unlink by hand; an unlink sticks through matching', async () => {
    const asViewer = await call(server.baseUrl, viewerToken, 'PUT', `/items/${ids['dune-audio']}/companion`, { itemId: ids['dune-book-1'] });
    assert.equal(asViewer.status, 403);
    const twoAudio = await call(server.baseUrl, token, 'PUT', `/items/${ids['dune-audio']}/companion`, { itemId: ids['lone-audio'] });
    assert.equal(twoAudio.status, 400);
    const link = await call(server.baseUrl, token, 'PUT', `/items/${ids['dune-audio']}/companion`, { itemId: ids['dune-book-1'] });
    assert.equal(link.status, 200);
    const clash = await call(server.baseUrl, token, 'PUT', `/items/${ids['dune-book-2']}/companion`, { itemId: ids['dune-audio'] });
    assert.equal(clash.body.code, 'P510');

    const unlink = await call(server.baseUrl, token, 'DELETE', `/items/${ids['kings-audio']}/companion`);
    assert.equal(unlink.status, 200);
    await call(server.baseUrl, token, 'POST', '/items/companions/match');
    const kings = await call(server.baseUrl, token, 'GET', `/items/${ids['kings-book']}`);
    assert.equal(kings.body.item.companion, null, 'the matcher must not relink what an editor unlinked');
    // Linking by hand again is allowed.
    const relink = await call(server.baseUrl, token, 'PUT', `/items/${ids['kings-book']}/companion`, { itemId: ids['kings-audio'] });
    assert.equal(relink.status, 200);
  });

  test('a hidden companion is not revealed', async () => {
    const db = await openDb(server.dataDir);
    const admin = await db.get("SELECT id FROM users WHERE username = 'admin'");
    await db.run('INSERT INTO item_visibility (item_id, user_id, hidden_by) VALUES (?, NULL, ?)', [ids['isbn-book'], admin.id]);
    await db.close();
    const res = await call(server.baseUrl, viewerToken, 'GET', `/items/${ids['isbn-audio']}`);
    assert.equal(res.body.item.companion, null);
    const comp = await call(server.baseUrl, viewerToken, 'GET', `/items/${ids['isbn-audio']}/companion`);
    assert.equal(comp.body.companion, null);
  });

  test('fixed chapters replace the file\'s until reset', async () => {
    const id = ids['dune-audio'];
    const asViewer = await call(server.baseUrl, viewerToken, 'PUT', `/items/${id}/chapters`, { chapters: [{ title: 'A', start: 0 }] });
    assert.equal(asViewer.status, 403);
    const onBook = await call(server.baseUrl, token, 'PUT', `/items/${ids['dune-book-1']}/chapters`, { chapters: [{ title: 'A', start: 0 }] });
    assert.equal(onBook.status, 400);
    const put = await call(server.baseUrl, token, 'PUT', `/items/${id}/chapters`, { chapters: [{ title: 'Part One', start: 0 }, { title: 'Part Two', start: 2500 }] });
    assert.equal(put.status, 200);
    const got = await call(server.baseUrl, viewerToken, 'GET', `/items/${id}/chapters`);
    assert.equal(got.body.source, 'manual');
    assert.deepEqual(got.body.chapters.map((c) => [c.title, c.start, c.end]), [['Part One', 0, 2500], ['Part Two', 2500, 5000]]);
    const reset = await call(server.baseUrl, token, 'DELETE', `/items/${id}/chapters`);
    assert.equal(reset.status, 200);
    const after = await call(server.baseUrl, viewerToken, 'GET', `/items/${id}/chapters`);
    assert.equal(after.body.source, 'file');
    const badAsin = await call(server.baseUrl, token, 'POST', `/items/${id}/chapters/audible`, { asin: 'not-an-asin!' });
    assert.equal(badAsin.body.code, 'P405');
  });

  test('Up Next: add, add next, reorder, pop, remove, clear', async () => {
    const q = (method, path = '', body) => call(server.baseUrl, viewerToken, method, `/queue${path}`, body);
    assert.deepEqual((await q('GET')).body.items, []);
    const notAudio = await q('POST', '', { itemId: ids['dune-book-1'] });
    assert.equal(notAudio.status, 400);
    await q('POST', '', { itemId: ids['dune-audio'] });
    await q('POST', '', { itemId: ids['lone-audio'] });
    const front = await q('POST', '', { itemId: ids['kings-audio'], next: true });
    assert.deepEqual(front.body.items.map((i) => i.id), [ids['kings-audio'], ids['dune-audio'], ids['lone-audio']]);

    const reordered = await q('PUT', '', { itemIds: [ids['lone-audio'], ids['kings-audio'], ids['dune-audio']] });
    assert.deepEqual(reordered.body.items.map((i) => i.id), [ids['lone-audio'], ids['kings-audio'], ids['dune-audio']]);

    const popped = await q('POST', '/pop', { after: ids['kings-audio'] });
    assert.equal(popped.body.item.id, ids['lone-audio']);
    assert.equal(popped.body.remaining, 1, 'the one that ended was dropped too');

    // Someone else's queue is their own.
    const adminQueue = await call(server.baseUrl, token, 'GET', '/queue');
    assert.deepEqual(adminQueue.body.items, []);

    const removed = await q('DELETE', `/${ids['dune-audio']}`);
    assert.deepEqual(removed.body.items, []);
    await q('POST', '', { itemId: ids['dune-audio'] });
    await q('DELETE');
    assert.deepEqual((await q('GET')).body.items, []);
    const empty = await q('POST', '/pop');
    assert.equal(empty.body.item, null);
  });

  test('playback speed is saved up to 4×', async () => {
    await call(server.baseUrl, viewerToken, 'POST', `/progress/${ids['lone-audio']}`, { currentTime: 10, duration: 600, progressPercent: 1, playbackRate: 3.5 });
    const db = await openDb(server.dataDir);
    const row = await db.get('SELECT playback_rate FROM user_progress WHERE item_id = ?', [ids['lone-audio']]);
    await db.close();
    assert.equal(row.playback_rate, 3.5);
  });
});
