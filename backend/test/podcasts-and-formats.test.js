import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { execFileSync } from 'child_process';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { call, openDb } from './helpers/rows.js';
import { parseFeed, parseDuration, safeName } from '../src/services/podcasts.js';
import { readFb2Meta, readMobiMeta } from '../src/services/ebookFormats.js';
import { calibreCustomFields } from '../src/services/bookMetadata.js';

let hasFfmpeg = false;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  hasFfmpeg = true;
} catch (e) { /* skipped below */ }

const FEED = (base) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
<channel>
  <title>Test &amp; Talk</title>
  <itunes:author>The Hosts</itunes:author>
  <description><![CDATA[<p>A show about <b>tests</b>.</p>]]></description>
  <itunes:image href="${base}/art.png"/>
  <item>
    <title>Episode 3: Newest</title>
    <guid>ep-3</guid>
    <pubDate>Wed, 03 Jan 2024 10:00:00 GMT</pubDate>
    <itunes:duration>1:00</itunes:duration>
    <enclosure url="${base}/ep3.mp3" type="audio/mpeg" length="1000"/>
  </item>
  <item>
    <title>Episode 2</title>
    <guid>ep-2</guid>
    <pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate>
    <enclosure url="${base}/ep2.mp3" type="audio/mpeg" length="1000"/>
  </item>
  <item>
    <title>Episode 1</title>
    <guid>ep-1</guid>
    <pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate>
    <enclosure url="${base}/ep1.mp3" type="audio/mpeg" length="1000"/>
  </item>
  <item><title>Video only</title><guid>v</guid><enclosure url="${base}/v.mp4" type="video/mp4"/></item>
</channel>
</rss>`;

describe('podcast feed parsing', () => {
  test('reads the show and its audio episodes', () => {
    const feed = parseFeed(FEED('https://example.com'));
    assert.equal(feed.title, 'Test & Talk');
    assert.equal(feed.author, 'The Hosts');
    assert.equal(feed.description, 'A show about tests .');
    assert.equal(feed.imageUrl, 'https://example.com/art.png');
    assert.deepEqual(feed.episodes.map((e) => [e.guid, e.title, e.published]), [
      ['ep-3', 'Episode 3: Newest', '2024-01-03'],
      ['ep-2', 'Episode 2', '2024-01-02'],
      ['ep-1', 'Episode 1', '2024-01-01']
    ]);
    assert.equal(feed.episodes[0].duration, 60);
  });

  test('a web page or an empty feed is refused as P204', () => {
    assert.throws(() => parseFeed('<html><body>Hello</body></html>'), (e) => e.plinthioCode === 'P204');
    assert.throws(() => parseFeed('<rss><channel><title>x</title></channel></rss>'), (e) => e.plinthioCode === 'P204');
  });

  test('durations and file names', () => {
    assert.equal(parseDuration('1:02:03'), 3723);
    assert.equal(parseDuration('62:03'), 3723);
    assert.equal(parseDuration('90'), 90);
    assert.equal(parseDuration('abc'), null);
    assert.equal(safeName('A/B: "C"?.'), 'A B C');
    assert.equal(safeName('..'), 'Untitled');
    assert.equal(safeName('@Home with Friends'), 'Home with Friends', 'the scanner skips names starting with @');
    assert.equal(safeName('../../etc/passwd'), 'etc passwd');
  });
});

describe('other ebook formats and Calibre columns', () => {
  let dir;
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-formats-')); });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('FB2 title-info', () => {
    const file = path.join(dir, 'b.fb2');
    fs.writeFileSync(file, `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info>
