import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed, getJson } from './helpers/server.js';
import { seedItems } from './helpers/seed.js';
import { measureStep } from '../src/services/playHistory.js';
import { resolvePeriod } from '../src/services/statsReport.js';

async function sendJson(baseUrl, method, urlPath, token, body) {
  const res = await fetch(`${baseUrl}/api${urlPath}`, {
    method,
    headers: { ...authed(token), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function login(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  return (await res.json()).token;
}

async function openDb(dataDir) {
  const db = await open({ filename: path.join(dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
  await db.run('PRAGMA busy_timeout = 5000');
  return db;
}

describe('measureStep', () => {
  const movie = { media_type: 'movie', total_pages: 0 };
  const manga = { media_type: 'manga', total_pages: 100 };

  test('counts playing forward, not seeking', () => {
    const prev = { current_time: 100, is_finished: 0, progress_percent: 10 };
    assert.equal(measureStep(prev, { current_time: 115, is_finished: 0 }, movie, 15).seconds, 15);
    assert.equal(measureStep(prev, { current_time: 1100, is_finished: 0 }, movie, 15).seconds, 0, 'a seek');
    assert.equal(measureStep(prev, { current_time: 50, is_finished: 0 }, movie, 15).seconds, 0, 'going back');
  });

  test('audiobook time is play time divided by speed', () => {
    const book = { media_type: 'audiobook' };
    const step = measureStep({ current_time: 0, playback_rate: 2, is_finished: 0 }, { current_time: 30, playback_rate: 2, is_finished: 0 }, book, 15);
    assert.equal(step.seconds, 15);
  });

  test('reading counts pages and capped time; jumps are ignored', () => {
    const prev = { current_page: 10, total_pages: 100, progress_percent: 10, is_finished: 0 };
    const step = measureStep(prev, { current_page: 11, total_pages: 100, progress_percent: 11, is_finished: 0 }, manga, 12);
    assert.deepEqual([step.pages, step.seconds], [1, 12]);
    const idle = measureStep(prev, { current_page: 11, total_pages: 100, progress_percent: 11, is_finished: 0 }, manga, 7200);
    assert.equal(idle.seconds, 300, 'a reader left open counts at most 5 minutes');
    const jump = measureStep(prev, { current_page: 90, total_pages: 100, progress_percent: 90, is_finished: 0 }, manga, 5);
    assert.equal(jump.pages, 0);
  });

  test('a mark button finishes only a title at least half done, and never adds time', () => {
    const started = { current_time: 10, progress_percent: 5, is_finished: 0 };
    const nearlyDone = { current_time: 950, progress_percent: 95, is_finished: 0 };
    const done = { current_time: 1000, progress_percent: 100, is_finished: 1 };
    assert.equal(measureStep(started, done, movie, 60, 'manual').finished, false);
    const step = measureStep(nearlyDone, done, movie, 60, 'manual');
    assert.equal(step.finished, true);
    assert.equal(step.seconds, 0);
  });

  test('a day and a custom range run from local midnight; bad dates are refused', () => {
    const day = resolvePeriod({ period: 'day', year: 2026, month: 3, day: 9, tz: 60 });
    assert.deepEqual([day.from, day.to, day.fromDate], ['2026-03-08 23:00:00', '2026-03-09 23:00:00', '2026-03-09']);
    const range = resolvePeriod({ period: 'range', start: '2026-02-27', end: '2026-03-02' });
    assert.deepEqual([range.from, range.to, range.days], ['2026-02-27 00:00:00', '2026-03-03 00:00:00', 4]);
    assert.equal(resolvePeriod({ period: 'day', year: 2026, month: 2, day: 30 }), null);
    assert.equal(resolvePeriod({ period: 'range', start: '2026-02-30', end: '2026-03-02' }), null);
    assert.equal(resolvePeriod({ period: 'range', start: '2026-03-02', end: '2026-03-01' }), null, 'backwards');
    assert.equal(resolvePeriod({ period: 'range', start: '2000-01-01', end: '2026-01-01' }), null, 'too long');
  });

  test('an offline stretch sent later counts in full; a plain jump does not', () => {
    const prev = { current_time: 0, is_finished: 0 };
    const next = { current_time: 3600, is_finished: 0 };
    assert.equal(measureStep(prev, next, movie, 7200).seconds, 0, 'an hour in one save is a seek');
    assert.equal(measureStep(prev, next, movie, 7200, 'player', 3500).seconds, 3600);
  });

  test('a mark button reads how far audio got from its position', () => {
    const book = { media_type: 'audiobook' };
    const prev = { current_time: 950, duration: 1000, progress_percent: 0, is_finished: 0 };
    assert.equal(measureStep(prev, { current_time: 0, is_finished: 1 }, book, 60, 'manual').finished, true);
  });

  test('a year runs from local midnight', () => {
    const p = resolvePeriod({ period: 'year', year: 2026, tz: -300 });
    assert.equal(p.from, '2026-01-01 05:00:00');
    assert.equal(p.to, '2027-01-01 05:00:00');
    assert.equal(resolvePeriod({ period: 'month', year: 2026, month: 13 }), null);
  });
});

describe('/api/stats/recap', () => {
  let server;
  let adminToken;
  let viewerToken;
  let viewerId;

  before(async () => {
    server = await startTestServer();
    ({ token: adminToken } = await setupAdmin(server.baseUrl));
    await seedItems(server.dataDir, 3, { mediaType: 'movie', libraryType: 'movies' });
    const db = await openDb(server.dataDir);
    await db.run("UPDATE items SET duration = 1000, total_pages = 0, genres = 'Drama, Mystery' WHERE id LIKE 'seed-%'");
    await db.close();
    const created = await sendJson(server.baseUrl, 'POST', '/users', adminToken, { username: 'viewer', password: 'viewer-password-1' });
    viewerId = created.body.user.id;
    viewerToken = await login(server.baseUrl, 'viewer', 'viewer-password-1');
  });

  after(async () => { await server.stop(); });

  test('records watching forward and a finish, skips a seek', async () => {
    const save = (body) => sendJson(server.baseUrl, 'POST', '/progress/seed-00000', adminToken, { duration: 1000, ...body });
    await save({ currentTime: 10 });
    await save({ currentTime: 25 });
    await save({ currentTime: 40 });
    await save({ currentTime: 55 });
    await save({ currentTime: 70 });
    await save({ currentTime: 900 }); // seek
    await save({ currentTime: 912 });
    await save({ currentTime: 990 }); // past 98%: finished (78s in no time is a seek, not counted)

    const tz = 0;
    const { status, body } = await getJson(server.baseUrl, `/stats/recap?period=all&tz=${tz}`, adminToken);
    assert.equal(status, 200);
    assert.equal(body.me.totals.watchSeconds, 82, '10 + 15 × 4 + 12');
    assert.equal(body.me.byType.movie.finishes, 1);
    assert.equal(body.me.top.movies[0].itemId, 'seed-00000');
    assert.equal(body.me.top.genres[0].title, 'Drama');
    assert.equal(body.server.totals.watchSeconds, 82);
    assert.equal(body.sharing, false);
    assert.equal(body.compare, null);
  });

  test('watching again counts a second finish', async () => {
    const save = (body) => sendJson(server.baseUrl, 'POST', '/progress/seed-00000', adminToken, { duration: 1000, ...body });
    await save({ currentTime: 5 });
    await save({ currentTime: 985 });
    const { body } = await getJson(server.baseUrl, '/stats/recap?period=all', adminToken);
    assert.equal(body.me.byType.movie.finishes, 2);
    assert.equal(body.me.replays[0].finishes, 2);
  });

  test('marking a title watched adds no time or finish', async () => {
    await sendJson(server.baseUrl, 'POST', '/progress/seed-00001', viewerToken, { currentTime: 1000, duration: 1000, isFinished: 1, mark: true });
    const { body } = await getJson(server.baseUrl, '/stats/recap?period=all', viewerToken);
    assert.equal(body.me.totals.seconds, 0);
    assert.equal(body.me.totals.finishes, 0);
    assert.equal(body.server.totals.watchSeconds, 82, 'the whole server, counts only');
    assert.equal(body.server.top, undefined, 'never what anyone watched');
    assert.equal(body.server.months, undefined);
  });

  test('comparison only lists accounts that share, and only to them', async () => {
    await sendJson(server.baseUrl, 'POST', '/progress/seed-00002', viewerToken, { currentTime: 12, duration: 1000 });
    let r = await getJson(server.baseUrl, '/stats/recap?period=all', viewerToken);
    assert.equal(r.body.compare, null);

    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/users/preferences', viewerToken, { shareStats: 'yes' })).status, 400);
    await sendJson(server.baseUrl, 'PATCH', '/users/preferences', viewerToken, { shareStats: true });
    r = await getJson(server.baseUrl, '/stats/recap?period=all', viewerToken);
    assert.deepEqual(r.body.compare.map((u) => u.username), ['viewer'], 'the admin has not opted in');

    await sendJson(server.baseUrl, 'PATCH', '/users/preferences', adminToken, { shareStats: true });
    r = await getJson(server.baseUrl, '/stats/recap?period=all', viewerToken);
    assert.deepEqual(r.body.compare.map((u) => u.username).sort(), ['admin', 'viewer'].sort());
  });

  test('breakdown lists titles with finishes and time, and keeps people apart', async () => {
    const own = await getJson(server.baseUrl, '/stats/breakdown?period=all', adminToken);
    assert.equal(own.status, 200);
    const mine = await getJson(server.baseUrl, '/stats/breakdown?period=all&userId=me', adminToken);
    const row = mine.body.rows.find((r) => r.itemId === 'seed-00000');
    assert.equal(row.finishes, 2);
    assert.ok(row.seconds >= 82);
    assert.equal(row.days, 1);

    const viewer = await getJson(server.baseUrl, '/stats/breakdown?period=all', viewerToken);
    assert.deepEqual(viewer.body.rows.map((r) => r.itemId), ['seed-00002'], 'only their own');
    assert.equal((await getJson(server.baseUrl, '/stats/breakdown?period=all&group=user', viewerToken)).status, 403);
    const sneaky = await getJson(server.baseUrl, '/stats/breakdown?period=all&userId=anyone', viewerToken);
    assert.deepEqual(sneaky.body.rows.map((r) => r.itemId), ['seed-00002'], 'userId is ignored for non-admins');

    const people = await getJson(server.baseUrl, '/stats/breakdown?period=all&group=user&sort=name&dir=asc', adminToken);
    assert.deepEqual(people.body.rows.map((r) => r.name), ['admin', 'viewer']);
    const genres = await getJson(server.baseUrl, '/stats/breakdown?period=all&group=genre', adminToken);
    assert.deepEqual(genres.body.rows.map((r) => r.name).sort(), ['Drama', 'Mystery']);
    assert.equal(row.episode, null, 'a movie has no episode code');
    const search = await getJson(server.baseUrl, '/stats/breakdown?period=all&q=00002', adminToken);
    assert.equal(search.body.total, 1);
  });

  test('admin sees every account; others may not', async () => {
    assert.equal((await getJson(server.baseUrl, '/stats/recap/admin?period=all', viewerToken)).status, 403);
    const { body } = await getJson(server.baseUrl, '/stats/recap/admin?period=all', adminToken);
    assert.equal(body.users.length, 2);
    assert.equal(body.report.top.titles[0].itemId, 'seed-00000', 'a 12-second play is too short for the top list');
    const one = await getJson(server.baseUrl, `/stats/recap/admin?period=all&userId=${viewerId}`, adminToken);
    assert.equal(one.body.report.totals.watchSeconds, 12);
    assert.equal((await getJson(server.baseUrl, '/stats/recap?period=decade', adminToken)).status, 400);
  });
  test('a single day and a range pick out the same plays; totals match the list', async () => {
    const now = new Date();
    const [y, m, d] = [now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate()];
    const today = now.toISOString().slice(0, 10);
    const all = (await getJson(server.baseUrl, '/stats/recap/admin?period=all&tz=0', adminToken)).body.report;
    const day = (await getJson(server.baseUrl, `/stats/recap/admin?period=day&year=${y}&month=${m}&day=${d}&tz=0`, adminToken)).body.report;
    const range = (await getJson(server.baseUrl, `/stats/recap/admin?period=range&start=${today}&end=${today}&tz=0`, adminToken)).body.report;
    assert.equal(day.totals.seconds, all.totals.seconds);
    assert.equal(range.totals.seconds, all.totals.seconds);
    assert.equal(day.days[0].watch, all.totals.watchSeconds, 'days split by watch / listen / read');
    const yesterday = new Date(now.getTime() - 86400000);
    const before = (await getJson(server.baseUrl, `/stats/recap/admin?period=day&year=${yesterday.getUTCFullYear()}&month=${yesterday.getUTCMonth() + 1}&day=${yesterday.getUTCDate()}&tz=0`, adminToken)).body.report;
    assert.equal(before.totals.seconds, 0);
    assert.equal((await getJson(server.baseUrl, '/stats/recap?period=range&start=2026-01-02&end=2026-01-01', adminToken)).status, 400);

    const list = (await getJson(server.baseUrl, '/stats/breakdown?period=all&tz=0&limit=5000', adminToken)).body;
    assert.equal(list.totals.seconds, all.totals.seconds, 'the list adds up to the dashboard');
    assert.equal(list.totals.finishes, all.totals.finishes);
  });

  test('play saved offline lands when it happened', async () => {
    const db = await openDb(server.dataDir);
    await db.run("UPDATE items SET duration = 100000 WHERE id = 'seed-00001'");
    await db.close();
    const save = (body) => sendJson(server.baseUrl, 'POST', '/progress/seed-00001', adminToken, { duration: 100000, ...body });
    await save({ currentTime: 100 });
    const to = Date.now() - 60000;
    const from = to - 3600 * 1000;
    await save({ currentTime: 3700, playedFrom: from, playedTo: to });
    const db2 = await openDb(server.dataDir);
    const rows = await db2.all("SELECT hour, seconds FROM play_hours WHERE item_id = 'seed-00001' AND user_id = (SELECT id FROM users WHERE username = 'admin') ORDER BY hour");
    await db2.close();
    const total = rows.reduce((a, r) => a + r.seconds, 0);
    assert.ok(Math.abs(total - 3700) < 1, `the hour offline counts (got ${total})`);
    const earliest = new Date(`${rows[0].hour.replace(' ', 'T')}Z`).getTime();
    assert.ok(earliest <= from, 'spread back over the hour it was played');

    // Made-up times are ignored: a jump with a window in the future is a seek.
    await save({ currentTime: 9000, playedFrom: Date.now() - 1000, playedTo: Date.now() + 86400000 });
    const db3 = await openDb(server.dataDir);
    const after = await db3.get("SELECT SUM(seconds) AS s FROM play_hours WHERE item_id = 'seed-00001' AND user_id = (SELECT id FROM users WHERE username = 'admin')");
    await db3.close();
    assert.ok(Math.abs(after.s - 3700) < 1);
  });

  test('a bare finished flag (the TV mark button) is a mark, not a finish', async () => {
    await sendJson(server.baseUrl, 'POST', '/progress/seed-00002', adminToken, { isFinished: 1 });
    const { body } = await getJson(server.baseUrl, '/stats/breakdown?period=all&userId=me', adminToken);
    const row = body.rows.find((r) => r.itemId === 'seed-00002');
    assert.equal(row?.finishes || 0, 0);
  });

  test('the dashboard layout is stored per board and checked', async () => {
    const ok = await sendJson(server.baseUrl, 'PATCH', '/users/preferences', viewerToken, { statsLayout: { me: { hidden: ['calendar'], order: ['tiles', 'activity'] } } });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.preferences.statsLayout.me.hidden, ['calendar']);
    for (const bad of [{ other: {} }, { me: { hidden: 'calendar' } }, { me: { hidden: ['<b>'] } }, { me: { extra: [] } }, []]) {
      assert.equal((await sendJson(server.baseUrl, 'PATCH', '/users/preferences', viewerToken, { statsLayout: bad })).status, 400, JSON.stringify(bad));
    }
  });
});

describe('estimating play history from older data', () => {
  test('spreads saved progress over viewing sessions; marked-read titles get only a finish', async () => {
    let server = await startTestServer();
    await setupAdmin(server.baseUrl);
    await seedItems(server.dataDir, 3, { mediaType: 'movie', libraryType: 'movies' });
    await server.stopKeepData();

    const db = await openDb(server.dataDir);
    const user = await db.get('SELECT id FROM users LIMIT 1');
    await db.run("UPDATE items SET duration = 3600 WHERE id LIKE 'seed-%'");
    // In progress, two sessions: 1800s of play split 1:2.
    await db.run(`INSERT INTO user_progress (user_id, item_id, "current_time", duration, progress_percent, is_finished, updated_at)
      VALUES (?, 'seed-00000', 1800, 3600, 50, 0, '2026-03-02 20:00:00')`, [user.id]);
    await db.run(`INSERT INTO view_sessions (id, user_id, item_id, started_at, ended_at, duration_seconds) VALUES
      ('s1', ?, 'seed-00000', '2026-03-01 20:10:00', '2026-03-01 20:30:00', 1000),
      ('s2', ?, 'seed-00000', '2026-03-02 19:00:00', '2026-03-02 20:00:00', 2000)`, [user.id, user.id]);
    // Finished, no session: a finish, no time.
    await db.run(`INSERT INTO user_progress (user_id, item_id, "current_time", duration, progress_percent, is_finished, updated_at)
      VALUES (?, 'seed-00001', 0, 3600, 100, 1, '2026-04-01 10:00:00')`, [user.id]);
    await db.run("DELETE FROM settings WHERE key = 'play_history_backfill'");
    await db.close();

    server = await startTestServer({ dataDir: server.dataDir });
    try {
      const check = await openDb(server.dataDir);
      const hours = await check.all('SELECT item_id, hour, seconds, estimated FROM play_hours ORDER BY hour');
      assert.deepEqual(hours.map((h) => [h.hour, Math.round(h.seconds), h.estimated]), [
        ['2026-03-01 20:00:00', 600, 1],
        ['2026-03-02 19:00:00', 1200, 1]
      ]);
      const finishes = await check.all('SELECT item_id, estimated FROM play_finishes');
      assert.deepEqual(finishes.map((f) => [f.item_id, f.estimated]), [['seed-00001', 1]]);
      await check.close();
    } finally {
      await server.stop();
    }
  });
});
