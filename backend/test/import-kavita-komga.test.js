import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';

// Kavita and Komga, each played by a small server on 127.0.0.1 that answers the way their
// OpenAPI specs say. The fixtures are a made-up library; none of it is anyone's real data.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-kk-'));
process.env.DATA_DIR = scratch;
const { SOURCES, sourceList } = await import('../src/services/import/index.js');
const { openServer } = await import('../src/services/import/sources/_remote.js');
const { allPages, utcTime } = await import('../src/services/import/sources/_kavita-komga.js');
const { normalizeBundle } = await import('../src/services/import/model.js');

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import');
const KAVITA = JSON.parse(fs.readFileSync(path.join(fixtures, 'kavita/server.json'), 'utf8'));
const KOMGA = JSON.parse(fs.readFileSync(path.join(fixtures, 'komga/server.json'), 'utf8'));

const KAVITA_KEY = 'kavita-auth-key-7f3a';
const KAVITA_TOKEN = 'jwt.for.reader';
const KOMGA_KEY = 'komga-api-key-91c2';
const KOMGA_EMAIL = 'reader@example.org';
const KOMGA_PASSWORD = 'komga-password-5d1e';

const admin = { id: 'a1', role: 'admin' };
const noApprovedHosts = { get: async () => ({ value: '[]' }) };

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      try { resolve(text ? JSON.parse(text) : null); } catch { resolve(text); }
    });
  });
}

async function listen(handler) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const body = await readBody(req);
    const send = (status, value, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(value === undefined ? '' : JSON.stringify(value));
    };
    handler({ req, url, body, send });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

// Kavita at /kavita, as behind a reverse proxy, with 300 more series nobody has opened so its
// listing takes two pages (or as many more as asked for, started).
function fakeKavita(log, { more = 300, started = false } = {}) {
  const filler = Array.from({ length: more }, (_, i) => ({ id: 1000 + i, name: `More ${i}`, pages: 10, pagesRead: started ? 5 : 0, userRating: 0, hasUserRated: false, format: 1 }));
  const fillerVolume = (id) => [{ id, minNumber: 1, chapters: [{ id, minNumber: -100000, pages: 10, pagesRead: 5, files: [{ filePath: `/manga/More/${id}.cbz`, format: 1 }] }] }];
  const series = [...KAVITA.series, ...filler];
  return ({ req, url, body, send }) => {
    const route = url.pathname.replace(/^\/kavita/, '');
    const q = Object.fromEntries(url.searchParams);
    log.push({ method: req.method, route, query: q, auth: req.headers.authorization || null, body });
    if (!url.pathname.startsWith('/kavita/')) return send(404, {});
    if (route === '/api/Plugin/authenticate' && req.method === 'POST') {
      if (q.apiKey !== KAVITA_KEY) return send(401, 'Unauthorized');
      return send(200, { id: 1, username: 'reader', email: '', roles: ['Pleb'], token: KAVITA_TOKEN, kavitaVersion: '0.9.2.1' });
    }
    if (req.headers.authorization !== `Bearer ${KAVITA_TOKEN}`) return send(401, {});
    const page = (list) => {
      const n = Number(q.PageNumber);
      const size = Number(q.PageSize);
      return list.slice((n - 1) * size, n * size);
    };
    switch (`${req.method} ${route}`) {
      case 'POST /api/Series/all-v2':
        return Array.isArray(body?.statements) ? send(200, page(series)) : send(400, {});
      case 'POST /api/want-to-read/v2':
        return send(200, page(series.filter((s) => KAVITA.wantToRead.includes(s.id))));
      case 'POST /api/ReadingList/lists':
        return send(200, q.includePromoted === 'false' ? page(KAVITA.readingLists) : []);
      case 'GET /api/ReadingList/items':
        return send(200, KAVITA.readingListItems[q.readingListId] || []);
      case 'GET /api/Collection':
        return send(200, KAVITA.collections);
      case 'GET /api/Series/series-by-collection':
        return send(200, page(series.filter((s) => (KAVITA.collectionSeries[q.collectionId] || []).includes(s.id))));
      case 'GET /api/Series/volumes':
        return send(200, KAVITA.volumes[q.seriesId] || (started ? fillerVolume(Number(q.seriesId)) : []));
      default:
        return send(404, {});
    }
  };
}

