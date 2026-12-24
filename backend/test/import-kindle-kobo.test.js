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

// Kindle's My Clippings.txt and Kobo's KoboReader.sqlite, built from their known layouts;
// none of it is anyone's real data. The modules load after DATA_DIR points at a scratch
// folder, since the SQLite helper copies uploads into the data folder's cache.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-kk-'));
process.env.DATA_DIR = scratch;
const { default: kindle, readFile: readClippings, clippingDate } = await import('../src/services/import/sources/kindle.js');
const { default: kobo, readFile: readKobo } = await import('../src/services/import/sources/kobo.js');
const { readUploads, sourceList } = await import('../src/services/import/index.js');

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const CLIPPINGS = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import/kindle/My Clippings.txt'));
const OPENING = 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.';
const local = (...parts) => new Date(...parts).toISOString();

const KOBO_PRIDE = 'file:///mnt/onboard/Books/Jane Austen/Pride%20and%20Prejudice.kepub.epub';
const KOBO_LEFT = '6f1e2a7c-1d2b-4c3d-9e8f-0a1b2c3d4e5f';

// A KoboReader.sqlite with the tables and columns the importer reads, typed as the device
// types them: ContentType is text and flags are 'true' / 'false'.
async function koboDatabase(target, { maxBooks = Infinity } = {}) {
  const db = await open({ filename: target, driver: sqlite3.Database });
  await db.exec(`
    CREATE TABLE content (ContentID TEXT NOT NULL, ContentType TEXT NOT NULL, MimeType TEXT NOT NULL, BookID TEXT, BookTitle TEXT,
      Title TEXT, Attribution TEXT, ISBN TEXT, ReadStatus INT, ___PercentRead INTEGER, DateLastRead TEXT, LastTimeFinishedReading TEXT,
      TimeSpentReading INT, PRIMARY KEY (ContentID, ContentType));
    CREATE TABLE Bookmark (BookmarkID TEXT NOT NULL PRIMARY KEY, VolumeID TEXT NOT NULL, ContentID TEXT NOT NULL, StartContainerPath TEXT,
      StartOffset INT, Text TEXT, Annotation TEXT, ChapterProgress REAL, Hidden BOOL NOT NULL DEFAULT 0, DateCreated TEXT, Type TEXT, Color INT);
    CREATE TABLE ratings (ContentID TEXT NOT NULL PRIMARY KEY, Rating INT, Review TEXT, DateModified TEXT NOT NULL);
    CREATE TABLE Shelf (CreationDate TEXT, Id TEXT, InternalName TEXT, LastModified TEXT, Name TEXT, Type TEXT, _IsDeleted BOOL, _IsVisible BOOL, _IsSynced BOOL);
    CREATE TABLE ShelfContent (ShelfName TEXT, ContentId TEXT, DateModified TEXT, _IsDeleted BOOL, _IsSynced BOOL);
  `);
  const books = [
    [KOBO_PRIDE, '6', 'application/x-kobo-epub+zip', null, null, 'Pride and Prejudice', 'Jane Austen', null, 2, 100, '2026-03-01T20:05:00Z', '2026-03-01T20:00:00Z'],
    [`${KOBO_PRIDE}!OEBPS!ch5.xhtml`, '9', 'application/xhtml+xml', KOBO_PRIDE, 'Pride and Prejudice', 'Chapter 2', null, null, 0, 0, null, null],
    [KOBO_LEFT, '6', 'application/x-kobo-epub+zip', null, null, 'The Left Hand of Darkness', 'Ursula K. Le Guin', '9780441478125', 1, 40, '2026-12-20T21:00:00.000', null],
    ['b2', '6', 'application/x-kobo-epub+zip', null, null, 'Piranesi', 'Susanna Clarke', null, 0, 0, null, null],
    ['b3', '6', 'application/x-kobo-epub+zip', null, null, 'Never Opened', 'Some One', null, 0, 0, null, null],
    ['b4', '6', 'application/x-kobo-epub+zip', null, null, 'Unknown Novel', 'Nobody Known', null, 2, 100, '2025-05-02T08:00:00Z', '2025-05-02T08:00:00Z']
  ].slice(0, maxBooks);
  for (const b of books) await db.run('INSERT INTO content (ContentID, ContentType, MimeType, BookID, BookTitle, Title, Attribution, ISBN, ReadStatus, ___PercentRead, DateLastRead, LastTimeFinishedReading) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', b);
  const marks = [
    ['m1', KOBO_PRIDE, `${KOBO_PRIDE}!OEBPS!ch4.xhtml`, OPENING, 'Opening line.', 'false', '2026-02-01T10:00:00.000', 'highlight', 2],
    ['m2', KOBO_PRIDE, `${KOBO_PRIDE}!OEBPS!ch5.xhtml`, 'Repeat me.', 'Which one?', 'false', '2026-02-02T10:00:00.000', 'note', null],
    ['m3', KOBO_PRIDE, `${KOBO_PRIDE}!OEBPS!ch5.xhtml`, null, null, 'false', '2026-02-03T10:00:00.000', 'dogear', null],
    ['m4', KOBO_PRIDE, `${KOBO_PRIDE}!OEBPS!ch5.xhtml`, 'Bennet was among', null, 'true', '2026-02-04T10:00:00.000', 'highlight', null]
  ];
  for (const m of marks) await db.run('INSERT INTO Bookmark (BookmarkID, VolumeID, ContentID, Text, Annotation, Hidden, DateCreated, Type, Color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', m);
  await db.run("INSERT INTO ratings VALUES ('b2', 4, '', '2026-01-01T00:00:00Z')");
  await db.run("INSERT INTO Shelf (Id, InternalName, Name, _IsDeleted) VALUES ('s1', 'Favourites', 'Favourites', 'false'), ('s2', 'Old', 'Old', 'true')");
  await db.run(`INSERT INTO ShelfContent (ShelfName, ContentId, _IsDeleted) VALUES ('Favourites', 'b2', 'false'), ('Favourites', '${KOBO_PRIDE}', 'false'),
    ('Old', 'b2', 'false'), ('Favourites', 'b3', 'true')`);
  await db.close();
  return fs.readFileSync(target);
}