<genre>sf_fantasy</genre><author><first-name>Ursula</first-name><middle-name>K.</middle-name><last-name>Le Guin</last-name></author>
<book-title>A Wizard of Earthsea</book-title><annotation><p>A boy and his shadow.</p></annotation>
<date>1968</date><lang>en</lang><sequence name="Earthsea" number="1"/>
</title-info></description><body><section><p>Text</p></section></body></FictionBook>`);
    const meta = readFb2Meta(file);
    assert.equal(meta.title, 'A Wizard of Earthsea');
    assert.equal(meta.author, 'Ursula K. Le Guin');
    assert.equal(meta.series, 'Earthsea');
    assert.equal(meta.volume, 1);
    assert.deepEqual(meta.genres, ['sf fantasy']);
    assert.equal(meta.description, 'A boy and his shadow.');
  });

  test('MOBI EXTH title and author', () => {
    // PalmDB header (78 bytes) + one record entry, then record 0: PalmDOC (16) + MOBI + EXTH.
    const exthRecords = [[100, 'Mary Shelley'], [503, 'Frankenstein'], [524, 'en']];
    const exthBody = Buffer.concat(exthRecords.map(([type, value]) => {
      const v = Buffer.from(value, 'utf8');
      const r = Buffer.alloc(8 + v.length);
      r.writeUInt32BE(type, 0);
      r.writeUInt32BE(8 + v.length, 4);
      v.copy(r, 8);
      return r;
    }));
    const exth = Buffer.alloc(12);
    exth.write('EXTH', 0, 'latin1');
    exth.writeUInt32BE(12 + exthBody.length, 4);
    exth.writeUInt32BE(exthRecords.length, 8);
    const mobiHeaderLength = 232;
    const mobi = Buffer.alloc(mobiHeaderLength);
    mobi.write('MOBI', 0, 'latin1');
    mobi.writeUInt32BE(mobiHeaderLength, 4);
    mobi.writeUInt32BE(65001, 12); // UTF-8
    mobi.writeUInt32BE(0x40, 112); // has EXTH
    const record0 = Buffer.concat([Buffer.alloc(16), mobi, exth, exthBody]);
    const palm = Buffer.alloc(78 + 8 + 2);
    palm.write('frankenstein', 0, 'latin1');
    palm.write('BOOKMOBI', 60, 'latin1');
    palm.writeUInt16BE(1, 76);
    palm.writeUInt32BE(palm.length, 78);
    const file = path.join(dir, 'f.mobi');
    fs.writeFileSync(file, Buffer.concat([palm, record0]));
    const meta = readMobiMeta(file);
    assert.equal(meta.title, 'Frankenstein');
    assert.equal(meta.author, 'Mary Shelley');
    assert.equal(meta.language, 'en');
    fs.writeFileSync(path.join(dir, 'junk.mobi'), Buffer.from('not a mobi at all'));
    assert.equal(readMobiMeta(path.join(dir, 'junk.mobi')), null);
  });

  test('Calibre custom columns become labelled fields', () => {
    const named = {
      'calibre:user_metadata:#mood': JSON.stringify({ name: 'Mood', datatype: 'text', '#value#': 'Cosy' }),
      'calibre:user_metadata:#tags2': JSON.stringify({ name: 'Moods', datatype: 'text', is_multiple: {}, '#value#': ['Dark', 'Funny'] }),
      'calibre:user_metadata:#owned': JSON.stringify({ name: 'Owned', datatype: 'bool', '#value#': true }),
      'calibre:user_metadata:#stars': JSON.stringify({ name: 'Stars', datatype: 'rating', '#value#': 8 }),
      'calibre:user_metadata:#bought': JSON.stringify({ name: 'Bought', datatype: 'datetime', '#value#': '2021-05-04T00:00:00+00:00' }),
      'calibre:user_metadata:#empty': JSON.stringify({ name: 'Empty', datatype: 'text', '#value#': null }),
      'calibre:user_metadata:#notes': JSON.stringify({ name: 'Notes', datatype: 'comments', '#value#': '<p>long</p>' }),
      'calibre:user_metadata:#broken': '{nope',
      'calibre:series': 'Not a column'
    };
    assert.deepEqual(calibreCustomFields(named), [
      { label: 'bought', name: 'Bought', value: '2021-05-04' },
      { label: 'mood', name: 'Mood', value: 'Cosy' },
      { label: 'tags2', name: 'Moods', value: 'Dark, Funny' },
      { label: 'owned', name: 'Owned', value: 'Yes' },
      { label: 'stars', name: 'Stars', value: '4 / 5' }
    ]);
  });
});

describe('following a podcast', { skip: hasFfmpeg ? false : 'ffmpeg not installed' }, () => {
  let server;
  let token;
  let feedServer;
  let base;
  let libDir;
  let libraryId;
  const hits = [];

  before(async () => {
    const assets = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-pod-assets-'));
    const mp3 = path.join(assets, 'tone.mp3');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-q:a', '9', mp3]);
    const audio = fs.readFileSync(mp3);
    const png = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=32x32', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-']);
    feedServer = http.createServer((req, res) => {
      hits.push(req.url);
      if (req.url === '/feed.xml') { res.writeHead(200, { 'content-type': 'application/rss+xml' }); return res.end(FEED(base)); }
      if (req.url === '/page') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html>nope</html>'); }
      if (req.url === '/art.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(png); }
      if (/^\/ep\d\.mp3$/.test(req.url)) { res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': audio.length }); return res.end(audio); }
      res.writeHead(404); res.end();
    });
    await new Promise((r) => feedServer.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${feedServer.address().port}`;
    fs.rmSync(assets, { recursive: true, force: true });

    libDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-podlib-'));
    server = await startTestServer({ env: { PODCAST_ALLOW_PRIVATE_HOSTS: '127.0.0.1' } });
    ({ token } = await setupAdmin(server.baseUrl));
    const lib = await call(server.baseUrl, token, 'POST', '/libraries', { name: 'Podcasts', path: libDir, type: 'podcasts' });
    assert.ok(lib.status === 201 || lib.status === 200, JSON.stringify(lib.body));
    libraryId = lib.body.library?.id || lib.body.id;
    assert.ok(libraryId, JSON.stringify(lib.body));
  });

  after(async () => {
    await server?.stop();
    feedServer?.close();
    if (libDir) fs.rmSync(libDir, { recursive: true, force: true });
  });

  test('a page that is not a feed is refused', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/podcasts', { libraryId, url: `${base}/page` });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'P204');
  });

  test('following downloads the newest episodes into a folder for the show, and they become podcast titles', async () => {
    const res = await call(server.baseUrl, token, 'POST', '/podcasts', { libraryId, url: `${base}/feed.xml`, initialEpisodes: 2 });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const feedId = res.body.feed.id;
    assert.equal(res.body.feed.title, 'Test & Talk');
    const again = await call(server.baseUrl, token, 'POST', '/podcasts', { libraryId, url: `${base}/feed.xml` });
    assert.equal(again.body.code, 'P206');

    // Downloads run in the background.
    let detail;
    for (let i = 0; i < 100; i++) {
      detail = await call(server.baseUrl, token, 'GET', `/podcasts/${feedId}`);
      if (detail.body.episodes.filter((e) => e.itemId).length === 2) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const states = Object.fromEntries(detail.body.episodes.map((e) => [e.title, e.status]));
    assert.deepEqual(states, { 'Episode 3: Newest': 'downloaded', 'Episode 2': 'downloaded', 'Episode 1': 'skipped' });
    assert.ok(fs.existsSync(path.join(libDir, 'Test & Talk', 'cover.jpg')), 'the show art is saved as the folder cover');
    assert.ok(fs.existsSync(path.join(libDir, 'Test & Talk', '2024-01-03 Episode 3 Newest.mp3')));

    const items = await call(server.baseUrl, token, 'GET', '/items?mediaType=podcast');
    const newest = items.body.items.find((i) => i.title === 'Episode 3: Newest');
    assert.ok(newest, JSON.stringify(items.body.items.map((i) => i.title)));
    assert.equal(newest.series, 'Test & Talk');
    assert.equal(newest.author, 'The Hosts');
    const full = await call(server.baseUrl, token, 'GET', `/items/${newest.id}`);
    assert.equal(full.body.item.release_date, '2024-01-03');

    // A skipped episode can be fetched by hand; podcast episodes queue like audiobooks.
    const ep1 = detail.body.episodes.find((e) => e.title === 'Episode 1');
    const dl = await call(server.baseUrl, token, 'POST', `/podcasts/${feedId}/episodes/${ep1.id}/download`);
    assert.equal(dl.status, 200);
    assert.ok(dl.body.itemId);
    const queued = await call(server.baseUrl, token, 'POST', '/queue', { itemId: dl.body.itemId });
    assert.equal(queued.status, 201);

    // A refresh with nothing new fetches nothing more.
    const before = hits.filter((h) => h.endsWith('.mp3')).length;
    const refresh = await call(server.baseUrl, token, 'POST', `/podcasts/${feedId}/refresh`);
    assert.equal(refresh.body.added, 0);
    assert.equal(hits.filter((h) => h.endsWith('.mp3')).length, before);

    // Unfollowing keeps the files.
    const del = await call(server.baseUrl, token, 'DELETE', `/podcasts/${feedId}`);
    assert.equal(del.status, 200);
    assert.ok(fs.existsSync(path.join(libDir, 'Test & Talk', '2024-01-03 Episode 3 Newest.mp3')));
  });

  test('private addresses are refused unless allowed', async () => {
    const db = await openDb(server.dataDir);
    await db.close();
    const other = await startTestServer();
    try {
      const { token: t } = await setupAdmin(other.baseUrl);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-podlib2-'));
      const lib = await call(other.baseUrl, t, 'POST', '/libraries', { name: 'P', path: dir, type: 'podcasts' });
      const id = lib.body.library?.id || lib.body.id;
      const res = await call(other.baseUrl, t, 'POST', '/podcasts', { libraryId: id, url: `${base}/feed.xml` });
      assert.equal(res.body.code, 'P205');
      fs.rmSync(dir, { recursive: true, force: true });
    } finally {
      await other.stop();
    }
  });
});