const readStatus = (b) => (b.readProgress?.completed ? 'READ' : b.readProgress ? 'IN_PROGRESS' : 'UNREAD');
function bookMatches(b, c) {
  if (c.anyOf) return c.anyOf.some((x) => bookMatches(b, x));
  if (c.allOf) return c.allOf.every((x) => bookMatches(b, x));
  if (c.readStatus) return c.readStatus.value === readStatus(b);
  if (c.seriesId) return c.seriesId.value === b.seriesId;
  if (c.readListId) return KOMGA.readLists.some((r) => r.id === c.readListId.value && r.bookIds.includes(b.id));
  return false;
}

// Komga signs in by API key, or Basic once with an empty X-Auth-Token to get a session back.
function fakeKomga(state) {
  const basic = `Basic ${Buffer.from(`${KOMGA_EMAIL}:${KOMGA_PASSWORD}`).toString('base64')}`;
  return ({ req, url, body, send }) => {
    const q = Object.fromEntries(url.searchParams);
    state.requests.push({ method: req.method, route: url.pathname, headers: req.headers, body });
    const headers = {};
    const token = req.headers['x-auth-token'];
    if (req.headers['x-api-key'] === KOMGA_KEY || (token && state.sessions.has(token))) {
      // signed in
    } else if (req.headers.authorization === basic) {
      state.signIns++;
      if (token === '') {
        const id = `session-${state.signIns}`;
        state.sessions.add(id);
        headers['x-auth-token'] = id;
      }
    } else return send(401, { error: 'Unauthorized' });

    const page = (list) => {
      const n = Number(q.page);
      const size = Number(q.size);
      const content = list.slice(n * size, (n + 1) * size);
      return { content, number: n, size, totalElements: list.length, totalPages: Math.ceil(list.length / size), first: n === 0, last: (n + 1) * size >= list.length, empty: !content.length };
    };
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /api/v2/users/me':
        return send(200, KOMGA.user, headers);
      case 'POST /api/v1/books/list':
        if (state.old) return send(404, { error: 'Not Found' });
        return send(200, page(KOMGA.books.filter((b) => bookMatches(b, body.condition))));
      case 'GET /api/v1/readlists':
        return send(200, page(KOMGA.readLists));
      case 'GET /api/v1/collections':
        return send(200, page(KOMGA.collections));
      case 'POST /api/logout':
        state.sessions.delete(token);
        return send(204);
      default:
        return send(404, { error: 'Not Found' });
    }
  };
}

const byKey = (bundle) => Object.fromEntries(bundle.titles.map((t) => [t.key, t]));