// An EPUB built like the reader opens one: container → OPF → spine.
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

describe('reading Kindle clippings', () => {
  test('every entry, whatever the device language, with its kind, page, location and date', () => {
    const { kind, rows } = readClippings('My Clippings.txt', CLIPPINGS);
    assert.equal(kind, 'highlights');
    assert.equal(rows.length, 15);
    const [first, , note, , , mark, moby, process, prince, cien, neko, santi] = rows;
    assert.deepEqual(first, { title: 'Pride and Prejudice', author: 'Jane Austen', type: 'highlight', color: null, page: 1, start: 10, end: 11, text: 'It is a truth universally acknowledged', createdAt: local(2021, 3, 5, 22, 10, 2) });
    assert.equal(note.type, 'note');
    assert.equal(mark.type, 'bookmark');
    assert.equal(mark.text, null);
    // The title keeps its own brackets; the older layout shortens the location's end.
    assert.deepEqual([moby.title, moby.author, moby.start, moby.end, moby.page], ['Moby-Dick; or, The Whale (Oxford World\'s Classics)', 'Melville, Herman', 1234, 1236, null]);
    assert.equal(moby.createdAt, local(2010, 0, 9, 8, 15));
    assert.deepEqual([process.type, process.page, process.start, process.createdAt], ['highlight', 7, 95, local(2020, 2, 3, 9, 5, 10)]);
    assert.deepEqual([prince.type, prince.page, prince.start, prince.createdAt], ['note', 12, 150, local(2020, 5, 1, 14, 30)]);
    assert.deepEqual([cien.page, cien.start, cien.end, cien.createdAt], [5, 70, 71, local(2021, 3, 5, 22, 12, 34)]);
    assert.deepEqual([neko.type, neko.page, neko.start, neko.end, neko.createdAt], ['highlight', 12, 170, 172, local(2021, 3, 5, 22, 12, 34)]);
    assert.deepEqual([santi.type, santi.page, santi.start, santi.createdAt], ['bookmark', 12, 170, local(2021, 3, 5, 22, 12, 34)]);
  });

  test('dates in other layouts, and none when the day can’t be told', () => {
    assert.equal(clippingDate(' Added on Thursday, 7 January 2021 21:41:36'), local(2021, 0, 7, 21, 41, 36));
    assert.equal(clippingDate(' Aggiunto in data lunedì 5 aprile 2021 22:12:34'), local(2021, 3, 5, 22, 12, 34));
    assert.equal(clippingDate(' Adicionado: segunda-feira, 5 de abril de 2021 22:12:34'), local(2021, 3, 5, 22, 12, 34));
    assert.equal(clippingDate(' Toegevoegd op maandag 5 april 2021 22:12:34'), local(2021, 3, 5, 22, 12, 34));
    assert.equal(clippingDate(' Added on Monday, April 5, 2021 12:30:00 AM'), local(2021, 3, 5, 0, 30));
    assert.equal(clippingDate(' Added on Monday, April 31, 2021 10:00:00 PM'), null);
    assert.equal(clippingDate(' Added on sometime'), null);
  });

  test('the books: an edited highlight once, notes on their highlights, the rest as bookmarks', async () => {
    const { files, bundle } = await readUploads('kindle', [{ originalname: 'My Clippings.txt', buffer: CLIPPINGS }]);
    assert.deepEqual(files, [{ name: 'My Clippings.txt', kind: 'highlights', rows: 15 }]);
    assert.deepEqual(bundle.warnings, [{ code: 'clippingLimit', file: 'My Clippings.txt' }]);
    const by = Object.fromEntries(bundle.titles.map((t) => [t.title, t]));
    assert.equal(by['A Guarded Book'], undefined);
    const pride = by['Pride and Prejudice'];
    assert.equal(pride.mediaType, 'book');
    assert.deepEqual(pride.highlights.map((h) => [h.text, h.note]), [
      [OPENING, 'The famous opening.'],
      ['Bennet was among the earliest of those who waited on Mr. Bingley.', null],
      ['A sentence this edition does not have.', null]
    ]);
    assert.deepEqual(pride.bookmarks, [{ page: 3, note: null, createdAt: local(2021, 3, 6, 7, 3) }]);
    assert.deepEqual(by['Field Notes'].highlights.map((h) => [h.text, h.note]), [['Notes from the field.', 'Check this later.']]);
    assert.deepEqual(by['Field Notes'].bookmarks, []);
    assert.deepEqual(by['Le Petit Prince'].bookmarks, [{ page: 12, note: 'Relire ce passage.', createdAt: local(2020, 5, 1, 14, 30) }]);
    assert.equal(by['Le Petit Prince'].author, 'Antoine de Saint-Exupéry');
    assert.deepEqual(by['三体'].bookmarks.map((b) => b.page), [12]);

    // A second Kindle's file joins the same books, and adds nothing it shares.
    const twice = await readUploads('kindle', [{ originalname: 'a.txt', buffer: CLIPPINGS }, { originalname: 'b.txt', buffer: CLIPPINGS }]);
    assert.equal(twice.bundle.titles.length, bundle.titles.length);
    const both = twice.bundle.titles.find((t) => t.title === 'Pride and Prejudice');
    assert.deepEqual(both.highlights.map((h) => h.note), ['The famous opening.', null, null]);
    assert.equal(both.bookmarks.length, 1);
  });

  test('a book with tens of thousands of entries, even all on one spot, merges quickly', async () => {
    const clip = (text, where, kind = 'Highlight') => `Big Book (Some One)\n- Your ${kind} on ${where} | Added on Monday, April 5, 2021 10:12:34 PM\n\n${text}\n==========\n`;
    const spread = [];
    const piled = [];
    for (let i = 0; i < 20000; i++) {
      spread.push(clip(`Passage number ${i} of the book.`, `Location ${i * 3}-${i * 3 + 2}`));
      piled.push(clip(`Passage ${i}.`, 'Location 1-2'), clip(`Note ${i}`, 'Location 2', 'Note'));
    }
    const started = Date.now();
    for (const text of [spread.join(''), piled.join('')]) {
      const { bundle } = await readUploads('kindle', [{ originalname: 'My Clippings.txt', buffer: Buffer.from(text) }]);
      assert.equal(bundle.titles[0].highlights.length, 20000);
    }
    assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
  });

  test('a file that isn’t one is P511, and one past the row budget P512', () => {
    for (const text of ['just some notes\nnothing more', 'title,author\nA,B\n==========\n']) {
      assert.throws(() => readClippings('notes.txt', Buffer.from(text)), (e) => e.plinthioCode === 'P511' && e.file === 'notes.txt');
    }
    assert.throws(() => readClippings('My Clippings.txt', CLIPPINGS, { maxRows: 2 }), (e) => e.plinthioCode === 'P512');
  });
});

