import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';
import { parseCsv, toCsv, readHistoryCsv, hardcoverPushBook, hardcoverMe } from '../src/services/readingImport.js';

const GOODREADS = `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies
1,"The Way of Kings (The Stormlight Archive, #1)",Brandon Sanderson,"Sanderson, Brandon",,"=""0765326353""","=""9780765326355""",5,4.65,Tor,Hardcover,1007,2010,2010,2023/05/04,2023/01/01,,,read,"Loved it, ""truly""
two lines",,,1,0
2,Piranesi,Susanna Clarke,"Clarke, Susanna",,"=""""","=""""",0,4.2,Bloomsbury,Hardcover,272,2020,2020,,2023/02/02,to-read,to-read (#1),to-read,,,,0,0
3,Not In Library,Nobody,"Nobody",,"=""""","=""""",4,3.0,X,Paperback,100,2001,2001,2022/01/01,2022/01/01,,,read,,,,1,0
4,Dune,Frank Herbert,"Herbert, Frank",,"=""""","=""""",0,4.3,Ace,Paperback,600,1965,1965,,2023/03/03,,,to-read,,,,0,0
`;

const STORYGRAPH = `Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Moods,Pace,Character- or Plot-Driven?,Strong Character Development?,Loveable Characters?,Diverse Characters?,Flawed Characters?,Star Rating,Review,Content Warnings,Content Warning Description,Tags,Owned?
Piranesi,Susanna Clarke,,9781635575637,digital,read,2023/04/01,2023/04/10,2023/04/01-2023/04/10,1,,,,,,,,4.25,,,,,No
`;

describe('CSV handling', () => {
  test('quotes, doubled quotes and line breaks survive a round trip', () => {
    const rows = [['a', 'b,c', 'say "hi"', 'two\nlines', '']];
    assert.deepEqual(parseCsv(toCsv(rows)), rows);
  });

  test('Goodreads export: ISBNs unwrapped, shelves and ratings read', () => {
    const books = readHistoryCsv(GOODREADS);
    assert.equal(books.length, 4);
    assert.deepEqual(books[0], { title: 'The Way of Kings (The Stormlight Archive, #1)', author: 'Brandon Sanderson', isbn: '9780765326355', rating: 5, shelf: 'read', dateRead: '2023-05-04' });
    assert.equal(books[1].shelf, 'want');
    assert.equal(books[1].rating, null);
    assert.equal(books[1].isbn, null);
  });

  test('StoryGraph export: quarter stars round to halves', () => {
    const [book] = readHistoryCsv(STORYGRAPH);
    assert.equal(book.rating, 4.5);
    assert.equal(book.shelf, 'read');
    assert.equal(book.isbn, '9781635575637');
  });

  test('a file without a title column is not a reading history', () => {
    assert.equal(readHistoryCsv('Name,Value\na,b\n'), null);
    assert.equal(readHistoryCsv(''), null);
  });
});

