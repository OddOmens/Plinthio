import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import fs from 'fs';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, authed } from './helpers/server.js';

// Signing a TV in with a code: the store on its own first, then the routes against a real
// server. As in access-and-2fa.test.js the server trusts 127.0.0.1 as its proxy, so each
// request says where it "comes from" with X-Forwarded-For.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-device-login-unit-'));
process.env.JWT_SECRET = 'test-secret';
const store = await import('../src/services/deviceLogin.js');

describe('sign-in code store', () => {
  test('a code is eight characters that are hard to misread, and finds its pairing however it is typed', () => {
    const { pairing } = store.startPairing({ deviceName: 'Living room TV', address: '10.0.0.1', where: 'home' });
    assert.match(pairing.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    assert.match(pairing.deviceToken, /^[a-f0-9]{64}$/);
    const typed = `${pairing.code.slice(0, 4).toLowerCase()}-${pairing.code.slice(4).toLowerCase()} `;
    assert.equal(store.pairingForCode(typed), pairing);
    assert.equal(store.pairingForCode('AAAA-AAAA'), null);
    assert.equal(store.pairingForCode(undefined), null);
    store.endPairing(pairing);
  });

  test('a pairing lasts ten minutes, for the code and for the device alike', () => {
    const now = Date.now();
    const { pairing } = store.startPairing({ address: '10.0.0.2', where: 'home' }, now);
    const justBefore = now + store.PAIRING_TTL_MS - 1;
    assert.equal(store.pairingForCode(pairing.code, justBefore), pairing);
    assert.equal(store.pairingForDevice(pairing.deviceToken, justBefore), pairing);
    assert.equal(store.pairingForCode(pairing.code, now + store.PAIRING_TTL_MS), null);
    assert.equal(store.pairingForDevice(pairing.deviceToken, now + store.PAIRING_TTL_MS), null);
  });

  test('a code is answered once: approved or refused, it no longer finds the pairing', () => {
    const first = store.startPairing({ address: '10.0.0.3', where: 'home' }).pairing;
    store.approvePairing(first, { id: 'user-1', token_version: 4 });
    assert.equal(store.pairingForCode(first.code), null);
    const waiting = store.pairingForDevice(first.deviceToken);
    assert.deepEqual([waiting.status, waiting.userId, waiting.tokenVersion], ['approved', 'user-1', 4]);
    store.endPairing(first);
    assert.equal(store.pairingForDevice(first.deviceToken), null);

    const second = store.startPairing({ address: '10.0.0.3', where: 'home' }).pairing;
    store.denyPairing(second);
    assert.equal(store.pairingForCode(second.code), null);
    assert.equal(store.pairingForDevice(second.deviceToken).status, 'denied');
    store.endPairing(second);
  });

  test('one address can only have so many codes waiting, and expired ones make room again', () => {
    const now = Date.now();
    const address = '10.0.0.4';
    for (let i = 0; i < store.MAX_PAIRINGS_PER_ADDRESS; i++) {
      assert.ok(store.startPairing({ address, where: 'home' }, now).pairing);
    }
    assert.deepEqual(store.startPairing({ address, where: 'home' }, now), { problem: 'address' });
    assert.ok(store.startPairing({ address: '10.0.0.5', where: 'home' }, now).pairing, 'another address is unaffected');
    assert.ok(store.startPairing({ address, where: 'home' }, now + store.PAIRING_TTL_MS).pairing);
  });

  test('the name a device gives itself is kept short and on one line', () => {
    const named = (deviceName) => store.startPairing({ deviceName, address: `10.1.0.${Math.floor(Math.random() * 250)}`, where: 'home' }).pairing.deviceName;
    assert.equal(named('  Living\nroom\tTV  '), 'Living room TV');
    assert.equal(named('x'.repeat(200)).length, 40);
    assert.equal(named(''), null);
    assert.equal(named({ not: 'a string' }), null);
  });
});

const HOME = '192.168.1.20';
const TV = '192.168.1.50';
let outsideCounter = 1;
const outside = () => `203.0.113.${outsideCounter++}`;

describe('signing a device in with a code', () => {
  let server;
  let base;

  const req = async (method, url, { from = HOME, token, apiKey, body, headers: extra = {} } = {}) => {
    const headers = { 'x-forwarded-for': from, ...extra };
    if (token) Object.assign(headers, authed(token));
    if (apiKey) headers['x-api-key'] = apiKey;
    if (body) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}/api${url}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: data };
  };
  const start = (from = TV, deviceName = 'Living room TV') => req('POST', '/auth/device/start', { from, body: { deviceName } });
  const poll = (deviceToken, from = TV) => req('POST', '/auth/device/poll', { from, body: { deviceToken } });
  const answer = (what, code, token) => req('POST', `/auth/device/${what}`, { token, body: { code } });
  const login = async (account) => (await req('POST', '/auth/login', { body: account })).body.token;
  const withDb = async (run) => {
    const db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    try { await run(db); } finally { await db.close(); }
  };

  const ADMIN = { username: 'owner', password: 'owner-password-1' };
  const GUEST = { username: 'guest', password: 'guest-password-1' };
  let adminToken;
  let guestToken;
  let guestId;

  before(async () => {
    server = await startTestServer({ env: { TRUST_PROXY: 'loopback' } });
    base = server.baseUrl;
    adminToken = (await req('POST', '/auth/setup', { body: { ...ADMIN } })).body.token;
    guestId = (await req('POST', '/users', { token: adminToken, body: { ...GUEST } })).body.user.id;
    guestToken = await login(GUEST);
  });
  after(async () => { await server.stop(); });

  test('the server says it can sign a device in with a code, before anyone signs in', async () => {
    const health = await req('GET', '/health', { from: TV });
    assert.equal(health.body.deviceSignIn, true);
  });

  test('a device gets a code to show and a secret to ask with, and waits', async () => {
    const res = await start();
    assert.equal(res.status, 200);
    assert.match(res.body.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    assert.equal(res.body.expiresIn, 600);
    assert.ok(res.body.interval >= 1);
    assert.equal(res.body.verifyPath, '/link');
    assert.deepEqual((await poll(res.body.deviceToken)).body, { status: 'pending' });
    // The code is for a person to type; it is not what the device asks with.
    assert.equal((await poll(res.body.code)).body.code, 'P114');
    assert.equal((await poll(undefined)).status, 404);
  });

  test('answering a code needs a signed-in session: no sign-in and API keys are refused', async () => {
    const { code } = (await start()).body;
    for (const what of ['lookup', 'approve', 'deny']) {
      assert.equal((await answer(what, code)).status, 401, `${what} without a sign-in`);
    }
    const key = (await req('POST', '/keys', { token: adminToken, body: { name: 'script', password: ADMIN.password } })).body.key.key;
    for (const what of ['lookup', 'approve', 'deny']) {
      const res = await req('POST', `/auth/device/${what}`, { apiKey: key, body: { code } });
      assert.equal(res.status, 403, `${what} with an API key`);
    }
    // None of that answered the code.
    assert.equal((await answer('lookup', code, adminToken)).status, 200);
  });

  test('looking a code up says which device it is and where, without answering it', async () => {
    const started = (await start(TV, 'Bedroom TV')).body;
    const found = await answer('lookup', started.code, adminToken);
    assert.equal(found.status, 200);
    assert.equal(found.body.deviceName, 'Bedroom TV');
    assert.equal(found.body.where, 'home');
    assert.ok(found.body.expiresIn > 590 && found.body.expiresIn <= 600);
    assert.deepEqual((await poll(started.deviceToken)).body, { status: 'pending' });
  });

  test('a wrong code is refused with its own error code', async () => {
    const res = await answer('approve', 'AAAA-AAAA', guestToken);
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'P114');
    assert.equal((await answer('lookup', '', guestToken)).body.code, 'P114');
  });

  test('approving signs the device in as that account, once', async () => {
    const started = (await start()).body;
    const typed = `${started.code.slice(0, 4).toLowerCase()}-${started.code.slice(4)}`;
    const approved = await answer('approve', typed, guestToken);
    assert.deepEqual(approved.body, { approved: true, deviceName: 'Living room TV' });

    const session = await poll(started.deviceToken);
    assert.equal(session.status, 200);
    assert.equal(session.body.status, 'approved');
    assert.equal(session.body.user.username, 'guest');
    assert.ok(session.body.mediaToken);
    const me = await req('GET', '/auth/me', { from: TV, token: session.body.token });
    assert.equal(me.body.user.id, guestId);
    assert.equal((await req('POST', '/auth/refresh', { from: TV, token: session.body.token })).status, 200, 'an ordinary session, renewable like any other');

    // Neither the code nor the device's secret works a second time.
    assert.equal((await poll(started.deviceToken)).body.code, 'P114');
    assert.equal((await answer('approve', started.code, adminToken)).body.code, 'P114');
  });

  test('the sign-in is recorded for the account, from the device\'s address', async () => {
    const { activity } = (await req('GET', '/activity/me', { token: guestToken })).body;
    const fromTv = activity.filter((entry) => entry.type === 'login' && entry.success && entry.ip_address === TV);
    assert.equal(fromTv.length, 1);
  });

  test('refusing a code tells the device so, and ends it', async () => {
    const started = (await start()).body;
    assert.deepEqual((await answer('deny', started.code, adminToken)).body, { denied: true });
    assert.deepEqual((await poll(started.deviceToken)).body, { status: 'denied' });
    assert.equal((await poll(started.deviceToken)).body.code, 'P114');
  });

  test('signing out everywhere before the device collects its session cancels the approval', async () => {
    const started = (await start()).body;
    const token = await login(GUEST);
    assert.equal((await answer('approve', started.code, token)).status, 200);
    assert.equal((await req('POST', '/auth/sign-out-everywhere', { token })).status, 200);
    assert.equal((await poll(started.deviceToken)).body.code, 'P114');
    guestToken = await login(GUEST);
  });

  test('an account that expires before the device collects its session gets none', async () => {
    const started = (await start()).body;
    assert.equal((await answer('approve', started.code, guestToken)).status, 200);
    await withDb((db) => db.run('UPDATE users SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 60000).toISOString(), guestId]));
    const res = await poll(started.deviceToken);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'P103');
    await withDb((db) => db.run('UPDATE users SET expires_at = NULL WHERE id = ?', [guestId]));
  });

  test('a home-only server gives no code to a device outside the home', async () => {
    const res = await start(outside());
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'P109');
  });

  test('a device outside the home is held to the account\'s away-from-home rules, wherever it was approved', async () => {
    await req('PATCH', '/admin/network', { token: adminToken, body: { remoteAccess: true } });
    const away = outside();

    // A home-only account, approving from home, can't put an outside device on.
    await req('PATCH', `/users/${guestId}`, { token: adminToken, body: { remoteAccess: false } });
    let started = (await start(away)).body;
    assert.equal((await answer('lookup', started.code, guestToken)).body.where, 'outside');
    assert.equal((await answer('approve', started.code, guestToken)).status, 200);
    assert.equal((await poll(started.deviceToken, away)).body.code, 'P110');
    await req('PATCH', `/users/${guestId}`, { token: adminToken, body: { remoteAccess: true } });

    // Nor can an account without two-factor, where the server asks for it away from home.
    await req('PATCH', '/admin/network', { token: adminToken, body: { require2faOutside: true } });
    started = (await start(away)).body;
    assert.equal((await answer('approve', started.code, guestToken)).status, 200);
    assert.equal((await poll(started.deviceToken, away)).body.code, 'P112');

    // The same approval for a device at home is fine.
    started = (await start()).body;
    assert.equal((await answer('approve', started.code, guestToken)).status, 200);
    assert.equal((await poll(started.deviceToken)).body.status, 'approved');

    await req('PATCH', '/admin/network', { token: adminToken, body: { require2faOutside: false } });
    started = (await start(away)).body;
    assert.equal((await answer('approve', started.code, guestToken)).status, 200);
    const session = await poll(started.deviceToken, away);
    assert.equal(session.body.status, 'approved');
    assert.equal((await req('GET', '/auth/me', { from: away, token: session.body.token })).status, 200);
    await req('PATCH', '/admin/network', { token: adminToken, body: { remoteAccess: false } });
  });

  test('another site\'s page can\'t start or collect a sign-in', async () => {
    const crossSite = { 'sec-fetch-site': 'cross-site' };
    assert.equal((await req('POST', '/auth/device/start', { from: TV, body: {}, headers: crossSite })).status, 403);
    const started = (await start()).body;
    assert.equal((await req('POST', '/auth/device/poll', { from: TV, body: { deviceToken: started.deviceToken }, headers: crossSite })).status, 403);
  });

  test('a waiting device can keep asking without tripping the sign-in rate limit', async () => {
    const from = '192.168.1.60';
    const started = (await start(from)).body;
    for (let i = 0; i < 70; i++) {
      const res = await poll(started.deviceToken, from);
      if (res.status !== 200) assert.fail(`poll ${i + 1} answered ${res.status}`);
    }
  });

  test('ten wrong codes hold code entry for that account, and not for anyone else', async () => {
    const from = '192.168.1.70';
    const token = await login(GUEST);
    for (let i = 0; i < 10; i++) {
      assert.equal((await req('POST', '/auth/device/lookup', { from, token, body: { code: 'AAAAAAAA' } })).body.code, 'P114');
    }
    const started = (await start()).body;
    const held = await req('POST', '/auth/device/approve', { from, token, body: { code: started.code } });
    assert.equal(held.status, 429);
    assert.equal(held.body.code, 'P108');
    // The owner can still answer it.
    assert.equal((await answer('approve', started.code, adminToken)).status, 200);
  });

  test('one address can only have ten codes waiting', async () => {
    const from = '192.168.1.80';
    for (let i = 0; i < 10; i++) assert.equal((await start(from)).status, 200);
    const res = await start(from);
    assert.equal(res.status, 429);
    assert.equal(res.body.code, 'P005');
    assert.equal((await start('192.168.1.81')).status, 200);
  });
});
