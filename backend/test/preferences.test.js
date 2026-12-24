import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin, authed } from './helpers/server.js';

// Saving Settings must keep preference keys the Settings screen doesn't own (e.g.
// `onboardingComplete`, or onboarding replays).
describe('PATCH /api/users/preferences', () => {
  let server;
  let token;

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
  });

  after(async () => { await server.stop(); });

  const patch = async (body) => {
    const res = await fetch(`${server.baseUrl}/api/users/preferences`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', ...authed(token) },
      body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  };

  test('merges into stored preferences instead of replacing them', async () => {
    const seeded = await patch({ onboardingComplete: true, theme: 'dark' });
    assert.equal(seeded.status, 200);

    // Exactly what the Settings screen sends: the three keys it owns, nothing else.
    const saved = await patch({
      enabledMediaTypes: ['movie', 'show'],
      enabledGroupingModes: ['grid'],
      defaultView: 'all'
    });

    assert.equal(saved.status, 200);
    assert.equal(saved.body.preferences.onboardingComplete, true, 'onboardingComplete must survive a partial save');
    assert.equal(saved.body.preferences.theme, 'dark', 'unrelated keys must survive a partial save');
    assert.deepEqual(saved.body.preferences.enabledMediaTypes, ['movie', 'show']);
  });

  test('the merged result is what actually persists', async () => {
    await patch({ onboardingComplete: true });
    await patch({ defaultView: 'manga' });

    const res = await fetch(`${server.baseUrl}/api/auth/me`, { headers: authed(token) });
    const me = await res.json();
    assert.equal(me.user.preferences.onboardingComplete, true);
    assert.equal(me.user.preferences.defaultView, 'manga');
  });

  test('rejects a non-object body rather than storing garbage', async () => {
    const arrayBody = await patch(['not', 'an', 'object']);
    assert.equal(arrayBody.status, 400);
  });

  test('look settings: web-only ones must be known, shared ones any theme id, null clears', async () => {
    for (const body of [
      { layoutMode: 'floating' }, { pageWidth: 'huge' }, { shelfCardStyle: 'mosaic' },
      { layoutMode: 1 }, { accentTheme: 42 }, { pauseScreen: ['details'] }, { accentTheme: '<b>red</b>' }, { accentTheme: '' }
    ]) {
      const res = await patch(body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }

    const saved = await patch({ layoutMode: 'sidebar', pageWidth: 'contained', shelfCardStyle: 'list', accentTheme: 'teal', pauseScreen: 'bedtime' });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.preferences.shelfCardStyle, 'list');

    // An id another app knows and this server doesn't yet is kept; the web falls back.
    const newer = await patch({ accentTheme: 'aurora', pauseScreen: 'ambient' });
    assert.equal(newer.status, 200);
    assert.equal(newer.body.preferences.accentTheme, 'aurora');

    const cleared = await patch({ layoutMode: null, shelfCardStyle: null, accentTheme: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.preferences.layoutMode, null);
    assert.equal(cleared.body.preferences.shelfCardStyle, null);
    assert.equal(cleared.body.preferences.pageWidth, 'contained', 'keys not named are kept');
  });

  test('a refused look setting saves nothing else from the same request', async () => {
    await patch({ defaultView: 'all' });
    const refused = await patch({ defaultView: 'movie', shelfCardStyle: 'mosaic' });
    assert.equal(refused.status, 400);
    const me = await (await fetch(`${server.baseUrl}/api/auth/me`, { headers: authed(token) })).json();
    assert.equal(me.user.preferences.defaultView, 'all');
  });
});