describe('reading a Kobo database', () => {
  let buffer;
  before(async () => {
    buffer = await koboDatabase(path.join(scratch, 'KoboReader.sqlite'));
  });

  test('books with status, progress, finish, rating, collections and highlights', async () => {
    const { files, bundle } = await readUploads('kobo', [{ originalname: 'KoboReader.sqlite', buffer }]);
    assert.deepEqual(files, [{ name: 'KoboReader.sqlite', kind: 'books', rows: 4 }], 'the book never opened brings nothing');
    assert.deepEqual(bundle.libraries, [{ key: 'shelf:favourites', name: 'Favourites', file: 'KoboReader.sqlite' }]);
    const by = Object.fromEntries(bundle.titles.map((t) => [t.title, t]));
    const pride = by['Pride and Prejudice'];
    assert.equal(pride.status, 'read');
    assert.deepEqual(pride.finishes, ['2026-03-01']);
    assert.equal(pride.progress, null);
    assert.equal(pride.path, '/mnt/onboard/Books/Jane Austen/Pride and Prejudice.kepub.epub');
    assert.deepEqual(pride.libraries, ['shelf:favourites']);
    // A dog-ear and a hidden highlight stay behind; the chapter comes from the content row.
    assert.deepEqual(pride.highlights.map((h) => [h.text, h.note, h.color, h.chapter, h.createdAt]), [
      [OPENING, 'Opening line.', 'blue', null, '2026-02-01T10:00:00.000Z'],
      ['Repeat me.', 'Which one?', 'yellow', 'Chapter 2', '2026-02-02T10:00:00.000Z']
    ]);
    const left = by['The Left Hand of Darkness'];
    assert.deepEqual([left.status, left.isbn, left.progress], ['reading', '9780441478125', { percent: 40, seconds: null, page: null, updatedAt: '2026-12-20T21:00:00.000Z' }]);
    assert.deepEqual([by.Piranesi.status, by.Piranesi.rating, by.Piranesi.libraries], [null, 4, ['shelf:favourites']]);
    assert.equal(new Set(bundle.titles.map((t) => t.key)).size, 4);
  });

  test('an older schema without the newer columns and tables still reads', async () => {
    const target = path.join(scratch, 'old.sqlite');
    const db = await open({ filename: target, driver: sqlite3.Database });
    await db.exec(`CREATE TABLE content (ContentID TEXT, ContentType TEXT, Title TEXT, Attribution TEXT, ReadStatus INT, ___PercentRead INT);
      INSERT INTO content VALUES ('x', '6', 'Old Book', 'An Author', 2, 100);`);
    await db.close();
    const { rows } = await readKobo('old.sqlite', fs.readFileSync(target));
    assert.deepEqual(rows.map((r) => [r.title, r.status, r.finished, r.highlights.length]), [['Old Book', 'read', null, 0]]);
  });

  test('anything else is P511, and a database past the row budget P512', async () => {
    await assert.rejects(readKobo('KoboReader.sqlite', Buffer.from('not a database'.padEnd(200))), (e) => e.plinthioCode === 'P511' && e.file === 'KoboReader.sqlite');
    const target = path.join(scratch, 'other.sqlite');
    const db = await open({ filename: target, driver: sqlite3.Database });
    await db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES (\'x\');');
    await db.close();
    await assert.rejects(readKobo('other.sqlite', fs.readFileSync(target)), (e) => e.plinthioCode === 'P511' && e.file === 'other.sqlite');
    await assert.rejects(readKobo('KoboReader.sqlite', buffer, { maxRows: 3 }), (e) => e.plinthioCode === 'P512');
  });
});

