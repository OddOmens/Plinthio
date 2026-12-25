import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';

// Jellyfin, Emby and Plex, each played by a small server on 127.0.0.1 that answers the way
// their API docs say. The fixtures are a made-up library; none of it is anyone's real data.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-video-'));
process.env.DATA_DIR = scratch;
const { SOURCES, sourceList } = await import('../src/services/import/index.js');
const { openServer } = await import('../src/services/import/sources/_remote.js');
const { utcTime } = await import('../src/services/import/sources/_video.js');
const { normalizeBundle } = await import('../src/services/import/model.js');

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import');
const JELLYFIN = JSON.parse(fs.readFileSync(path.join(fixtures, 'jellyfin/server.json'), 'utf8'));
const PLEX = JSON.parse(fs.readFileSync(path.join(fixtures, 'plex/server.json'), 'utf8'));

const API_KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const PASSWORD = 'jellyfin-password-3c9a';
const PLEX_TOKEN = 'plex-token-Zx81kQ';
const READER = JELLYFIN.users[0];

const admin = { id: 'a1', role: 'admin' };
const noApprovedHosts = { get: async () => ({ value: '[]' }) };

async function listen(handler) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = text; }
      const send = (status, value) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(value === undefined ? '' : JSON.stringify(value));
      };
      handler({ req, url: new URL(req.url, 'http://x'), body, send });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

// The token in Jellyfin's Authorization header; Jellyfin 12 reads no other.
const mediaBrowserToken = (header) => /^MediaBrowser .*\bToken="([^"]+)"/.exec(header || '')?.[1] || null;

// Jellyfin under /jellyfin, as behind a reverse proxy; or Emby, whose answers have the same
// shapes but which reads X-Emby-Token and answers under /emby. `more` adds films played.
function fakeMediaBrowser(state, { flavor = 'jellyfin', more = 0 } = {}) {
  const items = [
    ...JELLYFIN.items,
    ...Array.from({ length: more }, (_, i) => ({ Id: `m-more-${i}`, Name: `More ${i}`, Type: 'Movie', ProviderIds: {}, UserData: { Played: true } }))
  ];
  const prefix = flavor === 'jellyfin' ? '/jellyfin' : '/emby';
  return ({ req, url, body, send }) => {
    const q = Object.fromEntries([...url.searchParams].map(([k, v]) => [k.toLowerCase(), v]));
    const auth = flavor === 'jellyfin' ? req.headers.authorization : req.headers['x-emby-authorization'];
    const token = flavor === 'jellyfin' ? mediaBrowserToken(auth) : req.headers['x-emby-token'] || null;
    state.requests.push({ method: req.method, path: url.pathname, query: q, headers: req.headers, body });
    if (!url.pathname.startsWith(`${prefix}/`)) return send(404, {});
    const route = url.pathname.slice(prefix.length);
    if (route === '/System/Info/Public') {
      const { ProductName, ...rest } = JELLYFIN.info;
      return send(200, flavor === 'jellyfin' ? JELLYFIN.info : rest);
    }
    if (route === '/Users/AuthenticateByName' && req.method === 'POST') {
      if (!/DeviceId="[^"]+"/.test(auth || '')) return send(400, 'Missing device');
      if (String(body?.Username).toLowerCase() !== 'reader' || body?.Pw !== PASSWORD) return send(401, 'Invalid user or password');
      const session = `session-${++state.signIns}`;
      state.sessions.add(session);
      return send(200, { User: READER, AccessToken: session, ServerId: JELLYFIN.info.Id, SessionInfo: {} });
    }
    const asKey = token === API_KEY;
    if (!asKey && !state.sessions.has(token)) return send(401, 'Unauthorized');
    if (route === '/Sessions/Logout' && req.method === 'POST') {
      state.sessions.delete(token);
      return send(204);
    }
    if (route === '/Users/Me') return asKey ? send(400, 'Unable to find the user') : send(200, READER);
    if (route === '/Users') return asKey ? send(200, JELLYFIN.users) : send(403, {});
    const listing = flavor === 'jellyfin' ? route === '/Items' : route === `/Users/${READER.Id}/Items`;
    const userId = flavor === 'jellyfin' ? q.userid : READER.Id;
    if (!listing || !userId) return send(404, {});
    let found = userId === READER.Id ? items : [];
    if (q.ids) found = found.filter((it) => q.ids.split(',').includes(it.Id));
    if (q.includeitemtypes) found = found.filter((it) => q.includeitemtypes.split(',').includes(it.Type));
    if (q.isplayed === 'true') found = found.filter((it) => it.UserData.Played);
    if (q.filters === 'IsResumable') found = found.filter((it) => it.UserData.PlaybackPositionTicks > 0);
    if (q.filters === 'IsFavorite') found = found.filter((it) => it.UserData.IsFavorite);
    const start = Number(q.startindex || 0);
    const page = q.limit ? found.slice(start, start + Number(q.limit)) : found;
    return send(200, { Items: page, TotalRecordCount: found.length, StartIndex: start });
  };
}

