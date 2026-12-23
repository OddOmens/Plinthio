import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin, authed } from './helpers/server.js';

async function sendJson(baseUrl, method, path, token, body) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { ...authed(token), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}

async function login(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  return (await res.json()).token;
}

describe('/api/customization user customization rules & server defaults', () => {
  let server;
  let adminToken;
  let viewerToken;

  before(async () => {
    server = await startTestServer();
    ({ token: adminToken } = await setupAdmin(server.baseUrl));
    await sendJson(server.baseUrl, 'POST', '/users', adminToken, { username: 'viewer', password: 'viewer-password-1' });
    viewerToken = await login(server.baseUrl, 'viewer', 'viewer-password-1');
  });

  after(async () => {
    await server.stop();
  });

  test('GET /api/customization returns default pageWidth and userCustomization flags', async () => {
    const res = await fetch(`${server.baseUrl}/api/customization`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.pageWidth, 'full');
    assert.deepEqual(body.userCustomization, {
      enabled: true,
      accentColor: true,
      layoutMode: true,
      pageWidth: true,
      pauseScreen: true,
      cardStyle: true
    });
  });

  test('PATCH /api/customization requires admin role', async () => {
    const res = await sendJson(server.baseUrl, 'PATCH', '/customization', viewerToken, {
      pageWidth: 'contained'
    });
    assert.equal(res.status, 403);
  });

  test('PATCH /api/customization validates pageWidth and userCustomization', async () => {
    const badWidth = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, {
      pageWidth: 'invalid-width'
    });
    assert.equal(badWidth.status, 400);

    const badCustom = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, {
      userCustomization: 'not-an-object'
    });
    assert.equal(badCustom.status, 400);
  });

  test('PATCH /api/customization updates server defaults and user customization rules', async () => {
    const updateRes = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, {
      pageWidth: 'contained',
      userCustomization: {
        enabled: true,
        accentColor: false
      }
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.pageWidth, 'contained');
    assert.deepEqual(updateRes.body.userCustomization, {
      enabled: true,
      accentColor: false,
      layoutMode: true,
      pageWidth: true,
      pauseScreen: true,
      cardStyle: true
    });

    const getRes = await fetch(`${server.baseUrl}/api/customization`);
    const publicBody = await getRes.json();
    assert.equal(publicBody.pageWidth, 'contained');
    assert.equal(publicBody.userCustomization.accentColor, false);
    assert.equal(publicBody.userCustomization.enabled, true);
  });

  test('defaultLanguage: auto by default, admins can set a supported language, others are refused', async () => {
    const before = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    assert.equal(before.defaultLanguage, 'auto');

    const set = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { defaultLanguage: 'es' });
    assert.equal(set.status, 200);
    assert.equal(set.body.defaultLanguage, 'es');
    const after = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    assert.equal(after.defaultLanguage, 'es');

    const bad = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { defaultLanguage: 'xx' });
    assert.equal(bad.status, 400);
    const viewer = await sendJson(server.baseUrl, 'PATCH', '/customization', viewerToken, { defaultLanguage: 'fr' });
    assert.equal(viewer.status, 403);

    await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { defaultLanguage: 'auto' });
  });
  test('subtitles are off by default, an admin can turn them on with a language, and a bad value is refused', async () => {
    const start = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    assert.deepEqual(start.subtitles, { on: false, language: 'auto' });

    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/customization', viewerToken, { subtitles: { on: true } })).status, 403);
    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { subtitles: { language: 'klingon' } })).status, 400);
    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { subtitles: { on: 'yes' } })).status, 400);
    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { subtitles: 'on' })).status, 400);

    const on = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { subtitles: { on: true } });
    assert.deepEqual(on.body.subtitles, { on: true, language: 'auto' });
    // Each part is saved on its own, so the language select doesn't switch them off.
    const spanish = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { subtitles: { language: 'es' } });
    assert.deepEqual(spanish.body.subtitles, { on: true, language: 'es' });
    assert.deepEqual((await (await fetch(`${server.baseUrl}/api/customization`)).json()).subtitles, { on: true, language: 'es' });
  });

  test('a refused PATCH saves none of its fields', async () => {
    const before = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    const cases = [
      { serverName: 'Half saved', accentTheme: 'rose', pageWidth: 'invalid-width' },
      { loginMessage: 'Half saved', layoutMode: 'sidebar', pauseScreen: 'nope' },
      { customCss: 'body { color: red; }', defaultLanguage: 'xx' },
      { serverName: 'Half saved', subtitles: { on: 'yes' } },
      { accentTheme: 'rose', userCustomization: ['not', 'an', 'object'] },
      { pageWidth: 'contained', cardStyle: 'mosaic' }
    ];
    for (const body of cases) {
      const res = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    const after = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    assert.deepEqual(after, before);
  });

  test('an unknown accent or layout falls back to the default instead of failing', async () => {
    const set = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { accentTheme: 'teal', layoutMode: 'sidebar' });
    assert.equal(set.status, 200);
    assert.equal(set.body.accentTheme, 'teal');
    assert.equal(set.body.layoutMode, 'sidebar');

    const unknown = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { accentTheme: 'not-a-colour', layoutMode: 'floating' });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.accentTheme, 'zinc');
    assert.equal(unknown.body.layoutMode, 'topnav');
  });

  test('PATCH answers with the same config GET gives, plus a message', async () => {
    const patched = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { pauseScreen: 'bedtime' });
    assert.equal(patched.status, 200);
    const { message, ...config } = patched.body;
    assert.equal(typeof message, 'string');
    assert.equal(config.pauseScreen, 'bedtime');
    const fetched = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    assert.deepEqual(config, fetched);
    for (const key of ['serverName', 'customCss', 'accentTheme', 'loginMessage', 'layoutMode', 'pauseScreen', 'pageWidth', 'cardStyle',
      'defaultLanguage', 'userCustomization', 'subtitles', 'ratings', 'showMissingFilms', 'partyModeEnabled', 'liveTvEnabled']) {
      assert.ok(key in fetched, `GET /api/customization has ${key}`);
    }
  });

  test('userCustomization changes only the switches it names', async () => {
    await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { userCustomization: { accentColor: true, pauseScreen: false } });
    const res = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { userCustomization: { layoutMode: false } });
    assert.deepEqual(res.body.userCustomization, {
      enabled: true,
      accentColor: true,
      layoutMode: false,
      pageWidth: true,
      pauseScreen: false,
      cardStyle: true
    });
  });

  test('cardStyle: detailed by default, an admin can set another and lock it, an unknown one is refused', async () => {
    const start = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    assert.equal(start.cardStyle, 'detailed');

    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/customization', viewerToken, { cardStyle: 'list' })).status, 403);
    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { cardStyle: 'mosaic' })).status, 400);
    assert.equal((await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { cardStyle: 7 })).status, 400);

    const set = await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, {
      cardStyle: 'poster',
      userCustomization: { cardStyle: false }
    });
    assert.equal(set.status, 200);
    assert.equal(set.body.cardStyle, 'poster');
    assert.equal(set.body.userCustomization.cardStyle, false);
    assert.equal(set.body.userCustomization.pageWidth, true, 'other switches are untouched');

    const after = await (await fetch(`${server.baseUrl}/api/customization`)).json();
    assert.equal(after.cardStyle, 'poster');
    assert.equal(after.userCustomization.cardStyle, false);

    await sendJson(server.baseUrl, 'PATCH', '/customization', adminToken, { cardStyle: 'detailed', userCustomization: { cardStyle: true } });
  });
});
