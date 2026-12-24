import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';
import AdmZip from 'adm-zip';
import { fileURLToPath } from 'url';

// Scans, artwork backfill and auto-match leave alone what a person set: locked fields, and art
// they uploaded. Run in-process, since the scanner writes straight to the database.
const testDir = path.dirname(fileURLToPath(import.meta.url));
const TINY_MP4 = path.join(testDir, 'fixtures/tiny.mp4');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-locks-'));
process.env.DATA_DIR = dataDir;
process.env.JWT_SECRET = 'test-secret';
delete process.env.TMDB_API_KEY;

const { getDb } = await import('../src/config/database.js');
const { config } = await import('../src/config/env.js');
const { scanLibrary } = await import('../src/services/scanner.js');
const { writeCoverFile } = await import('../src/services/artwork.js');
const { matchItemMetadata } = await import('../src/services/metadataMatch.js');
const { extractMangaMetadata } = await import('../src/services/metadata.js');
const { extractVideoFrameCover } = await import('../src/services/videoFrame.js');

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const jpeg = (r, g, b) => sharp({ create: { width: 40, height: 60, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();

let mediaRoot;

async function addLibrary(id, type, dir) {
  const db = await getDb();
  await db.run('INSERT OR REPLACE INTO libraries (id, name, path, type) VALUES (?, ?, ?, ?)', [id, id, dir, type]);
}

function place(relPath, bytes) {
  const full = path.join(mediaRoot, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, bytes);
  return full;
}

async function comic(pages) {
  const zip = new AdmZip();
  for (let i = 0; i < pages; i++) zip.addFile(`${String(i).padStart(3, '0')}.jpg`, await jpeg(10 * i, 200, 10));
  zip.addFile('ComicInfo.xml', Buffer.from('<ComicInfo>\n<Title>File Title</Title>\n<Series>File Series</Series>\n<Number>1</Number>\n</ComicInfo>\n'));
  return zip.toBuffer();
}

// What POST /metadata/cover and /apply leave behind: the uploaded file, marked and locked.
async function editByHand(itemId, fields) {
  const db = await getDb();
  // Through the app's own writer: a background thumbnail render may still hold the old cover
  // open, and Windows won't let a plain write replace it.
  writeCoverFile(itemId, await jpeg(10, 10, 220));
  const cover = path.join(config.coversDir, `${itemId}.jpg`);
  const sets = Object.keys(fields).map((f) => `${f} = ?`);
  await db.run(
    `UPDATE items SET ${[...sets, "cover_path = ?", "cover_source = 'upload'", 'locked_fields = ?'].join(', ')} WHERE id = ?`,
    [...Object.values(fields), `${itemId}.jpg`, JSON.stringify([...Object.keys(fields), 'cover']), itemId]
  );
  return sha(cover);
}

describe('automatic updates keep what a person set', () => {
  before(() => {
    mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-locks-media-'));
  });

  after(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(mediaRoot, { recursive: true, force: true });
  });

  test('a changed or moved file keeps locked fields and the uploaded cover', async () => {
    const file = place('Manga/File Series/File Series v01.cbz', await comic(2));
    await addLibrary('lib-manga', 'manga', path.join(mediaRoot, 'Manga'));
    await scanLibrary('lib-manga');
    const db = await getDb();
    const { id } = await db.get("SELECT id FROM items WHERE library_id = 'lib-manga'");
    const uploaded = await editByHand(id, { title: 'Hand Title', series: 'Hand Series' });

    // Retagged in place: a new size, so the file is read again.
    fs.writeFileSync(file, await comic(3));
    let result = await scanLibrary('lib-manga');
    assert.equal(result.updated, 1);
    let item = await db.get('SELECT * FROM items WHERE id = ?', [id]);
    assert.deepEqual([item.title, item.series, item.total_pages], ['Hand Title', 'Hand Series', 3]);
    assert.equal(item.cover_path, `${id}.jpg`);
    assert.equal(item.cover_source, 'upload');
    assert.equal(sha(path.join(config.coversDir, item.cover_path)), uploaded);

    // Moved to another folder: same name and size, so it's the same title.
    const moved = path.join(mediaRoot, 'Manga/Elsewhere/File Series v01.cbz');
    fs.mkdirSync(path.dirname(moved), { recursive: true });
    fs.renameSync(file, moved);
    result = await scanLibrary('lib-manga');
    assert.equal(result.renamed, 1);
    item = await db.get('SELECT * FROM items WHERE id = ?', [id]);
    assert.equal(item.path, moved);
    assert.deepEqual([item.title, item.series, item.cover_path], ['Hand Title', 'Hand Series', `${id}.jpg`]);
    assert.equal(sha(path.join(config.coversDir, item.cover_path)), uploaded);
  });

  test('art uploaded while a file is being read is not written over', async () => {
    const file = place('Manga/Slow/Slow v01.cbz', await comic(2));
    const coverFile = (itemId) => path.join(config.coversDir, `${itemId}.jpg`);
    const uploads = {};
    // `keep` is asked right before the art is stored; an upload lands just then.
    const uploadMeanwhile = (itemId) => async () => {
      fs.writeFileSync(coverFile(itemId), await jpeg(10, 10, 220));
      uploads[itemId] = sha(coverFile(itemId));
      return true;
    };

    const meta = await extractMangaMetadata(file, 'slow-manga', { keep: uploadMeanwhile('slow-manga') });
    assert.equal(meta.coverPath, null);
    assert.equal(meta.totalPages, 2);
    assert.equal(sha(coverFile('slow-manga')), uploads['slow-manga']);

    assert.equal(await extractVideoFrameCover(TINY_MP4, 'slow-frame', 1, { keep: uploadMeanwhile('slow-frame') }), null);
    assert.equal(sha(coverFile('slow-frame')), uploads['slow-frame']);
    assert.ok(!fs.readdirSync(config.coversDir).some((name) => name.endsWith('.tmp')), 'no temp files are left');
  });

  test('a changed file with no art of its own keeps the cover it had', async () => {
    const file = place('Manga/Plain/Plain v01.cbz', await comic(1));
    await scanLibrary('lib-manga');
    const db = await getDb();
    const { id, cover_path: coverPath } = await db.get('SELECT id, cover_path FROM items WHERE path = ?', [file]);
    assert.ok(coverPath);

    const zip = new AdmZip();
    zip.addFile('notes.txt', Buffer.from('no pictures here'));
    fs.writeFileSync(file, zip.toBuffer());
    await scanLibrary('lib-manga');
    assert.equal((await db.get('SELECT cover_path FROM items WHERE id = ?', [id])).cover_path, coverPath);
  });

  describe('with a TMDB key', () => {
    let realFetch;
    const calls = [];
    before(() => {
      realFetch = globalThis.fetch;
      process.env.TMDB_API_KEY = 'test-key';
      globalThis.fetch = async (url) => {
        const u = String(url);
        calls.push(u);
        if (u.includes('/search/movie')) {
          return new Response(JSON.stringify({ results: [{ id: 5, title: 'Provider Title', release_date: '2020-01-01', poster_path: '/poster.jpg' }] }), { headers: { 'content-type': 'application/json' } });
        }
        if (u.includes('/genre/')) return new Response(JSON.stringify({ genres: [] }), { headers: { 'content-type': 'application/json' } });
        if (u.includes('image.tmdb.org')) return new Response(await jpeg(250, 250, 0), { headers: { 'content-type': 'image/jpeg' } });
        return new Response('{}', { status: 404 });
      };
    });
    after(() => {
      globalThis.fetch = realFetch;
      delete process.env.TMDB_API_KEY;
    });

    test('artwork backfill never swaps out a locked stand-in frame', async () => {
      const file = place('Films/Frame Film (2020)/Frame.Film.2020.mp4', fs.readFileSync(TINY_MP4));
      await addLibrary('lib-films', 'movies', path.join(mediaRoot, 'Films'));
      const db = await getDb();
      // Scanned before the key existed: the row has a frame grab as its cover.
      const id = crypto.createHash('md5').update(file).digest('hex');
      fs.writeFileSync(path.join(config.coversDir, `${id}.jpg`), await jpeg(1, 2, 3));
      await db.run(
        `INSERT INTO items (id, library_id, title, path, cover_path, cover_source, media_type, format, file_size, locked_fields)
         VALUES (?, 'lib-films', 'Frame Film', ?, ?, 'frame', 'movie', 'mp4', ?, '["cover"]')`,
        [id, file, `${id}.jpg`, fs.statSync(file).size]
      );
      const before = sha(path.join(config.coversDir, `${id}.jpg`));
      calls.length = 0;

      await scanLibrary('lib-films');
      const item = await db.get('SELECT cover_path, cover_source FROM items WHERE id = ?', [id]);
      assert.deepEqual(item, { cover_path: `${id}.jpg`, cover_source: 'frame' });
      assert.equal(sha(path.join(config.coversDir, `${id}.jpg`)), before);
      assert.ok(!calls.some((u) => u.includes('image.tmdb.org')), 'no poster was downloaded');
    });

    test('auto-match never replaces an uploaded cover, even when told to overwrite', async () => {
      const db = await getDb();
      const { id } = await db.get("SELECT id FROM items WHERE library_id = 'lib-films'");
      const uploaded = await editByHand(id, { description: 'Mine.' });
      calls.length = 0;

      const result = await matchItemMetadata(db, await db.get('SELECT * FROM items WHERE id = ?', [id]), { overwriteCover: true });
      assert.equal(result.posterUpdated, false);
      assert.equal(result.item.title, 'Provider Title', 'unlocked fields are still matched');
      assert.equal(result.item.description, 'Mine.', 'locked fields are not');
      assert.equal(result.item.cover_source, 'upload');
      assert.equal(sha(path.join(config.coversDir, `${id}.jpg`)), uploaded);
      assert.ok(!calls.some((u) => u.includes('image.tmdb.org')), 'no poster was downloaded');
    });
  });

  test('a series spelling set by hand wins over the folder\'s', async () => {
    place('Shows/Avatar The Last Airbender/Avatar.The.Last.Airbender.S01E01.mp4', fs.readFileSync(TINY_MP4));
    place('Shows/Avatar The Last Airbender/Avatar.The.Last.Airbender.S01E02.mp4', fs.readFileSync(TINY_MP4));
    await addLibrary('lib-shows', 'shows', path.join(mediaRoot, 'Shows'));
    await scanLibrary('lib-shows');
    const db = await getDb();
    await db.run(`UPDATE items SET series = 'Avatar: The Last Airbender', locked_fields = '["series"]' WHERE library_id = 'lib-shows'`);

    place('Shows/Avatar The Last Airbender/Avatar.The.Last.Airbender.S01E03.mp4', fs.readFileSync(TINY_MP4));
    await scanLibrary('lib-shows');
    const series = await db.all("SELECT DISTINCT series FROM items WHERE library_id = 'lib-shows'");
    assert.deepEqual(series.map((r) => r.series), ['Avatar: The Last Airbender']);
  });

  test('an upgraded episode file takes over its row instead of starting a new one', async () => {
    const first = place('Upgrades/Some Show/Some.Show.S01E01.720p.mp4', fs.readFileSync(TINY_MP4));
    await addLibrary('lib-upgrades', 'shows', path.join(mediaRoot, 'Upgrades'));
    await scanLibrary('lib-upgrades');
    const db = await getDb();
    const { id } = await db.get('SELECT id FROM items WHERE path = ?', [first]);
    await db.run(`UPDATE items SET title = 'Edited Pilot', locked_fields = '["title"]' WHERE id = ?`, [id]);

    // A download manager replaces it with a better copy: new name, new size.
    fs.rmSync(first);
    const better = place('Upgrades/Some Show/Some.Show.S01E01.1080p.mp4', Buffer.concat([fs.readFileSync(TINY_MP4), Buffer.alloc(512)]));
    const result = await scanLibrary('lib-upgrades');
    assert.equal(result.added, 0);
    const rows = await db.all("SELECT id, path, title, missing_since FROM items WHERE library_id = 'lib-upgrades'");
    assert.deepEqual(rows, [{ id, path: better, title: 'Edited Pilot', missing_since: null }]);
  });

  test('an upgraded episode of a show renamed by hand takes over its row too', async () => {
    const first = place('Renamed/Shogun/Shogun.S01E01.720p.mp4', fs.readFileSync(TINY_MP4));
    await addLibrary('lib-renamed', 'shows', path.join(mediaRoot, 'Renamed'));
    await scanLibrary('lib-renamed');
    const db = await getDb();
    const { id } = await db.get('SELECT id FROM items WHERE path = ?', [first]);
    await db.run(`UPDATE items SET series = 'Shōgun (2024)', locked_fields = '["series"]' WHERE id = ?`, [id]);
    await db.run("INSERT INTO users (id, username, password_hash, role) VALUES ('u-renamed', 'renamed-viewer', 'x', 'viewer')");
    await db.run("INSERT INTO user_progress (user_id, item_id, current_time, is_finished) VALUES ('u-renamed', ?, 300, 1)", [id]);

    fs.rmSync(first);
    const better = place('Renamed/Shogun/Shogun.S01E01.1080p.mp4', Buffer.concat([fs.readFileSync(TINY_MP4), Buffer.alloc(256)]));
    const result = await scanLibrary('lib-renamed');
    assert.equal(result.added, 0);
    const rows = await db.all("SELECT id, path, series, missing_since FROM items WHERE library_id = 'lib-renamed'");
    assert.deepEqual(rows, [{ id, path: better, series: 'Shōgun (2024)', missing_since: null }]);
    assert.equal((await db.get('SELECT is_finished FROM user_progress WHERE item_id = ?', [id])).is_finished, 1);
  });

  test('an upgraded film is matched to its row by the id its folder carries', async () => {
    const first = place('Films2/Heat (1995) {tmdb-949}/Heat.1995.720p.mp4', fs.readFileSync(TINY_MP4));
    await addLibrary('lib-films2', 'movies', path.join(mediaRoot, 'Films2'));
    await scanLibrary('lib-films2');
    const db = await getDb();
    const { id, tmdb_id: tmdbId } = await db.get('SELECT id, tmdb_id FROM items WHERE path = ?', [first]);
    assert.equal(tmdbId, '949');

    fs.rmSync(first);
    const better = place('Films2/Heat (1995) {tmdb-949}/Heat.1995.2160p.mp4', Buffer.concat([fs.readFileSync(TINY_MP4), Buffer.alloc(1024)]));
    await scanLibrary('lib-films2');
    const rows = await db.all("SELECT id, path FROM items WHERE library_id = 'lib-films2'");
    assert.deepEqual(rows, [{ id, path: better }]);
  });

  test('two gone episodes that could match leave the new file as a new row', async () => {
    const a = place('Ambiguous/Twin/Twin.S01E01.mp4', fs.readFileSync(TINY_MP4));
    const b = place('Ambiguous/Twin Copy/Twin.S01E01.mp4', Buffer.concat([fs.readFileSync(TINY_MP4), Buffer.alloc(7)]));
    await addLibrary('lib-ambiguous', 'shows', path.join(mediaRoot, 'Ambiguous'));
    await scanLibrary('lib-ambiguous');
    const db = await getDb();
    await db.run(`UPDATE items SET series = 'Twin' WHERE library_id = 'lib-ambiguous'`);
    fs.rmSync(a);
    fs.rmSync(b);
    place('Ambiguous/Twin/Twin.S01E01.1080p.mp4', Buffer.concat([fs.readFileSync(TINY_MP4), Buffer.alloc(99)]));
    const result = await scanLibrary('lib-ambiguous');
    assert.equal(result.added, 1);
  });
});