function fakePlex(state, { more = 0 } = {}) {
  const movies = [...PLEX.movies, ...Array.from({ length: more }, (_, i) => ({ ratingKey: `9${i}`, type: 'movie', title: `More ${i}`, year: 2000 }))];
  return ({ req, url, send }) => {
    const q = Object.fromEntries(url.searchParams);
    state.requests.push({ path: url.pathname, query: q, headers: req.headers });
    if (req.headers.accept !== 'application/json') return send(406, {});
    if (url.pathname === '/identity') return send(200, PLEX.identity);
    if (req.headers['x-plex-token'] !== PLEX_TOKEN) return send(401, {});
    if (url.pathname === '/library/sections') return send(200, { MediaContainer: { size: PLEX.sections.length, Directory: PLEX.sections } });
    const section = /^\/library\/sections\/(\d+)\/all$/.exec(url.pathname)?.[1];
    if (!section || q.includeGuids !== '1') return send(404, {});
    const all = { 1: { 1: movies }, 2: { 2: PLEX.shows, 4: PLEX.episodes } }[section]?.[q.type] || [];
    const start = Number(q['X-Plex-Container-Start'] || 0);
    const size = Number(q['X-Plex-Container-Size'] || all.length);
    const page = all.slice(start, start + size);
    return send(200, { MediaContainer: { size: page.length, totalSize: all.length, offset: start, Metadata: page } });
  };
}

const byKey = (bundle) => Object.fromEntries(bundle.videos.map((v) => [v.key, v]));
const remote = async (source, base, auth) => {
  const server = await openServer(noApprovedHosts, admin, base);
  return normalizeBundle(await SOURCES[source].fetchRemote({ server, apiKey: null, username: null, password: null, ...auth, user: admin, maxRows: 200000 }));
};
const fails = (promise, code, secret) => assert.rejects(promise, (e) => {
  assert.equal(e.plinthioCode, code);
  if (secret) assert.ok(!`${e.message} ${e.cause?.message}`.includes(secret), 'the key is never in the error');
  return true;
});

describe('media server sources', () => {
  test('three server sources in the video group', () => {
    const list = Object.fromEntries(sourceList().map((s) => [s.id, s]));
    assert.deepEqual(list.jellyfin, { id: 'jellyfin', group: 'video', ns: 'importVideo', input: ['server'], accept: [], maxFiles: 6, maxFileBytes: 16 * 1024 * 1024, auth: ['password', 'apiKey'] });
    assert.deepEqual(list.emby.auth, ['password', 'apiKey']);
    assert.deepEqual(list.plex.auth, ['apiKey']);
  });

  test('times without a zone are UTC, and year one is no time', () => {
    assert.equal(utcTime('2026-03-01T21:00:00.0000000Z'), '2026-03-01T21:00:00.000Z');
    assert.equal(utcTime('2026-03-01T21:00:00.1234567'), '2026-03-01T21:00:00.123Z');
    assert.equal(utcTime('0001-01-01T00:00:00.0000000Z'), null);
  });
});