describe('Calibre libraries stay in step', () => {
  let server;
  let token;
  let dir;
  let libraryId;
  const opf = (title, mood) => `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
<dc:title>${title}</dc:title><dc:creator opf:role="aut">Ursula K. Le Guin</dc:creator>
<meta name="calibre:series" content="Earthsea"/><meta name="calibre:series_index" content="1"/>
<meta name="calibre:user_metadata:#mood" content="{&quot;name&quot;: &quot;Mood&quot;, &quot;datatype&quot;: &quot;text&quot;, &quot;#value#&quot;: &quot;${mood}&quot;}"/>
</metadata></package>`;

  const scan = async () => {
    for (let i = 0; i < 50; i++) {
      const res = await call(server.baseUrl, token, 'POST', `/libraries/${libraryId}/scan`);
      if (res.body?.status !== 'busy' && res.status < 400) return res;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('scan never ran');
  };

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-calibre-'));
    const bookDir = path.join(dir, 'Ursula K. Le Guin', 'A Wizard of Earthsea (12)');
    fs.mkdirSync(bookDir, { recursive: true });
    fs.writeFileSync(path.join(bookDir, 'A Wizard of Earthsea - Ursula K. Le Guin.fb2'), '<FictionBook><description><title-info><book-title>Embedded title</book-title></title-info></description></FictionBook>');
    fs.writeFileSync(path.join(bookDir, 'metadata.opf'), opf('A Wizard of Earthsea', 'Calm'));
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    const lib = await call(server.baseUrl, token, 'POST', '/libraries', { name: 'Calibre', path: dir, type: 'books' });
    libraryId = lib.body.library.id;
  });

  after(async () => {
    await server?.stop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  test('FB2 books are listed with Calibre fields, and edits in Calibre come through on the next scan', async () => {
    await scan();
    let items = (await call(server.baseUrl, token, 'GET', `/items?libraryId=${libraryId}`)).body.items;
    assert.equal(items.length, 1);
    assert.equal(items[0].title, 'A Wizard of Earthsea');
    assert.equal(items[0].format, 'fb2');
    let full = (await call(server.baseUrl, token, 'GET', `/items/${items[0].id}`)).body.item;
    assert.deepEqual(full.custom_fields, [{ label: 'mood', name: 'Mood', value: 'Calm' }]);

    // Calibre rewrites metadata.opf (a later mtime).
    const opfPath = path.join(dir, 'Ursula K. Le Guin', 'A Wizard of Earthsea (12)', 'metadata.opf');
    fs.writeFileSync(opfPath, opf('A Wizard of Earthsea: 50th Anniversary', 'Stormy'));
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(opfPath, later, later);
    await scan();
    items = (await call(server.baseUrl, token, 'GET', `/items?libraryId=${libraryId}`)).body.items;
    assert.equal(items[0].title, 'A Wizard of Earthsea: 50th Anniversary');
    full = (await call(server.baseUrl, token, 'GET', `/items/${items[0].id}`)).body.item;
    assert.deepEqual(full.custom_fields, [{ label: 'mood', name: 'Mood', value: 'Stormy' }]);

    // No converter on this machine: the reader's EPUB copy answers P313.
    const epub = await call(server.baseUrl, token, 'GET', `/media/book/${items[0].id}/epub`);
    assert.equal(epub.status, 503);
    assert.equal(epub.body.code, 'P313');
  });
});
