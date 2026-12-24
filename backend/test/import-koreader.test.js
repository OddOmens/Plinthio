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

// KOReader's statistics database and book settings, and Readwise's CSV export. The fixtures
// follow the formats KOReader's own code writes (statistics.koplugin, docsettings, annotations)
// and Readwise's export columns; none of it is anyone's real data. The modules are loaded
// after DATA_DIR points at a scratch folder, since SQLite uploads are copied into its cache.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-koreader-'));
process.env.DATA_DIR = scratch;
const { parseLua, luaList } = await import('../src/services/import/sources/_koreader.js');
const koreader = (await import('../src/services/import/sources/koreader.js')).default;
const readwise = (await import('../src/services/import/sources/readwise.js')).default;
const { readUploads } = await import('../src/services/import/index.js');

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/import');
const fixture = (p) => fs.readFileSync(path.join(FIXTURES, p));
const EPUB_LUA = fixture('koreader/metadata.epub.lua');
const PDF_LUA = fixture('koreader/metadata.pdf.lua');
const READWISE_CSV = fixture('readwise/readwise-data.csv');
const PRIDE_MD5 = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';

const OPENING = 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.';
const at = (iso) => Math.floor(Date.parse(iso) / 1000);

// statistics.sqlite3 as the statistics plugin creates it (schema 20221111), with one row per
// page turn: [title, authors, md5, pages, total_read_pages, last_open, [[page, start, seconds, total_pages]]].
const STATS_BOOKS = [
  ['Pride and Prejudice', 'Jane Austen', PRIDE_MD5, 10, 10, '2026-11-30T21:00:00Z',
    Array.from({ length: 10 }, (_, i) => [i + 1, `2026-11-30T20:${String(i * 3).padStart(2, '0')}:00Z`, 120, 10])],
  ['Moby-Dick', 'Herman Melville', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 20, 20, '2025-03-14T19:00:00Z',
    [...Array.from({ length: 19 }, (_, i) => [i + 1, `2025-03-13T18:${String(i * 2).padStart(2, '0')}:00Z`, 60, 20]), [20, '2025-03-14T19:00:00Z', 90, 20]]],
  ['Peeked Book', 'Nobody Known', null, 100, 2, '2026-01-02T10:00:00Z',
    [[100, '2026-01-02T09:00:00Z', 30, 100], [1, '2026-01-02T10:00:00Z', 30, 100]]],
  ['The Left Hand of Darkness', 'Ursula K. Le Guin', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 120, 30, '2026-12-23T22:41:09Z',
    [[29, '2026-12-23T22:30:00Z', 300, 120], [30, '2026-12-23T22:40:00Z', 69, 120]]]
];

