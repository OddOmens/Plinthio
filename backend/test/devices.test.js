import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, authed } from './helpers/server.js';

// Signed-in devices: every sign-in is a session of its own that can be listed, named and
// signed out. The server trusts 127.0.0.1 as its proxy, and each request comes "from" an
// address of its own so the sign-in rate limits never get in the way.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-devices-unit-'));
process.env.JWT_SECRET = 'test-secret';
const sessions = await import('../src/services/sessions.js');

describe('what a device is called', () => {
  const cases = [
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'browser', 'Safari on iPhone'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'browser', 'Chrome on Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'browser', 'Firefox on Linux'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 'browser', 'Safari on Mac'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'browser', 'Edge on Windows'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'browser', 'Chrome on Android'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', 'browser', 'Home Screen app on iPhone'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', 'desktop-app', 'Plinthio for Mac'],
    ['Plinthio/1 CFNetwork/1568.200.51 Darwin/24.1.0', 'ios-app', 'Plinthio for Apple devices'],
    ['okhttp/5.5.1', 'tv-app', 'Plinthio for Google TV'],
    ['Plinthio-Desktop/0.1.0', 'desktop-app', 'Plinthio for desktop'],
    ['curl/8.5.0', 'other', 'curl'],
    ['', 'other', 'Unknown device'],
    [undefined, 'other', 'Unknown device']
  ];
  for (const [ua, client, description] of cases) {
    test(`${ua === undefined ? 'no user agent' : JSON.stringify(ua).slice(0, 60)} → ${description}`, () => {
      assert.deepEqual(sessions.describeUserAgent(ua), { client, description });
    });
  }

  test('a name is one short line; empty or null clears it', () => {
    assert.deepEqual(sessions.cleanSessionName('  Living\nroom  TV '), { name: 'Living room TV' });
    assert.deepEqual(sessions.cleanSessionName(''), { name: null });
    assert.deepEqual(sessions.cleanSessionName(null), { name: null });
    assert.ok(sessions.cleanSessionName('x'.repeat(41)).problem);
    assert.deepEqual(sessions.cleanSessionName('x'.repeat(40)), { name: 'x'.repeat(40) });
    assert.ok(sessions.cleanSessionName(42).problem);
  });

  test('activity is written at most once every five minutes per session', () => {
    const now = Date.now();
    assert.equal(sessions.shouldTouch('throttle-a', now), true);
    assert.equal(sessions.shouldTouch('throttle-a', now + 1000), false);
    assert.equal(sessions.shouldTouch('throttle-a', now + sessions.TOUCH_INTERVAL_MS - 1), false);
    assert.equal(sessions.shouldTouch('throttle-b', now + 1000), true, 'each session on its own');
    assert.equal(sessions.shouldTouch('throttle-a', now + sessions.TOUCH_INTERVAL_MS), true);
  });
});