describe('Kavita and Komga sources', () => {
  test('both are server sources in the servers group', () => {
    const list = sourceList();
    assert.deepEqual(list.find((s) => s.id === 'kavita'), { id: 'kavita', group: 'servers', ns: 'importServers', input: ['server'], accept: [], maxFiles: 6, maxFileBytes: 16 * 1024 * 1024, auth: ['apiKey'] });
    assert.deepEqual(list.find((s) => s.id === 'komga').auth, ['apiKey', 'password']);
  });

  test('listings are read page by page, and end on a page with nothing new', async () => {
    const pages = [[{ id: 1 }, { id: 2 }], [{ id: 3 }, { id: 4 }], [{ id: 5 }]];
    const asked = [];
    const all = await allPages(async (n) => { asked.push(n); return { items: pages[n - 1] }; }, { size: 2, first: 1, maxItems: 100 });
    assert.deepEqual(all.map((x) => x.id), [1, 2, 3, 4, 5]);
    assert.deepEqual(asked, [1, 2, 3]);
    // A server that ignores the page number answers page one forever.
    const stuck = await allPages(async () => ({ items: [{ id: 1 }, { id: 2 }] }), { size: 2, maxItems: 100 });
    assert.equal(stuck.length, 2);
    await assert.rejects(allPages(async (n) => ({ items: [{ id: n * 2 }, { id: n * 2 + 1 }] }), { size: 2, maxItems: 5 }), (e) => e.plinthioCode === 'P512');
  });

  test('times without a zone are UTC, and Kavita’s year one is no time', () => {
    assert.equal(utcTime('2026-03-02T20:15:00'), '2026-03-02T20:15:00.000Z');
    assert.equal(utcTime('2026-03-02T20:15:00+01:00'), '2026-03-02T19:15:00.000Z');
    assert.equal(utcTime('0001-01-01T00:00:00'), null);
    assert.equal(utcTime(''), null);
  });
});

describe('Kavita', () => {
  let fake;
  const log = [];
  before(async () => { fake = await listen(fakeKavita(log)); });
  after(() => fake.close());

  const fetch = async (apiKey = KAVITA_KEY, base = `${fake.base}/kavita`) => {
    const server = await openServer(noApprovedHosts, admin, base);
    return normalizeBundle(await SOURCES.kavita.fetchRemote({ server, apiKey, user: admin, maxRows: 200000 }));
  };

  test('chapters read and started, a series’ rating and want-to-read on its first one, reading lists and collections', async () => {
    log.length = 0;
    const bundle = await fetch();
    const t = byKey(bundle);
    assert.deepEqual(Object.keys(t).sort(), ['kavita:101', 'kavita:102', 'kavita:201', 'kavita:301', 'kavita:401', 'kavita:501', 'kavita:502']);

    assert.deepEqual(
      { title: t['kavita:101'].title, author: t['kavita:101'].author, series: t['kavita:101'].series, volume: t['kavita:101'].volume, mediaType: t['kavita:101'].mediaType, status: t['kavita:101'].status, finishes: t['kavita:101'].finishes, rating: t['kavita:101'].rating, path: t['kavita:101'].path },
      { title: 'Frieren Vol. 1', author: 'Kanehito Yamada', series: 'Frieren', volume: 1, mediaType: 'manga', status: 'read', finishes: ['2026-03-02'], rating: 4.5, path: '/manga/Frieren/Frieren v01.cbz' }
    );
    assert.equal(t['kavita:102'].status, 'reading');
    assert.deepEqual(t['kavita:102'].progress, { percent: (120 / 180) * 100, seconds: null, page: 120, updatedAt: '2026-03-05T21:00:00.000Z' });
    assert.equal(t['kavita:102'].rating, null, 'the rating is on the first volume only');

    // An EPUB: matched by KOReader's hash or ISBN; its "pages" are Kavita's own, so only the share is kept.
    const pride = t['kavita:201'];
    assert.deepEqual([pride.title, pride.author, pride.isbn, pride.mediaType, pride.koreaderMd5, pride.volume], ['Pride and Prejudice', 'Jane Austen', '9780141439518', 'book', '0123456789abcdef0123456789abcdef', null]);
    assert.equal(pride.progress.page, null);
    assert.equal(Math.round(pride.progress.percent * 100) / 100, 32.79);

    assert.equal(t['kavita:301'].status, 'want');
    assert.deepEqual(t['kavita:401'].libraries, ['kavita-collection:9']);
    // Loose chapters are numbered as chapters; read to the end with no date is read, undated.
    assert.deepEqual([t['kavita:501'].title, t['kavita:501'].volume, t['kavita:501'].status, t['kavita:501'].finishes], ['Saga Ch. 1', 1, 'read', []]);
    assert.deepEqual([t['kavita:502'].volume, t['kavita:502'].status, t['kavita:502'].libraries], [2, null, ['kavita-list:7']]);
    assert.deepEqual(bundle.libraries.map((l) => [l.key, l.name, l.file]), [['kavita-list:7', 'Summer reading', '127.0.0.1'], ['kavita-collection:9', 'Classics', '127.0.0.1']]);
    assert.deepEqual(bundle.warnings, []);

    const listing = log.filter((r) => r.route === '/api/Series/all-v2').map((r) => r.query.PageNumber);
    assert.deepEqual(listing, ['1', '2']);
    assert.ok(!log.some((r) => r.route === '/api/Series/volumes' && Number(r.query.seriesId) >= 1000), 'series nobody opened are not asked about');
    const signIn = log.filter((r) => r.query.apiKey);
    assert.equal(signIn.length, 1, 'the key is sent once, to sign in');
    assert.ok(log.filter((r) => r.route !== '/api/Plugin/authenticate').every((r) => r.auth === `Bearer ${KAVITA_TOKEN}`));
  });

  test('a library too large to ask about in one import keeps what it could, and says so', async () => {
    const big = await listen(fakeKavita([], { more: 2000, started: true }));
    try {
      const server = await openServer(noApprovedHosts, admin, `${big.base}/kavita`);
      const bundle = await SOURCES.kavita.fetchRemote({ server, apiKey: KAVITA_KEY, user: admin, maxRows: 200000 });
      assert.deepEqual(bundle.warnings, [{ code: 'tooMany', file: '127.0.0.1' }]);
      assert.ok(bundle.titles.length > 1800, String(bundle.titles.length));
      assert.ok(bundle.titles.some((t) => t.key === 'kavita:101'), 'what was read is asked about first');
    } finally {
      await big.close();
    }
  });

  test('a wrong key is refused without repeating it, and a server that isn’t Kavita is not read', async () => {
    await assert.rejects(fetch('wrong-key-secret'), (e) => {
      assert.equal(e.plinthioCode, 'P515');
      assert.ok(!`${e.message} ${e.cause?.message}`.includes('wrong-key-secret'));
      return true;
    });
    const other = await listen(({ send }) => send(200, undefined, { 'content-type': 'text/html' }));
    try {
      await assert.rejects(fetch(KAVITA_KEY, other.base), (e) => e.plinthioCode === 'P516');
    } finally {
      await other.close();
    }
  });
});