async function writeStatistics(target, books = STATS_BOOKS) {
  const db = await open({ filename: target, driver: sqlite3.Database });
  await db.exec(`
    CREATE TABLE book (id integer PRIMARY KEY autoincrement, title text, authors text, notes integer, last_open integer,
      highlights integer, pages integer, series text, language text, md5 text, total_read_time integer, total_read_pages integer);
    CREATE TABLE page_stat_data (id_book integer, page integer NOT NULL DEFAULT 0, start_time integer NOT NULL DEFAULT 0,
      duration integer NOT NULL DEFAULT 0, total_pages integer NOT NULL DEFAULT 0, UNIQUE (id_book, page, start_time),
      FOREIGN KEY(id_book) REFERENCES book(id));
    CREATE TABLE numbers (number INTEGER PRIMARY KEY);
    CREATE VIEW page_stat AS SELECT id_book, page, start_time, duration FROM page_stat_data;
    PRAGMA user_version = 20221111;`);
  for (const [title, authors, md5, pages, readPages, lastOpen, turns] of books) {
    const { lastID } = await db.run('INSERT INTO book (title, authors, md5, pages, total_read_pages, last_open, total_read_time) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [title, authors, md5, pages, readPages, at(lastOpen), turns.reduce((s, t) => s + t[2], 0)]);
    for (const [page, start, seconds, total] of turns) {
      await db.run('INSERT INTO page_stat_data VALUES (?, ?, ?, ?, ?)', [lastID, page, at(start), seconds, total]);
    }
  }
  await db.close();
  return fs.readFileSync(target);
}

// A books folder as people zip it: the books (skipped unread) beside their .sdr folders.
function sidecarZip(extra = []) {
  const zip = new AdmZip();
  zip.addFile('Books/Jane Austen/Pride and Prejudice.epub', Buffer.from('not read'));
  zip.addFile('Books/Jane Austen/Pride and Prejudice.sdr/metadata.epub.lua', EPUB_LUA);
  zip.addFile('Books/Jane Austen/Pride and Prejudice.sdr/metadata.epub.lua.old', Buffer.from('return {'));
  zip.addFile('Books/Field Guide to Birds.sdr/metadata.pdf.lua', PDF_LUA);
  zip.addFile('__MACOSX/Books/._Field Guide to Birds.sdr', Buffer.from('x'));
  for (const [name, data] of extra) zip.addFile(name, data);
  return zip.toBuffer();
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

const prideChapters = [
  '<h1>Title page</h1>',
  '<h1>Contents</h1>',
  '<h1>Preface</h1><p>A short preface.</p>',
  `<div><p>${OPENING} However little known the feelings or views of such a man may be.</p></div>`,
  '<h1>Chapter 2</h1><p><b>Mr.</b> Bennet was among the earliest of those who waited on Mr. Bingley.</p><p>Repeat me. Repeat me.</p>'
];

const isCode = (code, file) => (e) => e.plinthioCode === code && (file === undefined || e.file === file);

let statsDb;
before(async () => {
  statsDb = await writeStatistics(path.join(scratch, 'statistics.sqlite3'));
});
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

describe('reading KOReader’s Lua tables', () => {
  test('literals, escapes, long strings and comments, as KOReader and Lua write them', () => {
    const t = parseLua(Buffer.from([
      '-- we can read Lua syntax here!',
      '--[==[ a long',
      'comment ]==]',
      'return {',
      '  ["quote"] = "He said \\"hi\\" \\\\ then\\',
      'left.",',
      "  ['bytes'] = \"caf\\195\\169 \\226\\128\\153\\x21 \\u{1F4D6}\",",
      '  long = [[',
      'first line',
      'second]],',
      '  "one"; -2.5e1, 0x1F,',
      '  ["nested"] = { { a = true }, { a = false }, nil, n = nil },',
      '  ["__proto__"] = { polluted = true },',
      '}'
    ].join('\n')));
    assert.equal(t.quote, 'He said "hi" \\ then\nleft.');
    assert.equal(t.bytes, 'café ’! 📖', 'decimal escapes are bytes of UTF-8');
    assert.equal(t.long, 'first line\nsecond');
    assert.deepEqual(luaList(t), ['one', -25, 31], 'values without keys are numbered from 1');
    assert.deepEqual(luaList(t.nested).map((n) => n.a), [true, false]);
    assert.equal(t.__proto__.polluted, true, 'kept as data');
    assert.equal({}.polluted, undefined, 'and never reaches a prototype');
  });

  test('anything that would run code, or isn’t a whole table, is refused', () => {
    for (const text of ['return os.execute("rm -rf /")', 'return { a = load("x")() }', 'os.exit()', 'return { "unterminated }', 'return { a = 1 } extra', 'return { [{}] = 1 }']) {
      assert.throws(() => parseLua(Buffer.from(text), { file: 'x.lua' }), isCode('P511', 'x.lua'), text);
    }
    const deep = `return ${'{'.repeat(100)}${'}'.repeat(100)}`;
    assert.throws(() => parseLua(Buffer.from(deep)), isCode('P512'));
  });
});

describe('reading KOReader files', () => {
  test('book settings since 2024: highlights with their xpointers, notes, colours and page bookmarks', async () => {
    const { kind, rows: [row] } = await koreader.readFile('metadata.epub.lua', EPUB_LUA);
    assert.equal(kind, 'sidecars');
    assert.equal(row.md5, PRIDE_MD5);
    assert.equal(row.format, 'epub');
    assert.equal(row.path, '/mnt/onboard/Books/Jane Austen/Pride and Prejudice.epub');
    assert.deepEqual([row.status, row.statusDate, row.rating, row.percent], ['read', '2026-11-30', 4, 100]);
    assert.equal(row.highlights.length, 2);
    assert.equal(row.highlights[0].xpointer, '/body/DocFragment[4]/body/div/p/text().0');
    assert.equal(row.highlights[0].text, OPENING);
    assert.equal(row.highlights[1].note, 'He "waited" first.\nThen the others.');
    assert.equal(row.highlights[1].color, 'pink', 'KOReader’s red is the reader’s pink');
    assert.deepEqual(row.bookmarks, [{ title: 'Chapter 2', note: null, createdAt: new Date('2026-06-04T07:30:00').toISOString() }], 'a reflowing book’s bookmark has no page');
  });

  test('older book settings: highlights inside bookmarks, without KOReader’s made-up notes', async () => {
    const { rows: [row] } = await koreader.readFile('metadata.pdf.lua', PDF_LUA);
    assert.equal(row.author, 'A. Ornithologist, B. Illustrator');
    assert.deepEqual([row.status, row.percent, row.page, row.format], ['reading', 25, 40, 'pdf']);
    assert.deepEqual(row.highlights.map((h) => [h.text, h.note, h.xpointer]), [
      ['The study of birds is older than writing.', 'Compare with chapter 9.', null],
      ['Feathers came first.', null, null]
    ]);
    assert.deepEqual(row.bookmarks.map((b) => [b.page, b.title, b.note]), [[14, 'Plates', null]]);
  });

  test('the statistics database: last read, where, a finish once the end was reached, time per hour', async () => {
    const { kind, rows } = await koreader.readFile('statistics.sqlite3', statsDb);
    assert.equal(kind, 'statistics');
    const [pride, moby, peeked, left] = rows;
    assert.equal(pride.md5, PRIDE_MD5);
    assert.equal(pride.finishedAt, '2026-11-30T20:27:00.000Z');
    assert.deepEqual(pride.readingTime, [{ hour: '2026-11-30 20:00:00', seconds: 1200, pages: 10 }]);
    assert.equal(moby.finishedAt, '2025-03-14T19:00:00.000Z');
    assert.deepEqual(moby.readingTime.map((h) => h.hour), ['2025-03-13 18:00:00', '2025-03-14 19:00:00']);
    assert.equal(peeked.finishedAt, null, 'a glance at the last page isn’t a read');
    assert.equal(peeked.md5, null);
    assert.deepEqual(left.position, { percent: 25, updatedAt: '2026-12-23T22:40:00.000Z' });
    assert.equal(left.lastOpen, '2026-12-23T22:41:09.000Z');
    assert.ok(!fs.readdirSync(path.join(scratch, 'cache', 'import')).length, 'the uploaded copy is gone');
  });

  test('a ZIP of a books folder: only the statistics and the book settings are read', async () => {
    const zip = sidecarZip([['koreader/settings/statistics.sqlite3', statsDb], ['koreader/settings.reader.lua', Buffer.from('return { secret = "x" }')]]);
    const { kind, rows } = await koreader.readFile('Books.zip', zip);
    assert.equal(kind, 'device');
    assert.deepEqual(rows.map((r) => r.from).sort(), ['sidecar', 'sidecar', 'stats', 'stats', 'stats', 'stats']);
  });

  test('hashdocsettings folders name the book by its hash', async () => {
    const lua = Buffer.from(EPUB_LUA.toString('utf8').replace(/\["partial_md5_checksum"\] = "[0-9a-f]+",/, ''));
    const zip = new AdmZip();
    zip.addFile('hashdocsettings/0f/0f1e2d3c4b5a69788796a5b4c3d2e1f0.sdr/metadata.epub.lua', lua);
    const { rows: [row] } = await koreader.readFile('hash.zip', zip.toBuffer());
    assert.equal(row.md5, PRIDE_MD5);
  });

  test('files join per book: one finish per read, the settings’ status and rating, the statistics’ times', async () => {
    const { files, bundle } = await readUploads('koreader', [
      { originalname: 'statistics.sqlite3', buffer: statsDb },
      { originalname: 'Books.zip', buffer: sidecarZip() }
    ]);
    assert.deepEqual(files.map((f) => [f.kind, f.rows]), [['statistics', 4], ['sidecars', 2]]);
    const pride = bundle.titles.find((t) => t.title === 'Pride and Prejudice');
    assert.equal(pride.koreaderMd5, PRIDE_MD5);
    assert.deepEqual(pride.finishes, ['2026-11-30'], 'the day it was marked finished and the day the end was reached are one read');
    assert.deepEqual([pride.status, pride.rating, pride.progress, pride.mediaType], ['read', 4, null, 'book']);
    assert.equal(pride.highlights.length, 2);
    const moby = bundle.titles.find((t) => t.title === 'Moby-Dick');
    assert.deepEqual([moby.status, moby.finishes], ['read', ['2025-03-14']]);
    const birds = bundle.titles.find((t) => t.title === 'Field Guide to Birds');
    assert.deepEqual(birds.progress, { percent: 25, seconds: null, page: 40, updatedAt: null });
    assert.equal(birds.path, '/sdcard/Books/Field Guide to Birds.pdf');
    assert.equal(bundle.titles.find((t) => t.title === 'Peeked Book').status, null);

    // Reading time is the statistics' own, kept per hour for the reading stats.
    const raw = await koreader.toBundle([{ name: 's', ...await koreader.readFile('s', statsDb) }, { name: 's2', ...await koreader.readFile('s2', statsDb) }]);
    assert.deepEqual(raw.titles.find((t) => t.title === 'Pride and Prejudice').readingTime, [{ hour: '2026-11-30 20:00:00', seconds: 1200, pages: 10 }], 'the same database twice counts once');
  });

  test('book settings put on hold keep the statistics from making it a read', async () => {
    const held = Buffer.from(EPUB_LUA.toString('utf8').replace('"complete"', '"abandoned"'));
    const { bundle } = await readUploads('koreader', [{ originalname: 's.sqlite3', buffer: statsDb }, { originalname: 'p.lua', buffer: held }]);
    const pride = bundle.titles.find((t) => t.title === 'Pride and Prejudice');
    assert.deepEqual([pride.status, pride.finishes], [null, []]);
  });

  test('anything else is P511 naming the file, and too much is P512', async () => {
    const empty = new AdmZip();
    empty.addFile('Books/a.epub', Buffer.from('x'));
    const other = path.join(scratch, 'other.sqlite3');
    const db = await open({ filename: other, driver: sqlite3.Database });
    await db.exec('CREATE TABLE notes (id integer, body text)');
    await db.close();
    for (const [name, buffer] of [['notes.txt', Buffer.from('hello')], ['books.zip', empty.toBuffer()], ['other.sqlite3', fs.readFileSync(other)],
      ['settings.lua', Buffer.from('return { font_size = 22 }')], ['broken.lua', Buffer.from('return { ["a"] = ')]]) {
      await assert.rejects(koreader.readFile(name, buffer), isCode('P511', name), name);
    }
    await assert.rejects(koreader.readFile('statistics.sqlite3', statsDb, { maxRows: 5 }), isCode('P512'));
    await assert.rejects(koreader.readFile('m.lua', EPUB_LUA, { maxRows: 2 }), isCode('P512'));
  });
});

describe('reading Readwise exports', () => {
  test('one highlight per row, with notes, colours and times; dot-tags aren’t notes', () => {
    const { kind, rows } = readwise.readFile('readwise-data.csv', READWISE_CSV);
    assert.equal(kind, 'highlights');
    assert.equal(rows.length, 5);
    assert.deepEqual(rows[0], { title: 'Pride and Prejudice', author: 'Jane Austen', text: OPENING, note: 'The famous opening.', color: 'yellow', chapter: null, createdAt: '2026-06-01T10:00:00.000Z' });
    assert.equal(rows[2].note, null);
    assert.equal(rows[2].createdAt, '2026-06-02T09:30:12.123Z');
    assert.equal(rows[3].note, 'A "famous" line,\nover two lines.');
    assert.equal(rows[3].color, 'pink', 'purple is the reader’s pink');
  });

  test('Readwise’s import layout works too', () => {
    const { rows } = readwise.readFile('mine.csv', Buffer.from('Highlight,Title,Author,Note,Location,Date\n"Call me Ishmael.",Moby-Dick,Herman Melville,,1,2025-01-01 10:00:00\n'));
    assert.deepEqual([rows[0].title, rows[0].author, rows[0].text], ['Moby-Dick', 'Herman Melville', 'Call me Ishmael.']);
  });

  test('the same passage twice is one highlight, per book', async () => {
    const { bundle } = await readUploads('readwise', [{ originalname: 'readwise-data.csv', buffer: READWISE_CSV }]);
    assert.deepEqual(bundle.titles.map((t) => [t.title, t.highlights.length]), [['Pride and Prejudice', 2], ['Moby-Dick', 1], ['An Article Not In Any Library', 1]]);
  });

  test('anything else is P511, too many rows P512', () => {
    for (const [name, text] of [['notes.csv', 'Title,Author\nA,B\n'], ['x.csv', ''], ['k.csv', 'book,text\nA,b\n']]) {
      assert.throws(() => readwise.readFile(name, Buffer.from(text)), isCode('P511', name), name);
    }
    assert.throws(() => readwise.readFile('r.csv', READWISE_CSV, { maxRows: 2 }), isCode('P512'));
  });
});

describe('importing from KOReader and Readwise', () => {
  let server;
  let token;
  let ids;
  let dir;

  const plan = async (source, files) => {
    const form = new FormData();
    form.append('source', source);
    for (const [name, buffer] of files) form.append('files', new Blob([buffer]), name);
    const res = await fetch(`${server.baseUrl}/api/import/plan`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const apply = (runId) => call(server.baseUrl, token, 'POST', `/import/runs/${runId}/apply`, {});
  const KOREADER = () => [['statistics.sqlite3', statsDb], ['Books.zip', sidecarZip()]];

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-ko-'));
    writeEpub(path.join(dir, 'pride.epub'), prideChapters);
    writeEpub(path.join(dir, 'moby.epub'), ['<h1>Loomings</h1><p>Call me Ishmael. Some years ago, never mind how long precisely.</p>']);
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        { key: 'pride', title: 'Pride and Prejudice', author: 'Austen, Jane', koreader_hash: PRIDE_MD5, path: path.join(dir, 'pride.epub') },
        { key: 'moby', title: 'Moby-Dick', author: 'Herman Melville', path: path.join(dir, 'moby.epub') },
        { key: 'left', title: 'The Left Hand of Darkness', author: 'Le Guin, Ursula K.' },
        { key: 'birds', title: 'Birds of the Field', author: 'Someone Else', format: 'pdf', total_pages: 160, path: '/media/books/Books/Field Guide to Birds.pdf' }
      ]
    }));
  });

  after(async () => {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('the KOReader preview counts each kind and changes nothing', async () => {
    const res = await plan('koreader', KOREADER());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { counts } = res.body;
    assert.deepEqual(counts.finished, { add: 2, already: 0, kept: 0, missing: 0 }, 'Pride and Prejudice by its hash, Moby-Dick by its title');
    assert.deepEqual(counts.reads, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.progress, { add: 2, already: 0, kept: 0, missing: 1 }, 'the field guide by its file name, The Left Hand of Darkness; the peeked book isn’t here');
    assert.deepEqual(counts.ratings, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.highlights, { add: 2, already: 0, kept: 0, missing: 2 }, 'both placed by their xpointers; a PDF’s can’t be');
    assert.deepEqual(counts.bookmarks, { add: 1, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(counts.readingTime, { add: 3, already: 0, kept: 0, missing: 1 }, 'counted per book');
    assert.deepEqual(res.body.unmatched.map((u) => u.title), ['Peeked Book']);
    const db = await openDb(server.dataDir);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM highlights')).n, 0);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM user_progress')).n, 0);
    await db.close();
  });

  test('applying writes it as the readers keep it, once', async () => {
    const before = await openDb(server.dataDir);
    // Time this server measured itself in an hour KOReader also has.
    await before.run(`INSERT INTO play_hours (user_id, item_id, hour, media_type, seconds, pages, estimated)
      SELECT id, ?, '2025-03-13 18:00:00', 'book', 300, 2, 0 FROM users LIMIT 1`, [ids.moby]);
    await before.close();
    const preview = await plan('koreader', KOREADER());
    const done = await apply(preview.body.runId);
    assert.equal(done.status, 200, JSON.stringify(done.body));

    const db = await openDb(server.dataDir);
    const progress = Object.fromEntries((await db.all('SELECT item_id, is_finished, progress_percent, current_page FROM user_progress')).map((r) => [r.item_id, r]));
    assert.equal(progress[ids.pride].is_finished, 1);
    assert.equal(progress[ids.moby].is_finished, 1);
    assert.deepEqual([progress[ids.birds].current_page, progress[ids.birds].progress_percent], [40, 25]);
    assert.equal(progress[ids.left].progress_percent, 25);
    assert.deepEqual(await db.all('SELECT finished_at FROM play_finishes WHERE item_id = ?', [ids.moby]), [{ finished_at: '2025-03-14 12:00:00' }]);
    const highlights = await db.all('SELECT cfi_range, color, note FROM highlights WHERE item_id = ? ORDER BY progress', [ids.pride]);
    assert.deepEqual(highlights, [
      { cfi_range: 'epubcfi(/6/8!/4/2/2,/1:0,/1:117)', color: 'yellow', note: null },
      { cfi_range: 'epubcfi(/6/10!/4/6,/1:0,/1:10)', color: 'pink', note: 'He "waited" first.\nThen the others.' }
    ], 'the first “Repeat me.”, where KOReader’s pointer says');
    assert.deepEqual(await db.all('SELECT position, title FROM bookmarks WHERE item_id = ?', [ids.birds]), [{ position: 14, title: 'Plates' }]);
    assert.equal((await db.get('SELECT rating FROM user_ratings WHERE item_id = ?', [ids.pride])).rating, 4);
    assert.deepEqual(await db.all('SELECT hour, seconds, pages, estimated FROM play_hours WHERE item_id = ? ORDER BY hour', [ids.pride]),
      [{ hour: '2026-11-30 20:00:00', seconds: 1200, pages: 10, estimated: 0 }]);
    assert.deepEqual(await db.all('SELECT hour, seconds, pages FROM play_hours WHERE item_id = ? ORDER BY hour', [ids.moby]), [
      { hour: '2025-03-13 18:00:00', seconds: 300, pages: 2 },
      { hour: '2025-03-14 19:00:00', seconds: 90, pages: 1 }
    ], 'an hour this server measured stays as it was');
    await db.close();

    const again = await plan('koreader', KOREADER());
    for (const [kind, c] of Object.entries(again.body.counts)) assert.equal(c.add, 0, kind);
  });

  test('Readwise highlights land on the same books, and one already there isn’t added twice', async () => {
    const res = await plan('readwise', [['readwise-data.csv', READWISE_CSV]]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.counts.highlights, { add: 2, already: 1, kept: 0, missing: 1 }, 'Mr. Bennet’s line and Ishmael; the opening came from KOReader; the article isn’t here');
    assert.deepEqual(res.body.unmatched.map((u) => u.title), ['An Article Not In Any Library']);
    const done = await apply(res.body.runId);
    assert.equal(done.body.counts.highlights.add, 2);
    const again = await plan('readwise', [['readwise-data.csv', READWISE_CSV]]);
    assert.equal(again.body.counts.highlights.add, 0);
  });
});