describe('signed-in devices', () => {
  let server;
  let base;
  let addr = 10;
  const nextHome = () => `192.168.7.${addr++ % 250}`;

  const req = async (method, url, { from, token, apiKey, body, ua } = {}) => {
    const headers = { 'x-forwarded-for': from || nextHome() };
    if (token) Object.assign(headers, authed(token));
    if (apiKey) headers['x-api-key'] = apiKey;
    if (ua) headers['user-agent'] = ua;
    if (body) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}/api${url}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: data };
  };
  const login = async (account, ua) => (await req('POST', '/auth/login', { body: account, ua })).body;
  const sidOf = (token) => jwt.decode(token).sid;
  const list = async (token) => (await req('GET', '/auth/sessions', { token })).body;
  const media = (mediaToken) => fetch(`${base}/api/media/intro?token=${encodeURIComponent(mediaToken)}`, { headers: { 'x-forwarded-for': nextHome() } });
  const withDb = async (run) => {
    const db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    try { return await run(db); } finally { await db.close(); }
  };
  const isSignedOut = (res) => res.status === 401 && res.body?.code === 'P101';

  const ADMIN = { username: 'owner', password: 'owner-password-1' };
  const GUEST = { username: 'guest', password: 'guest-password-1' };
  const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  let adminToken;
  let guestId;

  before(async () => {
    server = await startTestServer({ env: { TRUST_PROXY: 'loopback' } });
    base = server.baseUrl;
    adminToken = (await req('POST', '/auth/setup', { body: { ...ADMIN } })).body.token;
    guestId = (await req('POST', '/users', { token: adminToken, body: { ...GUEST } })).body.user.id;
  });
  after(async () => { await server.stop(); });

  test('setup signs the admin in on a session of its own', async () => {
    assert.ok(sidOf(adminToken));
    const { sessions: mine, currentIsLegacy } = await list(adminToken);
    assert.equal(currentIsLegacy, false);
    const current = mine.find((s) => s.current);
    assert.equal(current.id, sidOf(adminToken));
    assert.equal(current.via, 'setup');
  });

  test('signing in starts a session, listed as this one with a description', async () => {
    const { token, mediaToken } = await login(GUEST, FIREFOX);
    assert.match(sidOf(token), /^[a-f0-9]{32}$/);
    assert.equal(jwt.decode(mediaToken).sid, sidOf(token), 'the media token belongs to the same session');
    const { sessions: mine } = await list(token);
    assert.equal(mine.length, 1);
    const [s] = mine;
    assert.equal(s.current, true);
    assert.equal(s.description, 'Firefox on Linux');
    assert.equal(s.client, 'browser');
    assert.equal(s.via, 'password');
    assert.equal(s.network, 'home');
    assert.match(s.ip, /^192\.168\.7\./);
    assert.equal(s.name, null);
    assert.ok(s.createdAt && s.lastSeenAt);
  });

  test('a second sign-in is a second session; signing it out ends its tokens and keeps this one', async () => {
    const first = await login(GUEST, FIREFOX);
    const second = await login(GUEST, IPHONE);
    assert.notEqual(sidOf(first.token), sidOf(second.token));
    const listed = (await list(first.token)).sessions;
    const other = listed.find((s) => s.id === sidOf(second.token));
    assert.equal(other.current, false);
    assert.equal(other.description, 'Safari on iPhone');

    assert.notEqual((await media(second.mediaToken)).status, 401, 'the media token works while the session does');
    assert.deepEqual((await req('DELETE', `/auth/sessions/${other.id}`, { token: first.token })).body, { ok: true });

    const refused = await req('GET', '/auth/me', { token: second.token });
    assert.ok(isSignedOut(refused), 'answered as a signed-out token');
    assert.equal(refused.body.error, 'Session was signed out, please log in again');
    assert.ok(isSignedOut(await req('POST', '/auth/refresh', { token: second.token })), 'and cannot be renewed');
    assert.equal((await media(second.mediaToken)).status, 401, 'its media token stops too');
    assert.equal((await req('GET', '/auth/me', { token: first.token })).status, 200);
    assert.ok(!(await list(first.token)).sessions.some((s) => s.id === other.id), 'no longer listed');
    assert.equal((await req('DELETE', `/auth/sessions/${other.id}`, { token: first.token })).status, 404, 'once only');
  });

  test('signing out this device is allowed', async () => {
    const { token } = await login(GUEST);
    assert.deepEqual((await req('DELETE', `/auth/sessions/${sidOf(token)}`, { token })).body, { ok: true });
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token })));
  });

  test('a device can be named, and the name cleared', async () => {
    const { token } = await login(GUEST);
    const sid = sidOf(token);
    const named = await req('PATCH', `/auth/sessions/${sid}`, { token, body: { name: '  Kitchen   iPad ' } });
    assert.equal(named.status, 200);
    assert.equal(named.body.session.name, 'Kitchen iPad');
    assert.equal(named.body.session.current, true);
    assert.equal((await list(token)).sessions.find((s) => s.id === sid).name, 'Kitchen iPad');
    const tooLong = await req('PATCH', `/auth/sessions/${sid}`, { token, body: { name: 'x'.repeat(41) } });
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.body.code, 'P001');
    assert.equal((await req('PATCH', `/auth/sessions/${sid}`, { token, body: { name: null } })).body.session.name, null);
    assert.equal((await req('PATCH', '/auth/sessions/0123456789abcdef0123456789abcdef', { token, body: { name: 'x' } })).status, 404);
  });

  test('signing out the other devices keeps this one', async () => {
    const keep = await login(GUEST);
    const a = await login(GUEST);
    const b = await login(GUEST);
    const res = await req('POST', '/auth/sessions/sign-out-others', { token: keep.token });
    assert.equal(res.status, 200);
    assert.ok(res.body.count >= 2);
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: a.token })));
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: b.token })));
    assert.equal((await req('GET', '/auth/me', { token: keep.token })).status, 200);
    const { sessions: left } = await list(keep.token);
    assert.deepEqual(left.map((s) => s.id), [sidOf(keep.token)]);
    assert.equal((await req('POST', '/auth/sessions/sign-out-others', { token: keep.token })).body.count, 0);
  });

  test('another account can neither see nor sign out your devices', async () => {
    const guest = await login(GUEST);
    const adminSid = sidOf(adminToken);
    assert.ok(!(await list(guest.token)).sessions.some((s) => s.id === adminSid));
    assert.equal((await req('DELETE', `/auth/sessions/${adminSid}`, { token: guest.token })).status, 404);
    assert.equal((await req('PATCH', `/auth/sessions/${adminSid}`, { token: guest.token, body: { name: 'mine now' } })).status, 404);
    assert.equal((await req('GET', `/users/${(await req('GET', '/auth/me', { token: adminToken })).body.user.id}/sessions`, { token: guest.token })).status, 403);
    assert.equal((await req('GET', '/auth/me', { token: adminToken })).status, 200);
  });

  test('an admin can see someone\'s devices and sign one out', async () => {
    const guest = await login(GUEST, IPHONE);
    const listed = await req('GET', `/users/${guestId}/sessions`, { token: adminToken });
    assert.equal(listed.status, 200);
    const s = listed.body.sessions.find((x) => x.id === sidOf(guest.token));
    assert.equal(s.description, 'Safari on iPhone');
    assert.match(s.ip, /^192\.168\.7\./);
    assert.ok(listed.body.sessions.every((x) => x.current === false), 'none is the admin\'s own');

    const adminId = (await req('GET', '/auth/me', { token: adminToken })).body.user.id;
    const own = await req('GET', `/users/${adminId}/sessions`, { token: adminToken });
    assert.equal(own.body.sessions.find((x) => x.current).id, sidOf(adminToken));

    assert.equal((await req('DELETE', `/users/${guestId}/sessions/${sidOf(adminToken)}`, { token: adminToken })).status, 404, 'only that account\'s sessions');
    assert.deepEqual((await req('DELETE', `/users/${guestId}/sessions/${s.id}`, { token: adminToken })).body, { ok: true });
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: guest.token })));
    assert.match(server.output(), /Admin "owner" signed out a device of "guest" \(Safari on iPhone\)/);
    assert.doesNotMatch(server.output(), new RegExp(guest.token.split('.')[2]), 'tokens are never logged');
    assert.equal((await req('GET', '/users/no-such-user/sessions', { token: adminToken })).status, 404);
  });

  test('API keys are not sessions: they can\'t manage devices and are untouched by signing devices out', async () => {
    const guest = await login(GUEST);
    const key = (await req('POST', '/keys', { token: guest.token, body: { name: 'script', password: GUEST.password } })).body.key.key;
    assert.equal((await req('GET', '/auth/sessions', { apiKey: key })).status, 403);
    assert.equal((await req('POST', '/auth/sessions/sign-out-others', { apiKey: key })).status, 403);
    assert.equal((await req('DELETE', `/auth/sessions/${sidOf(guest.token)}`, { apiKey: key })).status, 403);
    assert.equal((await req('GET', `/users/${guestId}/sessions`, { apiKey: key })).status, 403);

    await req('DELETE', `/auth/sessions/${sidOf(guest.token)}`, { token: guest.token });
    const me = await req('GET', '/auth/me', { apiKey: key });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.username, 'guest');
  });

  test('renewing keeps the session', async () => {
    const { token } = await login(GUEST);
    const renewed = await req('POST', '/auth/refresh', { token });
    assert.equal(renewed.status, 200);
    assert.equal(sidOf(renewed.body.token), sidOf(token));
    assert.equal(jwt.decode(renewed.body.mediaToken).sid, sidOf(token));
    const fresh = await req('POST', '/auth/media-token', { token: renewed.body.token });
    assert.equal(jwt.decode(fresh.body.mediaToken).sid, sidOf(token));
  });

  test('a token from before devices were listed still works, and gets a session when renewed', async () => {
    const before = (await withDb((db) => db.get('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [guestId]))).n;
    const legacy = jwt.sign({ userId: guestId, username: 'guest', role: 'viewer', tokenVersion: 0, typ: 'session' },
      'test-secret-not-used-anywhere-real', { expiresIn: '7d' });
    const legacyMedia = jwt.sign({ userId: guestId, tokenVersion: 0, typ: 'media' }, 'test-secret-not-used-anywhere-real', { expiresIn: '1h' });
    assert.equal((await req('GET', '/auth/me', { token: legacy })).status, 200);
    assert.notEqual((await media(legacyMedia)).status, 401);
    const listed = await list(legacy);
    assert.equal(listed.currentIsLegacy, true);
    assert.ok(listed.sessions.every((s) => !s.current));

    const renewed = await req('POST', '/auth/refresh', { token: legacy, ua: FIREFOX });
    assert.equal(renewed.status, 200);
    const sid = sidOf(renewed.body.token);
    assert.match(sid, /^[a-f0-9]{32}$/);
    const after = await list(renewed.body.token);
    assert.equal(after.currentIsLegacy, false);
    const s = after.sessions.find((x) => x.current);
    assert.equal(s.id, sid);
    assert.equal(s.via, null);
    assert.equal(s.description, 'Firefox on Linux');
    assert.equal((await withDb((db) => db.get('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [guestId]))).n, before + 1);
  });

  test('an old token renewed twice is one device, and signing that device out ends the old token too', async () => {
    const legacy = jwt.sign({ userId: guestId, username: 'guest', role: 'viewer', tokenVersion: 0, typ: 'session', n: 'twice' },
      'test-secret-not-used-anywhere-real', { expiresIn: '7d' });
    const count = async () => (await withDb((db) => db.get('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [guestId]))).n;
    const before = await count();
    const [a, b] = await Promise.all([
      req('POST', '/auth/refresh', { token: legacy, ua: FIREFOX }),
      req('POST', '/auth/refresh', { token: legacy, ua: FIREFOX })
    ]);
    assert.equal(sidOf(a.body.token), sidOf(b.body.token));
    assert.equal(await count(), before + 1);

    const other = await login(GUEST);
    const listed = await list(legacy);
    assert.equal(listed.currentIsLegacy, true);
    assert.equal(listed.sessions.find((s) => s.current)?.id, sidOf(a.body.token), 'the old token is marked as the device it became');
    assert.equal((await req('POST', '/auth/sessions/sign-out-others', { token: legacy })).status, 200);
    assert.equal((await req('GET', '/auth/me', { token: legacy })).status, 200, 'signing out the others keeps the old token');
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: other.token })));

    const fresh = await login(GUEST);
    assert.equal((await req('DELETE', `/auth/sessions/${sidOf(a.body.token)}`, { token: fresh.token })).status, 200);
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: legacy })));
    assert.ok(isSignedOut(await req('POST', '/auth/refresh', { token: legacy })), 'and it cannot be renewed into a new session');
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: a.body.token })));

    await withDb((db) => db.run(`UPDATE user_sessions SET revoked_at = datetime('now', '-2 days') WHERE id = ?`, [sidOf(a.body.token)]));
    await list(fresh.token);
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: legacy })), 'kept until the old token has expired');
  });

  test('a token naming a session that never existed is refused like a signed-out one', async () => {
    const forged = jwt.sign({ userId: guestId, username: 'guest', role: 'viewer', tokenVersion: 0, typ: 'session', sid: '0123456789abcdef0123456789abcdef' },
      'test-secret-not-used-anywhere-real', { expiresIn: '7d' });
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: forged })));
    const adminSidAsGuest = jwt.sign({ userId: guestId, username: 'guest', role: 'viewer', tokenVersion: 0, typ: 'session', sid: sidOf(adminToken) },
      'test-secret-not-used-anywhere-real', { expiresIn: '7d' });
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: adminSidAsGuest })), 'a session belongs to one account');
  });

  test('signing in with a code starts a session named after the device', async () => {
    const guest = await login(GUEST);
    const tv = '192.168.7.251';
    const started = (await req('POST', '/auth/device/start', { from: tv, body: { deviceName: 'Living room TV' }, ua: 'okhttp/5.5.1' })).body;
    assert.equal((await req('POST', '/auth/device/approve', { token: guest.token, body: { code: started.code } })).status, 200);
    const polled = (await req('POST', '/auth/device/poll', { from: tv, body: { deviceToken: started.deviceToken }, ua: 'okhttp/5.5.1' })).body;
    assert.equal(polled.status, 'approved');
    const s = (await list(guest.token)).sessions.find((x) => x.id === sidOf(polled.token));
    assert.equal(s.name, 'Living room TV');
    assert.equal(s.via, 'code');
    assert.equal(s.client, 'tv-app');
    assert.equal(s.description, 'Plinthio for Google TV');
    assert.equal(s.ip, tv);
  });

  test('activity is noted at most every five minutes, so a busy device costs little', async () => {
    const { token } = await login(GUEST);
    const sid = sidOf(token);
    await withDb((db) => db.run(`UPDATE user_sessions SET last_seen_at = '2000-01-01 00:00:00', ip = '10.9.9.9' WHERE id = ?`, [sid]));
    await req('GET', '/auth/me', { token });
    await new Promise((r) => setTimeout(r, 100));
    const row = await withDb((db) => db.get('SELECT last_seen_at, ip FROM user_sessions WHERE id = ?', [sid]));
    assert.deepEqual(row, { last_seen_at: '2000-01-01 00:00:00', ip: '10.9.9.9' }, 'signed in a moment ago, so not written again yet');
  });

  test('sessions idle past a token\'s lifetime, or signed out a day ago, are pruned', async () => {
    const { token } = await login(GUEST);
    await withDb(async (db) => {
      await db.run(`INSERT INTO user_sessions (id, user_id, last_seen_at) VALUES ('idle-session', ?, datetime('now', '-9 days'))`, [guestId]);
      await db.run(`INSERT INTO user_sessions (id, user_id, via, revoked_at) VALUES ('old-revoked', ?, 'password', datetime('now', '-2 days'))`, [guestId]);
      await db.run(`INSERT INTO user_sessions (id, user_id, revoked_at) VALUES ('old-token-revoked', ?, datetime('now', '-2 days'))`, [guestId]);
      await db.run(`INSERT INTO user_sessions (id, user_id, last_seen_at) VALUES ('recent-session', ?, datetime('now', '-6 days'))`, [guestId]);
    });
    const ids = (await list(token)).sessions.map((s) => s.id);
    assert.ok(ids.includes('recent-session'));
    assert.ok(!ids.includes('idle-session'));
    const left = await withDb((db) => db.all(`SELECT id FROM user_sessions WHERE id IN ('idle-session', 'old-revoked', 'old-token-revoked', 'recent-session') ORDER BY id`));
    assert.deepEqual(left.map((r) => r.id), ['old-token-revoked', 'recent-session'], 'an old token\'s signed-out session stays until that token has expired');
  });

  test('signing out everywhere ends every session', async () => {
    const a = await login(GUEST);
    const b = await login(GUEST);
    assert.equal((await req('POST', '/auth/sign-out-everywhere', { token: a.token })).status, 200);
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: b.token })));
    const live = await withDb((db) => db.get('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL', [guestId]));
    assert.equal(live.n, 0);
    const again = await login(GUEST);
    assert.deepEqual((await list(again.token)).sessions.map((s) => s.id), [sidOf(again.token)]);
  });

  test('changing the password ends every session', async () => {
    const a = await login(GUEST);
    const b = await login(GUEST);
    const changed = await req('PATCH', '/users/password', { token: a.token, body: { currentPassword: GUEST.password, newPassword: 'guest-password-2' } });
    assert.equal(changed.status, 200);
    GUEST.password = 'guest-password-2';
    const live = await withDb((db) => db.get('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL', [guestId]));
    assert.equal(live.n, 0);
    assert.ok(isSignedOut(await req('GET', '/auth/me', { token: b.token })));
  });

  test('deleting an account removes its sessions', async () => {
    const temp = (await req('POST', '/users', { token: adminToken, body: { username: 'temp', password: 'temp-password-1' } })).body.user;
    await login({ username: 'temp', password: 'temp-password-1' });
    assert.equal((await withDb((db) => db.get('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [temp.id]))).n, 1);
    assert.equal((await req('DELETE', `/users/${temp.id}`, { token: adminToken })).status, 200);
    assert.equal((await withDb((db) => db.get('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [temp.id]))).n, 0);
  });
});