describe('Komga', () => {
  let fake;
  const state = { requests: [], sessions: new Set(), signIns: 0, old: false };
  before(async () => { fake = await listen(fakeKomga(state)); });
  after(() => fake.close());

  const fetch = async (auth) => {
    const server = await openServer(noApprovedHosts, admin, fake.base);
    return normalizeBundle(await SOURCES.komga.fetchRemote({ server, apiKey: null, username: null, password: null, ...auth, user: admin, maxRows: 200000 }));
  };

  test('books read and started with their pages and dates, read lists and collections', async () => {
    const bundle = await fetch({ apiKey: KOMGA_KEY });
    const t = byKey(bundle);
    assert.deepEqual(Object.keys(t).sort(), ['komga:B1', 'komga:B2', 'komga:B3', 'komga:B4', 'komga:B5', 'komga:B6']);
    const v1 = t['komga:B1'];
    assert.deepEqual([v1.title, v1.author, v1.series, v1.volume, v1.mediaType, v1.status, v1.finishes, v1.path],
      ['Vol. 1', 'Kanehito Yamada', 'Frieren', 1, 'manga', 'read', ['2026-02-01'], '/data/manga/Frieren/Frieren v01.cbz']);
    assert.deepEqual(t['komga:B2'].progress, { percent: 25, seconds: null, page: 45, updatedAt: '2026-02-03T21:30:00.000Z' });
    assert.deepEqual(t['komga:B2'].libraries, ['komga-readlist:R1']);
    assert.deepEqual([t['komga:B3'].status, t['komga:B3'].libraries], [null, ['komga-readlist:R1']]);
    const pride = t['komga:B4'];
    assert.deepEqual([pride.series, pride.volume, pride.isbn, pride.mediaType, pride.progress.page, pride.progress.percent], [null, null, '9780141439518', 'book', null, 25]);
    assert.deepEqual(t['komga:B6'].libraries, ['komga-collection:C1']);
    assert.deepEqual(bundle.libraries.map((l) => [l.key, l.name]), [['komga-readlist:R1', 'Next up'], ['komga-collection:C1', 'Classics']]);
    assert.ok(state.requests.every((r) => r.headers['x-api-key'] === KOMGA_KEY && !r.headers.authorization));
  });

  test('a password signs in once, its session is used and then ended', async () => {
    state.requests.length = 0;
    state.signIns = 0;
    const bundle = await fetch({ username: KOMGA_EMAIL, password: KOMGA_PASSWORD });
    assert.equal(bundle.titles.length, 6);
    assert.equal(state.signIns, 1);
    assert.equal(state.requests.filter((r) => r.headers.authorization).length, 1);
    assert.equal(state.requests.at(-1).route, '/api/logout');
    assert.equal(state.sessions.size, 0);

    await assert.rejects(fetch({ username: KOMGA_EMAIL, password: 'not-the-password' }), (e) => {
      assert.equal(e.plinthioCode, 'P515');
      assert.ok(!`${e.message} ${e.cause?.message}`.includes('not-the-password'));
      return true;
    });
  });

  test('a Komga too old to list books by condition says so', async () => {
    state.old = true;
    try {
      await assert.rejects(fetch({ apiKey: KOMGA_KEY }), (e) => e.plinthioCode === 'P516' && /1\.19/.test(e.cause?.message));
    } finally {
      state.old = false;
    }
  });
});