describe('importing from a Kindle and a Kobo', () => {
  let server;
  let token;
  let ids;
  let dir;
  let koboFile;

  const plan = async (source, files) => {
    const form = new FormData();
    form.append('source', source);
    for (const [name, data] of files) form.append('files', new Blob([data]), name);
    const res = await fetch(`${server.baseUrl}/api/import/plan`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const apply = (runId) => call(server.baseUrl, token, 'POST', `/import/runs/${runId}/apply`, {});

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-kk-books-'));
    writeEpub(path.join(dir, 'pride.epub'), [
      '<h1>Preface</h1><p>Repeat me. A short preface.</p>',
      `<p>${OPENING} However little known the feelings or views of such a man may be.</p>`,
      '<h1>Chapter 2</h1><p>Mr. Bennet was among the earliest of those who waited on Mr. Bingley.</p><p>Repeat me.</p>'
    ]);
    koboFile = await koboDatabase(path.join(dir, 'KoboReader.sqlite'));
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        { key: 'pride', title: 'Pride and Prejudice', author: 'Jane Austen', path: path.join(dir, 'pride.epub') },
        { key: 'left', title: 'The Left Hand of Darkness', author: 'Le Guin, Ursula K.', isbn: '9780441478125' },
        { key: 'piranesi', title: 'Piranesi', author: 'Susanna Clarke' },
        { key: 'prince', title: 'Le Petit Prince', author: 'Antoine de Saint-Exupery', format: 'pdf', total_pages: 96 },
        { key: 'field', title: 'Field Notes', author: 'A. Writer', format: 'pdf', total_pages: 40 }
      ]
    }));
  });

  after(async () => {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('Kindle: highlights found in the EPUB, a note without a highlight on its page, once only', async () => {
    const first = await plan('kindle', [['My Clippings.txt', CLIPPINGS]]);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    // Placed: the opening and the chapter 2 sentence. Not: the one the book lacks, the PDF's,
    // and those of books not on this server.
    assert.deepEqual(first.body.counts.highlights, { add: 2, already: 0, kept: 0, missing: 6 });
    // The PDF takes its page; an EPUB needs a position Kindle doesn't give, and 三体 isn't here.
    assert.deepEqual(first.body.counts.bookmarks, { add: 1, already: 0, kept: 0, missing: 2 });
    assert.equal((await apply(first.body.runId)).status, 200);

    const db = await openDb(server.dataDir);
    const highlights = await db.all('SELECT text, note, color, cfi_range FROM highlights WHERE item_id = ? ORDER BY text', [ids.pride]);
    assert.deepEqual(highlights.map((h) => [h.text, h.note, h.color]), [
      ['Bennet was among the earliest of those who waited on Mr. Bingley.', null, 'yellow'],
      [OPENING, 'The famous opening.', 'yellow']
    ]);
    assert.ok(highlights.every((h) => /^epubcfi\(\/6\/\d+!/.test(h.cfi_range)));
    const mark = await db.get('SELECT position, notes FROM bookmarks WHERE item_id = ?', [ids.prince]);
    assert.deepEqual([mark.position, mark.notes], [12, 'Relire ce passage.']);
    await db.close();

    const again = await plan('kindle', [['My Clippings.txt', CLIPPINGS]]);
    assert.equal(again.body.counts.highlights.add, 0);
    assert.equal(again.body.counts.bookmarks.add, 0);
  });

  test('Kobo: finished, in progress, rated, collected and highlighted, once only', async () => {
    const first = await plan('kobo', [['KoboReader.sqlite', koboFile]]);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const { counts } = first.body;
    assert.deepEqual(counts.finished, { add: 1, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(counts.progress, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.libraries, { add: 2, already: 0, kept: 0, missing: 0 });
    // The opening (already there from the Kindle) and the repeated line, placed by its chapter.
    assert.deepEqual(counts.highlights, { add: 1, already: 1, kept: 0, missing: 0 });
    assert.deepEqual(first.body.unmatched.map((u) => u.title), ['Unknown Novel']);
    assert.equal((await apply(first.body.runId)).status, 200);

    const db = await openDb(server.dataDir);
    const left = await db.get('SELECT progress_percent, is_finished FROM user_progress WHERE item_id = ?', [ids.left]);
    assert.deepEqual([left.progress_percent, left.is_finished], [40, 0]);
    assert.equal((await db.get('SELECT is_finished FROM user_progress WHERE item_id = ?', [ids.pride])).is_finished, 1);
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE item_id = ?', [ids.piranesi])).rating, 4);
    const repeat = await db.get("SELECT note, chapter, cfi_range FROM highlights WHERE item_id = ? AND text = 'Repeat me.'", [ids.pride]);
    assert.deepEqual([repeat.note, repeat.chapter], ['Which one?', 'Chapter 2']);
    assert.match(repeat.cfi_range, /^epubcfi\(\/6\/6!/);
    assert.equal((await db.get("SELECT COUNT(*) AS n FROM collections WHERE name = 'Favourites'")).n, 1);
    await db.close();

    const again = await plan('kobo', [['KoboReader.sqlite', koboFile]]);
    for (const kind of ['finished', 'reads', 'progress', 'ratings', 'libraries', 'highlights']) assert.equal(again.body.counts[kind].add, 0, kind);
  });

  test('both are listed as reading sources that take files', () => {
    const list = sourceList();
    assert.deepEqual(list.find((s) => s.id === 'kindle'), { id: 'kindle', group: 'reading', ns: 'importReading', input: ['files'], accept: ['.txt'], maxFiles: 6, maxFileBytes: kindle.maxFileBytes, auth: [] });
    assert.deepEqual(list.find((s) => s.id === 'kobo'), { id: 'kobo', group: 'reading', ns: 'importReading', input: ['files'], accept: ['.sqlite'], maxFiles: 6, maxFileBytes: kobo.maxFileBytes, auth: [] });
  });
});