describe('Jellyfin', () => {
  let fake;
  const state = { requests: [], sessions: new Set(), signIns: 0 };
  before(async () => { fake = await listen(fakeMediaBrowser(state)); });
  after(() => fake.close());
  const base = () => `${fake.base}/jellyfin/`;

  test('signed in as the person: played, started, rated and favourite films and episodes', async () => {
    state.requests.length = 0;
    const bundle = await remote('jellyfin', base(), { username: 'Reader', password: PASSWORD });
    const v = byKey(bundle);
    assert.deepEqual(Object.keys(v).sort(), ['jellyfin:e-ex102', 'jellyfin:e-ex103', 'jellyfin:e-fr01', 'jellyfin:m-amelie', 'jellyfin:m-heat', 'jellyfin:m-paprika', 'jellyfin:s-expanse', 'jellyfin:s-frieren']);
    assert.deepEqual(
      { ...v['jellyfin:m-heat'], key: undefined },
      { key: undefined, type: 'movie', ids: { tmdb: '949', imdb: 'tt0113277', tvdb: null, anilist: null, mal: null }, title: 'Heat', year: 1995, altTitles: [], season: null, episode: null, episodesWatched: null, status: 'watched', watches: ['2026-03-01T21:00:00.000Z'], position: null, rating: 4, libraries: ['jellyfin:favorites'], path: '/media/Movies/Heat (1995)/Heat (1995).mkv' }
    );
    const amelie = v['jellyfin:m-amelie'];
    assert.equal(amelie.status, 'watching');
    assert.deepEqual(amelie.altTitles, ["Le Fabuleux Destin d'Amélie Poulain"]);
    assert.deepEqual(amelie.position, { seconds: 1800, percent: 24.66, page: null, updatedAt: '2026-12-01T10:00:00.000Z' });
    assert.deepEqual(v['jellyfin:m-paprika'].libraries, ['jellyfin:favorites'], 'a favourite never played');
    assert.equal(v['jellyfin:m-paprika'].status, null);

    // Episodes carry their show's ids, never their own, and their numbers.
    const ep = v['jellyfin:e-ex102'];
    assert.deepEqual([ep.type, ep.title, ep.year, ep.ids.tvdb, ep.ids.tmdb, ep.season, ep.episode, ep.status, ep.watches], ['show', 'The Expanse', 2015, '280619', '63639', 1, 2, 'watched', ['2023-01-10T20:00:00.000Z']]);
    assert.deepEqual(v['jellyfin:e-ex103'].position, { seconds: 600, percent: 22.22222222222222, page: null, updatedAt: '2023-01-11T21:30:00.000Z' }, 'the share from the runtime when the server gives none');
    const frieren = v['jellyfin:e-fr01'];
    assert.deepEqual([frieren.type, frieren.ids.anilist, frieren.altTitles], ['anime', '154587', ['葬送のフリーレン']]);
    // A show is rated or a favourite as a whole; what was watched comes with its episodes.
    assert.deepEqual([v['jellyfin:s-expanse'].rating, v['jellyfin:s-expanse'].status, v['jellyfin:s-expanse'].season], [4.5, null, null]);
    assert.deepEqual(v['jellyfin:s-frieren'].libraries, ['jellyfin:favorites']);

    assert.deepEqual(bundle.libraries, [{ key: 'jellyfin:favorites', name: null, file: '127.0.0.1' }]);
    assert.deepEqual(bundle.warnings, [{ code: 'unnumbered', file: '127.0.0.1' }], 'an episode without numbers is left out and said so');

    // Jellyfin 12 reads only the Authorization header: every request after signing in has it.
    const signIn = state.requests.find((r) => r.path.endsWith('/AuthenticateByName'));
    assert.match(signIn.headers.authorization, /^MediaBrowser Client="Plinthio Import", Device="Plinthio", DeviceId="[0-9a-f-]{36}", Version="1\.0"$/);
    const after = state.requests.slice(state.requests.indexOf(signIn) + 1);
    assert.ok(after.every((r) => mediaBrowserToken(r.headers.authorization) === 'session-1'));
    assert.ok(after.every((r) => !r.headers['x-emby-token'] && !('api_key' in r.query)), 'no legacy ways of signing in');
    assert.ok(after.filter((r) => r.path.endsWith('/Items')).every((r) => r.query.userid === READER.Id));
    assert.equal(state.sessions.size, 0, 'signed out at the end');
  });

  test('an admin key with the username reads that user; a large listing comes in pages', async () => {
    const big = await listen(fakeMediaBrowser({ requests: [], sessions: new Set(), signIns: 0 }, { more: 520 }));
    try {
      const bundle = await remote('jellyfin', `${big.base}/jellyfin`, { apiKey: API_KEY, username: 'reader' });
      assert.equal(bundle.videos.filter((v) => v.key.startsWith('jellyfin:m-more-')).length, 520);
      assert.equal(byKey(bundle)['jellyfin:m-heat'].status, 'watched');
    } finally {
      await big.close();
    }
  });

  test('refusals: a wrong password or key, a key without a username, an unknown user, not Jellyfin', async () => {
    await fails(remote('jellyfin', base(), { username: 'reader', password: 'not-it-8812' }), 'P515', 'not-it-8812');
    await fails(remote('jellyfin', base(), { apiKey: 'wrong-key-77aa', username: 'reader' }), 'P515', 'wrong-key-77aa');
    await fails(remote('jellyfin', base(), { apiKey: API_KEY }), 'P515', API_KEY);
    await fails(remote('jellyfin', base(), { apiKey: API_KEY, username: 'nobody' }), 'P519');
    await fails(remote('jellyfin', fake.base, { apiKey: API_KEY, username: 'reader' }), 'P516', API_KEY);
    await fails(remote('jellyfin', base(), { apiKey: 'has "quotes"' }), 'P515');
    assert.equal(state.sessions.size, 0);
  });
});