describe('importing from Kavita and Komga', () => {
  let server;
  let token;
  let ids;
  let kavita;
  let komga;
  const komgaState = { requests: [], sessions: new Set(), signIns: 0, old: false };

  const plan = (source, url, auth) => call(server.baseUrl, token, 'POST', '/import/plan', { source, server: { url, ...auth } });
  const apply = (runId, body = {}) => call(server.baseUrl, token, 'POST', `/import/runs/${runId}/apply`, body);
  const added = (counts) => Object.fromEntries(Object.entries(counts).filter(([, c]) => c.add).map(([k, c]) => [k, c.add]));

  before(async () => {
    kavita = await listen(fakeKavita([]));
    komga = await listen(fakeKomga(komgaState));
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    const volume = (key, series, n, extra = {}) => ({ key, title: `${series}, Vol. ${n}`, series, volume: n, media_type: 'manga', format: 'cbz', total_pages: 180, ...extra });
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        volume('fr1', 'Frieren', 1, { path: '/srv/Manga/Frieren/Frieren v01.cbz' }),
        volume('fr2', 'Frieren', 2, { path: '/srv/Manga/Frieren/Frieren v02.cbz' }),
        volume('fr3', 'Frieren', 3, { path: '/srv/Manga/Frieren/Frieren v03.cbz' }),
        volume('nemo1', 'Little Nemo', 1, { total_pages: 50 }),
        { key: 'saga1', title: 'Saga #1', series: 'Saga', volume: 1, media_type: 'manga', format: 'cbz', total_pages: 30 },
        { key: 'saga2', title: 'Saga #2', series: 'Saga', volume: 2, media_type: 'manga', format: 'cbz', total_pages: 30 },
        { key: 'pride', title: 'Pride and Prejudice', author: 'Jane Austen', isbn: '9780141439518' }
      ]
    }));
  });

  after(async () => {
    await server.stop();
    await kavita.close();
    await komga.close();
  });

  test('Kavita: the preview counts each kind, then applies once, and again adds nothing', async () => {
    const preview = await plan('kavita', `${kavita.base}/kavita/`, { apiKey: KAVITA_KEY });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual(preview.body.files, [{ name: '127.0.0.1', kind: 'server', rows: 7 }]);
    const { counts } = preview.body;
    assert.deepEqual(counts.finished, { add: 2, already: 0, kept: 0, missing: 0 }, 'Frieren 1 and Saga 1');
    assert.deepEqual(counts.reads, { add: 1, already: 0, kept: 0, missing: 0 }, 'only Frieren 1 has a date');
    assert.deepEqual(counts.progress, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.toRead, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.equal(counts.libraries.add, 2, 'Saga 2 in the reading list, Akira (not here) kept in the collection');
    assert.deepEqual(preview.body.unmatched.map((u) => u.title), ['Akira'], 'a series of one volume goes by its name');

    const done = await apply(preview.body.runId, { libraryNames: { 'kavita-list:7': 'Summer reading', 'kavita-collection:9': 'Classics' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const db = await openDb(server.dataDir);
    try {
      const progress = async (key) => db.get('SELECT is_finished, current_page, total_pages, round(progress_percent, 2) AS percent FROM user_progress WHERE item_id = ?', [ids[key]]);
      assert.deepEqual(await progress('fr1'), { is_finished: 1, current_page: 180, total_pages: 180, percent: 100 });
      assert.deepEqual(await progress('fr2'), { is_finished: 0, current_page: 120, total_pages: 180, percent: 66.67 });
      assert.deepEqual(await progress('pride'), { is_finished: 0, current_page: 33, total_pages: 100, percent: 32.79 });
      assert.deepEqual(await db.all('SELECT finished_at, estimated FROM play_finishes WHERE item_id = ?', [ids.fr1]), [{ finished_at: '2026-03-02 12:00:00', estimated: 1 }]);
      assert.equal((await db.get('SELECT rating FROM user_ratings WHERE item_id = ?', [ids.fr1])).rating, 4.5);
      const listed = await db.all(`SELECT c.name, ci.item_id FROM collections c JOIN collection_items ci ON ci.collection_id = c.id WHERE c.type != 'smart' ORDER BY c.name`);
      assert.deepEqual(listed, [{ name: 'Summer reading', item_id: ids.saga2 }, { name: 'Want to Read', item_id: ids.nemo1 }]);
    } finally {
      await db.close();
    }

    const again = await plan('kavita', `${kavita.base}/kavita`, { apiKey: KAVITA_KEY });
    assert.deepEqual(added(again.body.counts), {});
  });

  test('Komga: newer progress here is kept, and its lists become libraries', async () => {
    const preview = await plan('komga', komga.base, { username: KOMGA_EMAIL, password: KOMGA_PASSWORD });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const { counts } = preview.body;
    assert.deepEqual(counts.progress, { add: 0, already: 0, kept: 2, missing: 0 }, 'Frieren 2 and the EPUB are further along here');
    assert.deepEqual(counts.finished, { add: 0, already: 1, kept: 0, missing: 0 });
    // Akira isn't here: the Kavita import already put volume 1 in Classics as a title to look
    // for, and volume 2 is a title of its own.
    assert.deepEqual(counts.libraries, { add: 3, already: 1, kept: 0, missing: 0 }, 'Frieren 2 and 3 on the read list, Akira 2 in Classics');
    const done = await apply(preview.body.runId, { libraryNames: { 'komga-readlist:R1': 'Next up', 'komga-collection:C1': '' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.counts.libraries.add, 2, 'an unnamed library is not made');
    assert.equal(komgaState.sessions.size, 0, 'the session ended with the import');
  });

  test('a wrong Komga key gives the sign-in error, without the key', async () => {
    const res = await plan('komga', komga.base, { apiKey: 'wrong-komga-secret' });
    assert.equal(res.body.code, 'P515');
    assert.ok(!JSON.stringify(res.body).includes('wrong-komga-secret'));
  });
});
