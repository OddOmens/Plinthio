import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import AdmZip from 'adm-zip';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';

// calibre's metadata.db and Calibre-Web's app.db, built from the SQL in fixtures/import/calibre
// (their documented tables, made-up reading). The modules load after DATA_DIR points at a
// scratch folder, since the SQLite helper copies uploads into the data folder's cache.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-calibre-'));
process.env.DATA_DIR = scratch;
const { default: calibre, readFile, toBundle, MAX_TAG_LIBRARIES } = await import('../src/services/import/sources/calibre.js');
const { readUploads, sourceList } = await import('../src/services/import/index.js');

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import/calibre');
const OPENING = 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.';

let made = 0;
async function database(sqlFile, extra = '') {
  const target = path.join(scratch, `db-${made++}.db`);
  const db = await open({ filename: target, driver: sqlite3.Database });
  await db.exec(fs.readFileSync(path.join(FIXTURES, sqlFile), 'utf8') + extra);
  await db.close();
  return fs.readFileSync(target);
}

function writeEpub(target, chapters) {
  const zip = new AdmZip();
  zip.addFile('mimetype', Buffer.from('application/epub+zip'));
  zip.addFile('META-INF/container.xml', Buffer.from('<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'));
  const items = chapters.map((_, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  const refs = chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('');
  zip.addFile('OEBPS/content.opf', Buffer.from(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata/><manifest>${items}</manifest><spine>${refs}</spine></package>`));
  chapters.forEach((body, i) => zip.addFile(`OEBPS/ch${i + 1}.xhtml`, Buffer.from(`<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter ${i + 1}</title></head><body>${body}</body></html>`)));
  zip.writeZip(target);
}

describe('reading a calibre library', () => {
  let library;
  before(async () => {
    library = await database('metadata.sql');
  });

  test('every book with its ISBN, format, path, rating, tags, read columns and highlights', async () => {
    const { kind, rows, meta } = await readFile('metadata.db', library);
    assert.equal(kind, 'library');
    assert.deepEqual(meta, { readColumn: 1, otherReaders: false });
    assert.equal(rows.length, 7);
    const by = Object.fromEntries(rows.map((r) => [r.title, r]));
    const pride = by['Pride and Prejudice'];
    assert.deepEqual([pride.author, pride.mediaType, pride.path, pride.rating, pride.tags, pride.flags, pride.dateRead],
      ['Jane Austen', 'book', 'Jane Austen/Pride and Prejudice (1)/Pride and Prejudice - Jane Austen.epub', 4, ['Classics', 'Favourites'], [1], '2026-03-01']);
    // The removed highlight and the bookmark stay behind; red is the reader's pink, and an
    // underline style its default yellow.
    assert.deepEqual(pride.highlights.map((h) => [h.text.slice(0, 20), h.note, h.color, h.chapter, h.createdAt]), [
      [OPENING.slice(0, 20), 'The famous opening.', 'yellow', 'Chapter 1', '2026-01-01T10:00:00.000Z'],
      ['Mr. Bennet was among', null, 'pink', 'Chapter 2', '2026-01-02T10:00:00.000Z'],
      ['However little known', null, 'yellow', null, '2026-01-03T10:00:00.000Z']
    ]);
    assert.equal(by['The Left Hand of Darkness'].isbn, '9780441478125');
    // The EPUB is the copy matched, not the PDF; an Amazon id isn't an ISBN.
    assert.deepEqual([by.Piranesi.path.endsWith('.epub'), by.Piranesi.isbn, by.Piranesi.rating, by.Piranesi.flags], [true, null, 5, [4]]);
    assert.equal(by['Project Hail Mary'].mediaType, 'audiobook');
    assert.deepEqual([by.Dune.series, by.Dune.volume, by.Dune.percent], ['Dune', 1, 55]);
    // calibre's "no date" is no date, and a column marked for deletion isn't read.
    assert.equal(by['Unknown Novel'].dateRead, null);
    assert.deepEqual(by['Never Opened'].flags, []);
  });

  test('on its own: read, reading, rated and tagged books, each tag a library', async () => {
    const { files, bundle } = await readUploads('calibre', [{ originalname: 'metadata.db', buffer: library }]);
    assert.deepEqual(files, [{ name: 'metadata.db', kind: 'library', rows: 7 }]);
    assert.deepEqual(bundle.libraries, [
      { key: 'list:classics', name: 'Classics', file: 'metadata.db' },
      { key: 'list:favourites', name: 'Favourites', file: 'metadata.db' }
    ]);
    const by = Object.fromEntries(bundle.titles.map((t) => [t.title, t]));
    assert.deepEqual(Object.keys(by).sort(), ['Dune', 'Piranesi', 'Pride and Prejudice', 'Unknown Novel'], 'books with nothing to bring are left out');
    const pride = by['Pride and Prejudice'];
    assert.deepEqual([pride.key, pride.status, pride.finishes, pride.rating, pride.libraries],
      ['calibre:0b5e8a1c-0000-4000-8000-000000000001', 'read', ['2026-03-01'], 4, ['list:classics', 'list:favourites']]);
    assert.deepEqual([by.Dune.status, by.Dune.progress.percent], ['reading', 55]);
    assert.deepEqual([by['Unknown Novel'].status, by['Unknown Novel'].finishes], ['read', []]);
    assert.deepEqual([by.Piranesi.status, by.Piranesi.rating], [null, 5]);
  });

  test('a shared content server’s highlights, and more tags than libraries anyone keeps', async () => {
    const tags = Array.from({ length: MAX_TAG_LIBRARIES + 1 }, (_, i) => `(${i + 10}, 'Genre ${i}')`).join(', ');
    const links = Array.from({ length: MAX_TAG_LIBRARIES + 1 }, (_, i) => `(2, ${i + 10})`).join(', ');
    const busy = await database('metadata.sql', `
      INSERT INTO tags (id, name) VALUES ${tags};
      INSERT INTO books_tags_link (book, tag) VALUES ${links};
      INSERT INTO annotations (book, format, user_type, user, timestamp, annot_id, annot_type, annot_data) VALUES
        (1, 'EPUB', 'web', 'someone', 1, 'x1', 'highlight', '{"type":"highlight","highlighted_text":"Someone else’s"}'),
        (1, 'EPUB', 'web', '*', 1, 'x2', 'highlight', '{"type":"highlight","highlighted_text":"Signed out"}');`);
    const { bundle } = await readUploads('calibre', [{ originalname: 'metadata.db', buffer: busy }]);
    assert.deepEqual(bundle.warnings, [{ code: 'manyTags', file: 'metadata.db' }, { code: 'otherReaders', file: 'metadata.db' }]);
    assert.deepEqual(bundle.libraries, []);
    const pride = bundle.titles.find((t) => t.title === 'Pride and Prejudice');
    assert.deepEqual(pride.highlights.map((h) => h.text.slice(0, 12)), ['Signed out', OPENING.slice(0, 12), 'Mr. Bennet w']);
  });

  test('an older library without custom columns, identifiers or annotations still reads', async () => {
    const target = path.join(scratch, 'old.db');
    const db = await open({ filename: target, driver: sqlite3.Database });
    await db.exec(`CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT, isbn TEXT, path TEXT);
      CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE books_authors_link (id INTEGER PRIMARY KEY, book INTEGER, author INTEGER);
      CREATE TABLE ratings (id INTEGER PRIMARY KEY, rating INTEGER);
      CREATE TABLE books_ratings_link (id INTEGER PRIMARY KEY, book INTEGER, rating INTEGER);
      INSERT INTO books VALUES (1, 'Old Book', '0441478123', 'An Author/Old Book (1)');
      INSERT INTO authors VALUES (1, 'An Author');
      INSERT INTO books_authors_link VALUES (1, 1, 1);
      INSERT INTO ratings VALUES (1, 6);
      INSERT INTO books_ratings_link VALUES (1, 1, 1);`);
    await db.close();
    const { rows } = await readFile('metadata.db', fs.readFileSync(target));
    assert.deepEqual(rows.map((r) => [r.title, r.author, r.isbn, r.rating, r.path, r.mediaType]), [['Old Book', 'An Author', '0441478123', 3, null, null]]);
  });

  test('anything else is P511, and a library past the row budget P512', async () => {
    await assert.rejects(readFile('metadata.db', Buffer.from('not a database'.padEnd(200))), (e) => e.plinthioCode === 'P511' && e.file === 'metadata.db');
    const target = path.join(scratch, 'other.db');
    const db = await open({ filename: target, driver: sqlite3.Database });
    await db.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES ('x');");
    await db.close();
    await assert.rejects(readFile('other.db', fs.readFileSync(target)), (e) => e.plinthioCode === 'P511' && e.file === 'other.db');
    await assert.rejects(readFile('metadata.db', library, { maxRows: 10 }), (e) => e.plinthioCode === 'P512');
  });
});

describe('reading Calibre-Web with its library', () => {
  let library;
  let app;
  before(async () => {
    library = await database('metadata.sql');
    app = await database('app.sql');
  });

  test('each account’s reading, without the Guest account or anyone’s private details', async () => {
    const { kind, rows, meta } = await readFile('app.db', app);
    assert.equal(kind, 'calibreWeb');
    assert.deepEqual(meta, { accounts: [{ id: 1, name: 'admin' }], readColumn: null });
    assert.ok(!JSON.stringify({ rows, meta }).includes('example.invalid'));
    assert.ok(!JSON.stringify({ rows, meta }).includes('not-a-real-hash'));
    const by = Object.fromEntries(rows.map((r) => [r.bookId, r]));
    assert.deepEqual(Object.keys(by).sort(), ['2', '3', '6', '99'], 'unread and unarchived books bring nothing');
    assert.deepEqual(by[2], { account: 1, bookId: 2, status: 'reading', changedAt: '2026-12-20T20:00:00.000Z', progress: { percent: 40, updatedAt: '2026-12-20T21:00:00.000Z' }, shelves: [], archived: false });
    assert.deepEqual([by[6].status, by[6].changedAt, by[6].shelves, by[6].archived], ['read', '2025-11-02T18:00:00.123Z', ['Car rides'], true]);
  });

  test('joined to the library: status, Kobo progress, shelves and archived books', async () => {
    const { files, bundle } = await readUploads('calibre', [{ originalname: 'app.db', buffer: app }, { originalname: 'metadata.db', buffer: library }]);
    assert.deepEqual(files.map((f) => f.kind), ['calibreWeb', 'library']);
    assert.deepEqual(bundle.warnings, []);
    // A shelf and a tag of one name are one library.
    assert.deepEqual(bundle.libraries, [
      { key: 'list:classics', name: 'Classics', file: 'metadata.db' },
      { key: 'list:favourites', name: 'Favourites', file: 'metadata.db' },
      { key: 'list:car rides', name: 'Car rides', file: 'app.db' },
      { key: 'list:archived books', name: 'Archived Books', file: 'app.db' }
    ]);
    const by = Object.fromEntries(bundle.titles.map((t) => [t.title, t]));
    const left = by['The Left Hand of Darkness'];
    assert.deepEqual([left.status, left.progress], ['reading', { percent: 40, seconds: null, page: null, updatedAt: '2026-12-20T21:00:00.000Z' }]);
    const hail = by['Project Hail Mary'];
    assert.deepEqual([hail.status, hail.finishes, hail.mediaType, hail.libraries], ['read', ['2025-11-02'], 'audiobook', ['list:car rides', 'list:archived books']]);
    assert.deepEqual(by.Piranesi.libraries, ['list:favourites']);
    assert.equal(by['Never Opened'], undefined);
  });

  test('Calibre-Web’s read column, set in its settings, decides what was read', async () => {
    const custom = await database('app.sql', 'UPDATE settings SET config_read_column = 4;');
    const { bundle } = await readUploads('calibre', [{ originalname: 'metadata.db', buffer: library }, { originalname: 'app.db', buffer: custom }]);
    const by = Object.fromEntries(bundle.titles.map((t) => [t.title, t]));
    assert.equal(by.Piranesi.status, 'read');
    // #read no longer counts, but a date read still does.
    assert.equal(by['Unknown Novel'], undefined);
    assert.equal(by['Pride and Prejudice'].status, 'read');
  });

  test('without its library, or with two, or with several readers, it says so', async () => {
    const alone = await readUploads('calibre', [{ originalname: 'app.db', buffer: app }]);
    assert.deepEqual([alone.bundle.titles, alone.bundle.warnings], [[], [{ code: 'needsLibrary', file: 'app.db' }]]);

    const two = await readUploads('calibre', [{ originalname: 'metadata.db', buffer: library }, { originalname: 'other.db', buffer: library }, { originalname: 'app.db', buffer: app }]);
    assert.deepEqual(two.bundle.warnings, [{ code: 'manyLibraries', file: 'app.db' }]);

    const shared = await database('app.sql', "INSERT INTO book_read_link (book_id, user_id, read_status, last_modified) VALUES (3, 3, 1, '2026-06-01 10:00:00');");
    const files = [];
    for (const [name, buffer] of [['metadata.db', library], ['app.db', shared]]) files.push({ name, ...(await readFile(name, buffer)) });
    assert.deepEqual(files[1].meta.accounts.map((a) => a.name), ['admin', 'robin']);
    const nobody = toBundle(files);
    assert.deepEqual(nobody.warnings, [{ code: 'manyAccounts', file: 'app.db' }]);
    assert.equal(nobody.titles.find((t) => t.title === 'Piranesi').status, null);
    // Named like the person importing: that account's reading, and only theirs.
    const robin = toBundle(files, { username: 'Robin' });
    assert.deepEqual(robin.warnings, []);
    assert.equal(robin.titles.find((t) => t.title === 'Piranesi').status, 'read');
    assert.equal(robin.titles.find((t) => t.title === 'Project Hail Mary'), undefined);
  });

  test('the other app’s database is P511 too, and one past the row budget P512', async () => {
    const target = path.join(scratch, 'cw-other.db');
    const db = await open({ filename: target, driver: sqlite3.Database });
    await db.exec('CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE downloads (id INTEGER PRIMARY KEY);');
    await db.close();
    await assert.rejects(readFile('app.db', fs.readFileSync(target)), (e) => e.plinthioCode === 'P511' && e.file === 'app.db');
    await assert.rejects(readFile('app.db', app, { maxRows: 3 }), (e) => e.plinthioCode === 'P512');
  });
});

describe('importing from calibre and Calibre-Web', () => {
  let server;
  let token;
  let ids;
  let dir;
  let library;
  let app;

  const plan = async (files) => {
    const form = new FormData();
    form.append('source', 'calibre');
    for (const [name, data] of files) form.append('files', new Blob([data]), name);
    const res = await fetch(`${server.baseUrl}/api/import/plan`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const apply = (runId) => call(server.baseUrl, token, 'POST', `/import/runs/${runId}/apply`, {});

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-calibre-books-'));
    writeEpub(path.join(dir, 'pride.epub'), [
      '<h1>Preface</h1><p>A short preface.</p>',
      `<p>${OPENING} However little known the feelings or views of such a man may be.</p>`,
      '<h1>Chapter 2</h1><p>Mr. Bennet was among the earliest of those who waited on Mr. Bingley.</p>'
    ]);
    library = await database('metadata.sql');
    app = await database('app.sql');
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        { key: 'pride', title: 'Pride and Prejudice', author: 'Jane Austen', path: path.join(dir, 'pride.epub') },
        { key: 'left', title: 'The Left Hand of Darkness', author: 'Le Guin, Ursula K.', isbn: '9780441478125' },
        { key: 'piranesi', title: 'Piranesi', author: 'Susanna Clarke' },
        // Scanned from the same calibre folder: found by its file, whatever its title says.
        { key: 'hail', title: 'Project Hail Mary (Unabridged)', author: 'Andy Weir', media_type: 'audiobook', format: 'm4b', duration: 58000,
          path: '/books/Andy Weir/Project Hail Mary (6)/Project Hail Mary - Andy Weir.m4b' },
        { key: 'dune', title: 'Dune', author: 'Frank Herbert', series: 'Dune', volume: 1 }
      ]
    }));
  });

  after(async () => {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('finished, in progress, rated, shelved and highlighted, once only', async () => {
    const first = await plan([['metadata.db', library], ['app.db', app]]);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const { counts } = first.body;
    assert.deepEqual(counts.finished, { add: 2, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(counts.progress, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.libraries, { add: 5, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.highlights, { add: 3, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(first.body.unmatched.map((u) => u.title), ['Unknown Novel']);
    assert.deepEqual(first.body.libraries.map((l) => [l.key, l.titles]), [['list:classics', 1], ['list:favourites', 2], ['list:car rides', 1], ['list:archived books', 1]]);
    assert.equal((await apply(first.body.runId)).status, 200);

    const db = await openDb(server.dataDir);
    const progress = async (key) => db.get('SELECT progress_percent, is_finished FROM user_progress WHERE item_id = ?', [ids[key]]);
    assert.deepEqual(Object.values(await progress('left')), [40, 0]);
    assert.deepEqual(Object.values(await progress('dune')), [55, 0]);
    assert.equal((await progress('hail')).is_finished, 1);
    assert.equal((await progress('pride')).is_finished, 1);
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE item_id = ?', [ids.piranesi])).rating, 5);
    const highlights = await db.all('SELECT text, color, chapter, cfi_range FROM highlights WHERE item_id = ? ORDER BY created_at', [ids.pride]);
    assert.deepEqual(highlights.map((h) => [h.text.slice(0, 12), h.color]), [[OPENING.slice(0, 12), 'yellow'], ['Mr. Bennet w', 'pink'], ['However litt', 'yellow']]);
    assert.ok(highlights.every((h) => /^epubcfi\(\/6\/\d+!/.test(h.cfi_range)));
    assert.equal((await db.get("SELECT COUNT(*) AS n FROM collections WHERE name IN ('Favourites', 'Classics', 'Car rides', 'Archived Books')")).n, 4);
    await db.close();

    const again = await plan([['metadata.db', library], ['app.db', app]]);
    for (const kind of ['finished', 'reads', 'progress', 'ratings', 'libraries', 'highlights']) assert.equal(again.body.counts[kind].add, 0, kind);
  });

  test('listed as a server app that takes database files', () => {
    assert.deepEqual(sourceList().find((s) => s.id === 'calibre'), { id: 'calibre', group: 'servers', ns: 'importServers', input: ['files'], accept: ['.db'], maxFiles: 6, maxFileBytes: calibre.maxFileBytes, auth: [] });
  });
});
