import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';
import { toKoboId, fromKoboId, KOBO_PAGE } from '../src/routes/kobo.js';

describe('Kobo ids', () => {
  test('Plinthio ids and Kobo UUIDs convert both ways', () => {
    const id = '0123456789abcdef0123456789abcdef';
    assert.equal(toKoboId(id), '01234567-89ab-cdef-0123-456789abcdef');
    assert.equal(fromKoboId(toKoboId(id)), id);
    assert.equal(fromKoboId('../../etc'), null);
  });
});

describe('Kobo sync', () => {
  let server;
  let token;
  let ids;
  let endpoint;
  let deviceId;

  const kobo = async (method, path, body) => {
    const res = await fetch(`${endpoint}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: res.status, body: parsed, headers: res.headers };
  };

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        { key: 'a', title: 'Alpha', author: 'Ann, Bea', format: 'epub', file_size: 1234, series: 'Greek', volume: 1, total_pages: 200 },
        { key: 'b', title: 'Beta', author: 'Cy', format: 'epub', file_size: 99 },
        { key: 'pdf', title: 'A PDF', author: 'D', format: 'pdf' },
        { key: 'mobi', title: 'A MOBI', author: 'E', format: 'mobi' }
      ]
    }));
    const created = await call(server.baseUrl, token, 'POST', '/kobo/devices', { name: 'Libra' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.match(created.body.apiEndpoint, /\/kobo\/[a-f0-9]{48}$/);
    endpoint = created.body.apiEndpoint;
    deviceId = created.body.device.id;
  });

  after(async () => { await server.stop(); });

  test('the device token is not stored, and a wrong token is refused', async () => {
    const db = await openDb(server.dataDir);
    const row = await db.get('SELECT token FROM kobo_devices');
    await db.close();
    assert.ok(!endpoint.endsWith(row.token), 'only the hash is kept');
    const res = await fetch(`${server.baseUrl}/kobo/${'0'.repeat(48)}/v1/initialization`);
    assert.equal(res.status, 401);
    const secret = endpoint.split('/kobo/')[1];
    await fetch(`${endpoint}/v1/initialization`);
    assert.ok(!server.output().includes(secret), 'the device token never reaches the access log');
    assert.ok(server.output().includes('/kobo/[REDACTED]/v1/initialization'));
    const listed = await call(server.baseUrl, token, 'GET', '/kobo/devices');
    assert.equal(listed.body.devices.length, 1);
    assert.equal(listed.body.devices[0].name, 'Libra');
    assert.equal(listed.body.converter, false);
  });

  test('initialization points the library at this server', async () => {
    const res = await kobo('GET', '/v1/initialization');
    assert.equal(res.status, 200);
    assert.equal(res.body.Resources.library_sync, `${endpoint}/v1/library/sync`);
    assert.match(res.body.Resources.image_url_template, /\{ImageId\}\/\{Width\}\/\{Height\}\/false\/image\.jpg$/);
  });

  test('sync sends EPUBs once, then only changes', async () => {
    const first = await kobo('GET', '/v1/library/sync');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-kobo-sync'), null);
    const titles = first.body.map((e) => e.NewEntitlement.BookMetadata.Title).sort();
    assert.deepEqual(titles, ['Alpha', 'Beta'], 'no PDF, and no MOBI without a converter');
    const alpha = first.body.find((e) => e.NewEntitlement.BookMetadata.Title === 'Alpha').NewEntitlement;
    assert.equal(alpha.BookEntitlement.Id, toKoboId(ids.a));
    assert.deepEqual(alpha.BookMetadata.Contributors, ['Ann', 'Bea']);
    assert.equal(alpha.BookMetadata.Series.Name, 'Greek');
    assert.equal(alpha.BookMetadata.DownloadUrls[0].Url, `${endpoint}/v1/books/${toKoboId(ids.a)}/file/epub`);
    assert.equal(alpha.ReadingState.StatusInfo.Status, 'ReadyToRead');

    const second = await kobo('GET', '/v1/library/sync');
    assert.deepEqual(second.body, [], 'nothing changed');

    // Reading on the web shows up as a change.
    await call(server.baseUrl, token, 'POST', `/progress/${ids.b}`, { currentPage: 5, totalPages: 10, cfi: 'epubcfi(/6/2)' });
    const third = await kobo('GET', '/v1/library/sync');
    assert.equal(third.body.length, 1);
    assert.equal(third.body[0].ChangedEntitlement.ReadingState.CurrentBookmark.ProgressPercent, 50);
    assert.equal(third.body[0].ChangedEntitlement.ReadingState.StatusInfo.Status, 'Reading');
  });

  test('the Kobo reports progress, which isn\'t echoed back to it', async () => {
    const res = await kobo('PUT', `/v1/library/${toKoboId(ids.a)}/state`, {
      ReadingStates: [{ EntitlementId: toKoboId(ids.a), StatusInfo: { Status: 'Reading' }, CurrentBookmark: { ProgressPercent: 37, Location: { Type: 'KoboSpan', Value: 'kobo.1.1' } } }]
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.RequestResult, 'Success');
    const item = await call(server.baseUrl, token, 'GET', `/items/${ids.a}`);
    assert.equal(item.body.item.progress_percent, 37);
    assert.equal(item.body.item.current_page, 74);
    const sync = await kobo('GET', '/v1/library/sync');
    assert.deepEqual(sync.body, []);

    const finished = await kobo('PUT', `/v1/library/${toKoboId(ids.a)}/state`, { ReadingStates: [{ StatusInfo: { Status: 'Finished' } }] });
    assert.equal(finished.status, 200);
    const done = await call(server.baseUrl, token, 'GET', `/items/${ids.a}`);
    assert.equal(done.body.item.is_finished, 1);

    const state = await kobo('GET', `/v1/library/${toKoboId(ids.a)}/state`);
    assert.equal(state.body[0].StatusInfo.Status, 'Finished');
    const pdf = await kobo('PUT', `/v1/library/${toKoboId(ids.pdf)}/state`, { ReadingStates: [{ StatusInfo: { Status: 'Finished' } }] });
    assert.equal(pdf.status, 404, 'only books on the device');
  });

  test('a device limited to a list syncs that list, and removals reach the device', async () => {
    const list = await call(server.baseUrl, token, 'POST', '/collections', { name: 'On my Kobo', type: 'readlist', category: 'read' });
    await call(server.baseUrl, token, 'POST', `/collections/${list.body.collection.id}/items`, { itemId: ids.b });
    const put = await call(server.baseUrl, token, 'PUT', `/kobo/devices/${deviceId}`, { collectionId: list.body.collection.id });
    assert.equal(put.status, 200);
    const sync = await kobo('GET', '/v1/library/sync');
    const removed = sync.body.filter((e) => e.ChangedEntitlement?.BookEntitlement?.IsRemoved);
    assert.deepEqual(removed.map((e) => e.ChangedEntitlement.BookEntitlement.Id), [toKoboId(ids.a)]);

    // Deleting on the device takes it off the list.
    const del = await kobo('DELETE', `/v1/library/${toKoboId(ids.b)}`);
    assert.equal(del.status, 204);
    const opened = await call(server.baseUrl, token, 'GET', `/collections/${list.body.collection.id}`);
    assert.equal(opened.body.items.length, 0);
  });

  test('store requests get empty answers, and a removed device stops working', async () => {
    const deals = await kobo('GET', '/v1/deals');
    assert.equal(deals.status, 200);
    assert.deepEqual(deals.body, []);
    const analytics = await kobo('POST', '/v1/analytics/event', { Events: [] });
    assert.equal(analytics.status, 200);
    const auth = await kobo('POST', '/v1/auth/device', { UserKey: 'abc' });
    assert.equal(auth.body.UserKey, 'abc');

    const removed = await call(server.baseUrl, token, 'DELETE', `/kobo/devices/${deviceId}`);
    assert.equal(removed.status, 200);
    const after = await kobo('GET', '/v1/initialization');
    assert.equal(after.status, 401);
    assert.equal(KOBO_PAGE, 100);
  });
});
