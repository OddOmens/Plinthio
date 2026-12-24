import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, authed } from './helpers/server.js';
import { ERROR_CODES } from '../src/errors.js';

// Refused sign-ins away from home. Whatever the reason, the person outside gets one answer
// (P107, the same status and text), so a guess can't confirm a password. The answer says what
// else it might be, the real reason is kept in the sign-in history, and Admin → Network and
// Admin → Users show which accounts two-factor-away-from-home will turn away.
//
// The server trusts 127.0.0.1 as its proxy, so X-Forwarded-For says where a request is from.
// Every request gets an address of its own, so the per-address limits never decide a test.
let counter = 1;
const home = () => `192.168.7.${counter++}`;
const outside = () => `203.0.113.${counter++}`;

// What the apps show as it comes, so it's spelled out here rather than imported.
const AWAY_MESSAGE = "Wrong username or password. Away from home, an account may also need two-factor or be limited to the home network; ask the server's admin.";

describe('refused sign-ins away from home', () => {
  let server;
  let db;
  let adminToken;
  const ids = {};

  const req = async (method, url, { from = home(), token, body } = {}) => {
    const headers = { 'x-forwarded-for': from };
    if (token) Object.assign(headers, authed(token));
    if (body) headers['content-type'] = 'application/json';
    const res = await fetch(`${server.baseUrl}/api${url}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: data };
  };
  const login = (username, password, from) => req('POST', '/auth/login', { from, body: { username, password } });

  const ADMIN = { username: 'keeper', password: 'keeper-password-1' };
  // No two-factor; refused away from home once it's required there.
  const PLAIN = { username: 'plain', password: 'plain-password-1' };
  // May only use the server at home.
  const HOMEBODY = { username: 'homebody', password: 'homebody-password-1' };
  // Access ended.
  const LAPSED = { username: 'lapsed', password: 'lapsed-password-1' };

  before(async () => {
    server = await startTestServer({ env: { TRUST_PROXY: 'loopback' } });
    const setup = await req('POST', '/auth/setup', { body: { ...ADMIN } });
    assert.equal(setup.status, 200);
    adminToken = setup.body.token;
    for (const account of [PLAIN, HOMEBODY, LAPSED]) {
      ids[account.username] = (await req('POST', '/users', { token: adminToken, body: { ...account } })).body.user.id;
    }
    await req('PATCH', `/users/${ids.homebody}`, { token: adminToken, body: { remoteAccess: false } });
    db = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    await db.run('PRAGMA busy_timeout = 5000');
    await db.run("UPDATE users SET expires_at = '2001-01-01T00:00:00.000Z' WHERE id = ?", [ids.lapsed]);

    const net = await req('PATCH', '/admin/network', { token: adminToken, body: { remoteAccess: true, require2faOutside: true } });
    assert.equal(net.body.settings.require2faOutside, true);
  });
  after(async () => {
    await db?.close();
    await server.stop();
  });

  test('every refusal away from home gets the same status, code and message', async () => {
    const answers = {
      wrongPassword: await login(PLAIN.username, 'not-the-password', outside()),
      unknownUser: await login('nobody-here', 'whatever-it-is', outside()),
      homeOnly: await login(HOMEBODY.username, HOMEBODY.password, outside()),
      needsTwoFactor: await login(PLAIN.username, PLAIN.password, outside()),
      expired: await login(LAPSED.username, LAPSED.password, outside())
    };
    for (const [why, res] of Object.entries(answers)) {
      assert.equal(res.status, 401, why);
      assert.deepEqual(res.body, { error: AWAY_MESSAGE, code: 'P107', away: true }, why);
    }
    // The same status the apps have always had for a wrong password.
    assert.equal(ERROR_CODES.P107.status, 401);
  });

  test('at home, refusals still say exactly what went wrong', async () => {
    const wrong = await login(PLAIN.username, 'not-the-password', home());
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.body, { error: ERROR_CODES.P107.message, code: 'P107' });
    const unknown = await login('nobody-here', 'whatever-it-is', home());
    assert.deepEqual(unknown.body, { error: ERROR_CODES.P107.message, code: 'P107' });
    const expired = await login(LAPSED.username, LAPSED.password, home());
    assert.equal(expired.status, 403);
    assert.deepEqual(expired.body, { error: ERROR_CODES.P103.message, code: 'P103' });
    // Home-only and no-two-factor accounts are fine at home.
    assert.equal((await login(HOMEBODY.username, HOMEBODY.password, home())).status, 200);
    assert.equal((await login(PLAIN.username, PLAIN.password, home())).status, 200);
  });

  test('the sign-in history keeps the real reason', async () => {
    const rows = await db.all('SELECT username, success, reason, network FROM login_history ORDER BY id');
    const reasons = (username, network) => rows
      .filter((r) => r.username === username && r.network === network && !r.success)
      .map((r) => r.reason);
    assert.deepEqual(reasons(PLAIN.username, 'outside'), ['P107', 'P112']);
    assert.deepEqual(reasons(HOMEBODY.username, 'outside'), ['P110']);
    assert.deepEqual(reasons(LAPSED.username, 'outside'), ['P103']);
    assert.deepEqual(reasons(LAPSED.username, 'home'), ['P103']);
    const unknown = rows.filter((r) => r.username.includes('no such account'));
    assert.deepEqual(unknown.map((r) => r.reason), ['unknown_user', 'unknown_user']);
    // A sign-in that worked has no reason.
    assert.ok(rows.filter((r) => r.success).every((r) => r.reason === null));

    // Admins see it in the activity feed...
    const feed = (await req('GET', `/activity/admin?userId=${ids.plain}`, { token: adminToken })).body.activity;
    assert.deepEqual(feed.filter((e) => e.type === 'login' && !e.success).map((e) => e.reason).sort(), ['P107', 'P107', 'P112']);
    // ...and Admin → Network's recent outside sign-ins.
    const recent = (await req('GET', '/admin/network', { token: adminToken })).body.recentOutsideSignIns;
    assert.ok(recent.some((s) => s.username === HOMEBODY.username && s.reason === 'P110'));

    // The account's owner sees their own reasons.
    const plainToken = (await login(PLAIN.username, PLAIN.password, home())).body.token;
    const own = (await req('GET', '/activity/me', { token: plainToken })).body.activity;
    assert.ok(own.some((e) => e.type === 'login' && e.reason === 'P112'));
  });

  test('Admin → Network and Admin → Users name the accounts refused away from home', async () => {
    const accounts = (await req('GET', '/admin/network', { token: adminToken })).body.accounts;
    // Not the home-only account: it's refused away from home for a reason of its own. Not the
    // expired one either: it can't sign in at home, so "home only" would be wrong for it.
    assert.deepEqual(accounts.refusedAwayWithoutTwoFactor.map((a) => a.username), [ADMIN.username, PLAIN.username]);
    assert.ok(accounts.refusedAwayWithoutTwoFactor.every((a) => a.id && a.role), 'id and role, nothing secret');
    assert.ok(accounts.refusedAwayWithoutTwoFactor.every((a) => Object.keys(a).length === 3));

    const users = (await req('GET', '/users', { token: adminToken })).body.users;
    const flag = (username) => users.find((u) => u.username === username).refused_away_without_two_factor;
    assert.equal(flag(PLAIN.username), true);
    assert.equal(flag(HOMEBODY.username), false);
    assert.equal(flag(LAPSED.username), false);

    // The account itself is told too (onboarding asks it to set two-factor up).
    const plainToken = (await login(PLAIN.username, PLAIN.password, home())).body.token;
    const status = (await req('GET', '/auth/2fa', { token: plainToken })).body;
    assert.equal(status.enabled, false);
    assert.equal(status.neededAway, true);
    const homebodyToken = (await login(HOMEBODY.username, HOMEBODY.password, home())).body.token;
    assert.equal((await req('GET', '/auth/2fa', { token: homebodyToken })).body.neededAway, false);

    // With two-factor no longer required away from home, nobody is refused for it.
    await req('PATCH', '/admin/network', { token: adminToken, body: { require2faOutside: false } });
    assert.deepEqual((await req('GET', '/admin/network', { token: adminToken })).body.accounts.refusedAwayWithoutTwoFactor, []);
    const after = (await req('GET', '/users', { token: adminToken })).body.users;
    assert.ok(after.every((u) => u.refused_away_without_two_factor === false));
    assert.equal((await req('GET', '/auth/2fa', { token: plainToken })).body.neededAway, false);
    assert.equal((await login(PLAIN.username, PLAIN.password, outside())).status, 200);
  });
});