describe('Emby', () => {
  let fake;
  const state = { requests: [], sessions: new Set(), signIns: 0 };
  before(async () => { fake = await listen(fakeMediaBrowser(state, { flavor: 'emby' })); });
  after(() => fake.close());

  test('the same history through Emby’s headers, found under /emby', async () => {
    const bundle = await remote('emby', fake.base, { username: 'reader', password: PASSWORD });
    const v = byKey(bundle);
    assert.equal(v['emby:m-heat'].status, 'watched');
    assert.deepEqual([v['emby:e-ex102'].ids.tvdb, v['emby:e-ex102'].season, v['emby:e-ex102'].episode], ['280619', 1, 2]);
    assert.deepEqual(bundle.libraries.map((l) => l.key), ['emby:favorites']);
    const signIn = state.requests.find((r) => r.path === '/emby/Users/AuthenticateByName');
    assert.match(signIn.headers['x-emby-authorization'], /^Emby Client="Plinthio Import", .*DeviceId="[0-9a-f-]{36}"/);
    assert.ok(state.requests.some((r) => r.path === `/emby/Users/${READER.Id}/Items`));
    assert.equal(state.sessions.size, 0, 'signed out at the end');

    const keyed = await remote('emby', `${fake.base}/emby`, { apiKey: API_KEY, username: 'Reader' });
    assert.equal(keyed.videos.length, bundle.videos.length);
  });
});

