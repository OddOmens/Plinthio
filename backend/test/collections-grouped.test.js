import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin, authed } from './helpers/server.js';
import { seedItems } from './helpers/seed.js';

// The shelf's "My libraries" view: every title shows once, either under each library that
// holds it or in the catch-all group.
describe('GET /api/collections/all-grouped', () => {
  let server;
  let admin;

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    await seedItems(server.dataDir, 3);
  });

  after(async () => { await server.stop(); });

  async function call(url, init = {}) {
    const res = await fetch(`${server.baseUrl}${url}`, {
      ...init,
      headers: { ...authed(admin.token), 'content-type': 'application/json', ...init.headers }
    });
    return { status: res.status, body: await res.json() };
  }

  async function makeLibrary(body, itemId) {
    const made = await call('/api/collections', { method: 'POST', body: JSON.stringify(body) });
    assert.equal(made.status, 201);
    const { id } = made.body.collection;
    const added = await call(`/api/collections/${id}/items`, { method: 'POST', body: JSON.stringify({ itemId }) });
    assert.equal(added.status, 200);
    return id;
  }

  test('libraries of one kind are grouped too, so their titles never go missing', async () => {
    const readId = await makeLibrary({ name: 'Manga to finish', type: 'readlist', category: 'read' }, 'seed-00000');
    const mixedId = await makeLibrary({ name: 'Date night', type: 'collection' }, 'seed-00001');

    const { status, body } = await call('/api/collections/all-grouped');
    assert.equal(status, 200);
    const groups = new Map(body.collections.map((group) => [group.id, group.items.map((item) => item.id)]));

    assert.deepEqual(groups.get(readId), ['seed-00000']);
    assert.deepEqual(groups.get(mixedId), ['seed-00001']);
    assert.deepEqual(groups.get('unorganized'), ['seed-00002']);
  });

  test('smart libraries show too, without taking their titles out of the catch-all group', async () => {
    const made = await call('/api/collections', {
      method: 'POST',
      body: JSON.stringify({ name: 'All manga', type: 'smart', category: 'all', rules: { conditions: [{ field: 'mediaType', op: 'is', value: 'manga' }] } })
    });
    assert.equal(made.status, 201);
    const smartId = made.body.collection.id;

    const { body } = await call('/api/collections/all-grouped');
    const smart = body.collections.find((group) => group.id === smartId);
    assert.equal(smart.type, 'smart');
    assert.deepEqual(smart.items.map((item) => item.id).sort(), ['seed-00000', 'seed-00001', 'seed-00002']);
    const unorganized = body.collections.find((group) => group.id === 'unorganized');
    assert.deepEqual(unorganized.items.map((item) => item.id), ['seed-00002']);

    const filtered = await call('/api/collections/all-grouped?mediaType=book');
    assert.deepEqual(filtered.body.collections.find((group) => group.id === smartId).items, []);
  });

  test('titles come in the library order', async () => {
    const made = await call('/api/collections', { method: 'POST', body: JSON.stringify({ name: 'Ordered' }) });
    const { id } = made.body.collection;
    for (const itemId of ['seed-00002', 'seed-00000']) {
      await call(`/api/collections/${id}/items`, { method: 'POST', body: JSON.stringify({ itemId }) });
    }
    await call(`/api/collections/${id}/reorder`, { method: 'PUT', body: JSON.stringify({ itemIds: ['seed-00000', 'seed-00002'] }) });
    const { body } = await call('/api/collections/all-grouped');
    assert.deepEqual(body.collections.find((group) => group.id === id).items.map((item) => item.id), ['seed-00000', 'seed-00002']);
  });
});