describe('Hardcover', () => {
  test('a book is found by ISBN and marked read with its rating', async () => {
    const real = globalThis.fetch;
    const sent = [];
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      sent.push({ url: String(url), auth: options.headers.authorization, body });
      if (/editions/.test(body.query)) return Response.json({ data: { editions: body.variables.isbn === '9780765326355' ? [{ id: 11, book_id: 22 }] : [] } });
      if (/insert_user_book/.test(body.query)) return Response.json({ data: { insert_user_book: { id: 1, error: null } } });
      if (/me/.test(body.query)) return Response.json({ data: { me: [{ id: 5, username: 'reader' }] } });
      return Response.json({ errors: [{ message: 'unexpected' }] });
    };
    try {
      assert.deepEqual(await hardcoverMe('tok'), { id: 5, username: 'reader' });
      assert.equal(await hardcoverPushBook('tok', { isbn: '9780765326355', status: 'read', rating: 4.5 }), true);
      assert.equal(sent[1].url, 'https://api.hardcover.app/v1/graphql');
      assert.equal(sent[1].auth, 'Bearer tok');
      assert.deepEqual(sent[2].body.variables.object, { book_id: 22, edition_id: 11, status_id: 3, rating: 4.5 });
      assert.equal(await hardcoverPushBook('tok', { isbn: '9780000000002', status: 'read' }), false);
    } finally {
      globalThis.fetch = real;
    }
  });

  test('a refused token is P406', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response('no', { status: 401 });
    try {
      await assert.rejects(hardcoverMe('bad'), (e) => e.plinthioCode === 'P406');
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('reading goals, import and export', () => {
  let server;
  let token;
  let ids;

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        { key: 'kings', title: 'The Way of Kings', author: 'Brandon Sanderson', isbn: '9780765326355', total_pages: 1000 },
        { key: 'piranesi', title: 'Piranesi', author: 'Clarke, Susanna' },
        { key: 'dune', title: 'Dune', author: 'Frank Herbert' }
      ]
    }));
  });

  after(async () => { await server.stop(); });

  test('a dry run reports and changes nothing', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/reading/import', { csv: GOODREADS, dryRun: true });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual({ ...res.body, unmatched: res.body.unmatched.map((u) => u.title) }, {
      rows: 4, matched: 3, rated: 1, finished: 1, wantToRead: 2, unmatched: ['Not In Library'], dryRun: true, listId: null
    });
    const lists = await call(server.baseUrl, token, 'GET', '/collections?type=readlist');
    assert.equal(lists.body.collections.length, 0);
  });

  test('importing rates, finishes, and fills a Want to Read list', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/reading/import', { csv: GOODREADS });
    assert.equal(res.body.finished, 1);
    const kings = await call(server.baseUrl, token, 'GET', `/items/${ids.kings}`);
    assert.equal(kings.body.item.is_finished, 1);
    assert.equal(kings.body.item.user_rating, 5);
    const list = await call(server.baseUrl, token, 'GET', `/collections/${res.body.listId}`);
    assert.equal(list.body.collection.name, 'Want to Read');
    assert.deepEqual(list.body.items.map((i) => i.title).sort(), ['Dune', 'Piranesi']);

    // The finish counts toward the year it was read.
    const goal2023 = await call(server.baseUrl, token, 'GET', '/reading/goal?year=2023');
    assert.equal(goal2023.body.progress.books, 1);

    // Importing again changes nothing more.
    const again = await call(server.baseUrl, token, 'POST', '/reading/import', { csv: GOODREADS });
    assert.equal(again.body.finished, 0);
    const listAgain = await call(server.baseUrl, token, 'GET', `/collections/${res.body.listId}`);
    assert.equal(listAgain.body.items.length, 2);
  });

  test('a file that is not an export is P509', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/reading/import', { csv: 'hello,world\n1,2\n' });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'P509');
  });

  test('a multipart upload works too', async () => {
    const form = new FormData();
    form.append('file', new Blob([STORYGRAPH], { type: 'text/csv' }), 'storygraph.csv');
    form.append('dryRun', 'true');
    const res = await fetch(`${server.baseUrl}/api/reading/import`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.matched, 1);
    assert.equal(body.rated, 1);
  });

  test('export writes a Goodreads CSV that imports back', async () => {
    const res = await fetch(`${server.baseUrl}/api/reading/export.csv`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    const text = await res.text();
    const books = readHistoryCsv(text);
    const kings = books.find((b) => b.title === 'The Way of Kings');
    assert.equal(kings.shelf, 'read');
    assert.equal(kings.rating, 5);
    assert.equal(kings.isbn, '9780765326355');
    assert.ok(books.some((b) => b.title === 'Dune' && b.shelf === 'want'));
  });

  test('a yearly goal shows progress and pace', async () => {
    const year = new Date().getUTCFullYear();
    const set = await call(server.baseUrl, token, 'PUT', '/reading/goal', { year, books: 24, hours: 100 });
    assert.equal(set.status, 200);
    assert.deepEqual(set.body.goal, { books: 24, hours: 100 });
    assert.equal(typeof set.body.expectedByNow, 'number');
    // Read something to the end this year (marking it read without reading doesn't count).
    await call(server.baseUrl, token, 'POST', `/progress/${ids.piranesi}`, { isFinished: true, mark: true });
    assert.equal((await call(server.baseUrl, token, 'GET', '/reading/goal')).body.progress.books, 0);
    await call(server.baseUrl, token, 'POST', `/progress/${ids.dune}`, { currentPage: 10, totalPages: 10 });
    const now = await call(server.baseUrl, token, 'GET', '/reading/goal');
    assert.equal(now.body.progress.books, 1);
    assert.equal(now.body.finished[0].itemId, ids.dune);

    const bad = await call(server.baseUrl, token, 'PUT', '/reading/goal', { year, books: 2.5 });
    assert.equal(bad.status, 400);
    const cleared = await call(server.baseUrl, token, 'PUT', '/reading/goal', { year, books: 0, hours: null });
    assert.deepEqual(cleared.body.goal, { books: null, hours: null });
  });

  test('Hardcover: status without a token, and a token is never returned', async () => {
    const status = await call(server.baseUrl, token, 'GET', '/reading/hardcover');
    assert.deepEqual(status.body, { connected: false, username: null, lastSyncAt: null, lastError: null, syncedCount: 0 });
    const db = await openDb(server.dataDir);
    const me = await db.get("SELECT id FROM users WHERE username = 'admin'");
    await db.run("INSERT INTO user_integrations (user_id, service, token, settings) VALUES (?, 'hardcover', 'secret-token', '{\"username\":\"reader\"}')", [me.id]);
    await db.close();
    const connected = await call(server.baseUrl, token, 'GET', '/reading/hardcover');
    assert.equal(connected.body.connected, true);
    assert.equal(connected.body.username, 'reader');
    assert.ok(!JSON.stringify(connected.body).includes('secret-token'));
    const off = await call(server.baseUrl, token, 'DELETE', '/reading/hardcover');
    assert.equal(off.body.connected, false);
  });
});