describe('Plex', () => {
  let fake;
  const state = { requests: [] };
  before(async () => { fake = await listen(fakePlex(state)); });
  after(() => fake.close());

  test('films and episodes played, started or rated, by the ids each agent gives', async () => {
    const bundle = await remote('plex', fake.base, { apiKey: PLEX_TOKEN });
    const v = byKey(bundle);
    assert.deepEqual(Object.keys(v).sort(), ['plex:101', 'plex:102', 'plex:200', 'plex:2102', 'plex:2103', 'plex:3101', 'plex:4101']);
    const heat = v['plex:101'];
    assert.deepEqual([heat.ids.tmdb, heat.ids.imdb, heat.status, heat.watches, heat.rating, heat.path], ['949', 'tt0113277', 'watched', ['2026-03-01T21:00:00.000Z'], 4, '/data/Movies/Heat (1995)/Heat (1995).mkv']);
    const amelie = v['plex:102'];
    assert.deepEqual([amelie.ids.imdb, amelie.status, amelie.position.seconds, Math.round(amelie.position.percent * 100) / 100], ['tt0211915', 'watching', 1800, 24.66], 'an older agent’s guid');
    assert.deepEqual([v['plex:200'].rating, v['plex:200'].status, v['plex:200'].ids.tvdb], [4.5, null, '280619'], 'a show’s own rating');
    const ep = v['plex:2102'];
    assert.deepEqual([ep.title, ep.ids.tvdb, ep.ids.tmdb, ep.season, ep.episode, ep.watches], ['The Expanse', '280619', '63639', 1, 2, ['2023-01-10T20:00:00.000Z']], 'the show’s ids, not the episode’s');
    assert.deepEqual([v['plex:2103'].status, v['plex:2103'].position.seconds], ['watching', 600]);
    assert.deepEqual([v['plex:3101'].ids.tvdb, v['plex:3101'].rating], ['78874', 5]);
    assert.equal(v['plex:4101'].ids.tvdb, '424536', 'the anime agent’s TVDB id');
    assert.deepEqual(bundle.warnings, [{ code: 'unnumbered', file: '127.0.0.1' }]);
    assert.ok(state.requests.every((r) => !('X-Plex-Token' in r.query)), 'the token goes in a header, never the address');
    assert.ok(!state.requests.some((r) => r.path.startsWith('/library/sections/3')), 'a music library is skipped');
  });

  test('a large library comes in pages', async () => {
    const bigState = { requests: [] };
    const big = await listen(fakePlex(bigState, { more: 600 }));
    try {
      const bundle = await remote('plex', big.base, { apiKey: PLEX_TOKEN });
      assert.equal(bundle.videos.length, 7, 'films never played aren’t taken');
      const films = bigState.requests.filter((r) => r.path === '/library/sections/1/all');
      assert.deepEqual(films.map((r) => r.query['X-Plex-Container-Start']), ['0', '500']);
    } finally {
      await big.close();
    }
  });

  test('refusals: a wrong token, no token, not Plex', async () => {
    await fails(remote('plex', fake.base, { apiKey: 'wrong-plex-token' }), 'P515', 'wrong-plex-token');
    await fails(remote('plex', fake.base, { username: 'someone', password: 'pw-1234' }), 'P515', 'pw-1234');
    const other = await listen(({ send }) => send(404, {}));
    try {
      await fails(remote('plex', other.base, { apiKey: PLEX_TOKEN }), 'P516', PLEX_TOKEN);
    } finally {
      await other.close();
    }
  });
});

describe('importing from a media server', () => {
  let server;
  let token;
  let ids;
  let jellyfin;
  let plex;
  const jellyfinState = { requests: [], sessions: new Set(), signIns: 0 };

  const plan = (source, url, auth) => call(server.baseUrl, token, 'POST', '/import/plan', { source, server: { url, ...auth } });
  const apply = (runId, body = {}) => call(server.baseUrl, token, 'POST', `/import/runs/${runId}/apply`, body);
  const added = (counts) => Object.fromEntries(Object.entries(counts).filter(([, c]) => c.add).map(([k, c]) => [k, c.add]));

  before(async () => {
    jellyfin = await listen(fakeMediaBrowser(jellyfinState));
    plex = await listen(fakePlex({ requests: [] }));
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    const episode = (key, series, volume, extra = {}) => ({ key, title: `Episode ${key}`, series, volume, media_type: 'show', format: 'mkv', duration: 2700, ...extra });
    ({ ids } = await insertRows(server.dataDir, {
      library: { type: 'movies' },
      items: [
        { key: 'heat', title: 'Heat', media_type: 'movie', format: 'mkv', tmdb_id: '949', release_date: '1995-12-15', duration: 10200 },
        { key: 'amelie', title: 'Amélie', media_type: 'movie', format: 'mp4', release_date: '2001-04-25', duration: 7300 },
        episode('ex101', 'The Expanse', 1.001, { tvdb_id: '280619', tmdb_id: '63639' }),
        episode('ex102', 'The Expanse', 1.002, { tvdb_id: '280619', tmdb_id: '63639' }),
        episode('ex103', 'The Expanse', 1.003, { tvdb_id: '280619', tmdb_id: '63639' }),
        episode('fr01', 'Frieren', 1.001, { media_type: 'anime', anilist_id: '154587' })
      ]
    }));
  });

  after(async () => {
    await server.stop();
    await jellyfin.close();
    await plex.close();
  });

  test('Jellyfin: the preview counts each kind, then applies once, and again adds nothing', async () => {
    const preview = await plan('jellyfin', `${jellyfin.base}/jellyfin`, { username: 'reader', password: PASSWORD });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual(preview.body.files, [{ name: '127.0.0.1', kind: 'server', rows: 8 }]);
    const { counts } = preview.body;
    assert.deepEqual(counts.watched, { add: 3, already: 0, kept: 0, missing: 0 }, 'Heat, The Expanse 1x2, Frieren 1');
    assert.deepEqual(counts.plays, { add: 3, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.resume, { add: 2, already: 0, kept: 0, missing: 0 }, 'Amélie by title and year, The Expanse 1x3');
    assert.deepEqual(counts.ratings, { add: 2, already: 0, kept: 0, missing: 0 }, 'Heat, and The Expanse on its first episode');
    assert.deepEqual(preview.body.unmatched.map((u) => u.title), ['Paprika'], 'a favourite that isn’t here');

    const done = await apply(preview.body.runId, { libraryNames: { 'jellyfin:favorites': 'Favourites' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const db = await openDb(server.dataDir);
    try {
      const progress = (key) => db.get('SELECT is_finished, round("current_time") AS at FROM user_progress WHERE item_id = ?', [ids[key]]);
      assert.deepEqual(await progress('heat'), { is_finished: 1, at: 0 });
      assert.deepEqual(await progress('amelie'), { is_finished: 0, at: 1800 });
      assert.deepEqual(await progress('ex103'), { is_finished: 0, at: 600 });
      assert.deepEqual(await db.all('SELECT finished_at FROM play_finishes WHERE item_id = ?', [ids.ex102]), [{ finished_at: '2023-01-10 20:00:00' }]);
      assert.equal((await db.get('SELECT rating FROM user_ratings WHERE item_id = ?', [ids.ex101])).rating, 4.5);
      const favourites = await db.all(`SELECT ci.item_id FROM collections c JOIN collection_items ci ON ci.collection_id = c.id WHERE c.name = 'Favourites'`);
      assert.deepEqual(favourites.map((r) => r.item_id), [ids.heat]);
    } finally {
      await db.close();
    }

    // The favourites library has no name until one is given, so only applying shows it's there.
    const again = await plan('jellyfin', `${jellyfin.base}/jellyfin`, { username: 'reader', password: PASSWORD });
    assert.deepEqual(added(again.body.counts), { libraries: 3 });
    const twice = await apply(again.body.runId, { libraryNames: { 'jellyfin:favorites': 'Favourites' } });
    assert.deepEqual(added(twice.body.counts), {});
    assert.equal(jellyfinState.sessions.size, 0);
  });

  test('Plex after Jellyfin: what is already here is not added twice, and a token never shows', async () => {
    const preview = await plan('plex', plex.base, { apiKey: PLEX_TOKEN });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const { counts } = preview.body;
    assert.deepEqual(added(counts), {}, 'Heat, Amélie and The Expanse came the same from Jellyfin');
    assert.deepEqual([counts.watched.already, counts.resume.add, counts.ratings.already], [2, 0, 2]);
    assert.deepEqual(preview.body.unmatched.map((u) => u.title).sort(), ['Firefly', 'Sousou no Frieren'], 'Plex has no AniList id, and the local show another name');
    const wrong = await plan('plex', plex.base, { apiKey: 'wrong-plex-secret' });
    assert.equal(wrong.body.code, 'P515');
    assert.ok(!JSON.stringify(wrong.body).includes('wrong-plex-secret'));
  });
});
