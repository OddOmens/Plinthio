import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import { startTestServer, setupAdmin } from './helpers/server.js';
import { insertRows, call, openDb } from './helpers/rows.js';
import { readFile, highlightColor } from '../src/services/import/sources/bookorbit.js';
import { readUploads } from '../src/services/import/index.js';
import { openEpub, placeHighlight, parseCfi } from '../src/services/import/epubLocate.js';

// Fixtures follow BookOrbit's documented export formats; none of it is anyone's real data.

// Highlights CSV: CRLF between rows, bare line breaks inside quoted fields, no BOM, no final newline.
const HIGHLIGHTS_CSV = [
  'book,chapter,text,note,color,style,origin,page,cfi,xpointer,highlightedAt,createdAt,author,isbn',
  'Pride and Prejudice,Chapter 1,"It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.",The famous opening.,#FACC15,highlight,web,,"epubcfi(/6/8!/4/2/2,/1:0,/1:117)",,2026-06-01T10:00:00.000Z,2026-06-01T10:00:00.000Z,Jane Austen,9780141439518',
  '"Moby-Dick; or, The Whale",Loomings,"Call me Ishmael.\nSome years ago, never mind how long precisely,","Read on the ""Kobo"" first.",#F87171,underline,koreader,3,,/body/DocFragment[2]/body/p[1]/text().0,2026-01-15T16:30:00.000Z,2026-09-06T17:10:19.332Z,Herman Melville,',
  '"Little Nemo in Slumberland, Vol. 1",,,The splash page.,#FACC15,highlight,web,7,,,2026-07-04T08:12:45.120Z,2026-07-04T08:12:45.120Z,Winsor McCay,'
].join('\r\n');

const HIGHLIGHTS_JSON = JSON.stringify([
  {
    id: 101, bookId: 20, bookTitle: 'Pride and Prejudice', author: 'Jane Austen', chapterTitle: 'Chapter 1',
    text: 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.',
    note: 'The famous opening.', color: '#FACC15', style: 'highlight', origin: 'web', page: null,
    cfi: 'epubcfi(/6/8!/4/2/2,/1:0,/1:117)', xpointer: null, highlightedAt: '2026-06-01T10:00:00.000Z', createdAt: '2026-06-01T10:00:00.000Z', isbn: '9780141439518'
  },
  {
    id: 102, bookId: 20, bookTitle: 'Pride and Prejudice', author: 'Jane Austen', chapterTitle: 'Chapter 2',
    text: 'Mr. Bennet was among the earliest of those who waited on Mr. Bingley.', note: null, color: '#38BDF8', style: 'highlight', origin: 'web', page: null,
    cfi: null, xpointer: null, highlightedAt: '2026-06-02T10:00:00.000Z', createdAt: '2026-06-02T10:00:00.000Z', isbn: '9780141439518'
  }
], null, 2);

const HIGHLIGHTS_MD = `# Annotations

## Pride and Prejudice

*by Jane Austen*

### Chapter 1

> It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.

Note: The famous opening.

<sub>highlight, #FACC15, web, 2026-06-01</sub>

## Little Nemo in Slumberland, Vol\\. 1

*by Winsor McCay*

Page 7

Note: The splash page.

<sub>highlight, #FACC15, web, 2026-07-04</sub>`;

const LEGACY_JSON = JSON.stringify({ bookTitle: 'Pride and Prejudice', exportedAt: '2025-01-01T00:00:00Z', totalHighlights: 1, highlights: [{ text: 'Mr. Bennet was among the earliest', note: 'old', color: 'yellow', chapter: 'Chapter 2' }] });

const META_HEADER = 'bookId,libraryId,libraryName,status,title,subtitle,authors,seriesName,seriesIndex,publishedDate,publishedYear,language,publisher,pageCount,isbn13,hardcoverId,hardcoverEditionId,genres,tags,narrators,metadataScore,hasCover,hasMetadataLocks,lockedFields,addedAt,updatedAt,fileCount,primaryFormat,formats,totalFileSizeBytes,rating,readProgress,readStatus,readStartedAt,readFinishedAt,readUpdatedAt';
// Export Metadata: a BOM-only first line, # comment lines, then LF rows.
const metadataCsv = (viewType, rows) => ['﻿', '# schemaVersion=1', '# exportedAt=2026-12-24T09:00:00.000Z', `# viewType=${viewType}`, '# scope=all-matching', `# rowCount=${rows.length}`, META_HEADER, ...rows].join('\n');
const META_ROWS = [
  '20,1,Books,present,Pride and Prejudice,,Jane Austen,,,2003-01-30,2003,en,Penguin,432,9780141439518,,,Classics,,,92,true,false,,2026-05-30T09:00:00.000Z,2026-11-30T21:04:11.000Z,1,epub,epub,612344,5,100,read,2026-11-02T19:12:00.000Z,2026-11-30T21:04:00.000Z,2026-11-30T21:04:00.000Z',
  '31,2,Audiobooks,present,"Moby-Dick; or, The Whale",,Herman Melville,,,2010,2010,en,,,,,,Classics,,Frank Muller,71,true,false,,2026-04-11T12:00:00.000Z,,24,m4b,m4b; epub,845211006,,41.7,abandoned,2026-09-20T07:30:00.000Z,,2026-10-12T22:15:40.000Z',
  '57,1,Books,present,The Left Hand of Darkness,,Ursula K. Le Guin,Hainish Cycle,4,1969-03-01,1969,en,Ace,304,9780441478125,,,Science Fiction,,,88,true,true,,2026-12-10T15:42:00.000Z,2026-12-10T15:42:00.000Z,1,epub,epub,402113,4,12.5,reading,2026-12-20T20:00:00.000Z,,2026-12-23T22:41:09.000Z',
  '64,1,Books,present,Piranesi,,Susanna Clarke,,,2020,2020,en,,272,,,,,,,80,true,false,,2026-12-01T10:00:00.000Z,,1,epub,epub,1000,,,want_to_read,,,',
  '65,2,Audiobooks,present,Not On This Server,,Nobody Known,,,2020,2020,en,,,,,,,,,50,true,false,,2026-12-01T10:00:00.000Z,,1,m4b,m4b,1000,,,want_to_read,,,'
];
const META_JSON = JSON.stringify({ schemaVersion: 1, items: [{ bookId: 57, title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'], isbn13: '9780441478125', primaryFormat: 'epub', rating: null, readProgress: 12.5, readStatus: 'reading', readUpdatedAt: '2026-12-23T22:41:09.000Z' }], meta: { viewType: 'library' } });

// Reading history: LF, trailing newline, one row per read.
const HISTORY_CSV = `finished_on,started_on,title,authors,read_number,outcome,format,pages,minutes_read,sessions,rating,where,highlights,journal_entries,book_id,removed_from_library
2026-11-30,2026-11-02,Pride and Prejudice,Jane Austen,2,completed,epub,432,611,23,4.5,BookOrbit; KOReader,17,2,20,
2025-03-14,2025-03-01,Pride and Prejudice,Jane Austen,1,completed,epub,432,500,20,4,BookOrbit,0,0,20,
2026-10-12,2026-09-20,"Moby-Dick; or, The Whale",Herman Melville,,abandoned,m4b,,380,11,,iOS app,0,0,31,
2026-08-03,2026-08-01,Meditations,Marcus Aurelius; Gregory Hays,1,completed,epub,254,190,5,5,Kobo,4,0,,yes
`;
const HISTORY_JSON = JSON.stringify([{ id: 812, bookId: 20, title: 'Pride and Prejudice', authors: ['Jane Austen'], format: 'epub', startedOn: '2026-11-02', endedOn: '2026-11-30', outcome: 'completed', readNumber: 2, rating: 5, ratingExact: 4.5 }]);

const file = (name, text) => ({ originalname: name, buffer: Buffer.from(text, 'utf8') });

// An EPUB built like the reader opens one: container → OPF → spine.
function writeEpub(target, chapters, { spineIds = [] } = {}) {
  const zip = new AdmZip();
  zip.addFile('mimetype', Buffer.from('application/epub+zip'));
  zip.addFile('META-INF/container.xml', Buffer.from('<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'));
  const items = chapters.map((_, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  const refs = chapters.map((_, i) => `<itemref idref="c${i + 1}"${spineIds[i] ? ` id="${spineIds[i]}"` : ''}/>`).join('');
  zip.addFile('OEBPS/content.opf', Buffer.from(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata/><manifest>${items}</manifest><spine>${refs}</spine></package>`));
  chapters.forEach((body, i) => zip.addFile(`OEBPS/ch${i + 1}.xhtml`, Buffer.from(`<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter ${i + 1}</title></head>\r\n<body>${body}</body></html>`)));
  zip.writeZip(target);
}

const OPENING = 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.';
const prideChapters = [
  '<h1>Title page</h1>',
  '<h1>Contents</h1>',
  '<h1>Preface</h1><p>A short preface.</p>',
  `<div><p>${OPENING} However little known the feelings or views of such a man may be.</p></div>`,
  '<h1>Chapter 2</h1><p><b>Mr.</b> Bennet was among the earliest of those who waited on Mr. Bingley.</p><p>Repeat me. Repeat me.</p>'
];

describe('reading BookOrbit exports', () => {
  test('highlights CSV with quoted line breaks, JSON, Markdown and the older per-book JSON', () => {
    const csv = readFile('library-annotations-2026-12-24.csv', Buffer.from(HIGHLIGHTS_CSV));
    assert.equal(csv.kind, 'highlights');
    assert.equal(csv.rows.length, 3);
    assert.equal(csv.rows[1].text, 'Call me Ishmael.\nSome years ago, never mind how long precisely,');
    assert.equal(csv.rows[1].note, 'Read on the "Kobo" first.');
    assert.equal(csv.rows[1].xpointer, '/body/DocFragment[2]/body/p[1]/text().0');
    assert.deepEqual({ ...csv.rows[0], text: undefined }, {
      bookId: null, title: 'Pride and Prejudice', author: 'Jane Austen', isbn: '9780141439518', chapter: 'Chapter 1', text: undefined,
      note: 'The famous opening.', color: 'yellow', cfi: 'epubcfi(/6/8!/4/2/2,/1:0,/1:117)', xpointer: null, createdAt: '2026-06-01T10:00:00.000Z'
    });

    const json = readFile('book-20-annotations-2026-12-24.json', Buffer.from(HIGHLIGHTS_JSON));
    assert.equal(json.kind, 'highlights');
    assert.equal(json.rows[0].bookId, '20');
    assert.equal(json.rows[1].color, 'blue');

    const md = readFile('library-annotations-2026-12-24.md', Buffer.from(HIGHLIGHTS_MD));
    assert.equal(md.rows.length, 2);
    assert.equal(md.rows[0].text, OPENING);
    assert.equal(md.rows[0].chapter, 'Chapter 1');
    assert.equal(md.rows[0].createdAt, '2026-06-01T12:00:00.000Z');
    assert.equal(md.rows[1].title, 'Little Nemo in Slumberland, Vol. 1');
    assert.equal(md.rows[1].text, null, 'a page note has no text');

    const legacy = readFile('highlights.json', Buffer.from(LEGACY_JSON));
    assert.equal(legacy.rows[0].title, 'Pride and Prejudice');
    assert.equal(legacy.rows[0].chapter, 'Chapter 2');
  });

  test('book details (CSV with its BOM line and comments, and JSON) and the reading history', () => {
    const csv = readFile('bookorbit-library-all-matching-2026-12-24.csv', Buffer.from(metadataCsv('library', META_ROWS)));
    assert.equal(csv.kind, 'books');
    assert.equal(csv.meta.viewType, 'library');
    assert.deepEqual(csv.rows[0], {
      bookId: '20', title: 'Pride and Prejudice', author: 'Jane Austen', isbn: '9780141439518', format: 'epub', status: 'read',
      rating: 5, progress: 100, finishedAt: '2026-11-30T21:04:00.000Z', updatedAt: '2026-11-30T21:04:00.000Z'
    });
    assert.equal(csv.rows[1].status, null, 'abandoned is left alone');
    assert.equal(csv.rows[3].status, 'want');
    assert.equal(readFile('x.json', Buffer.from(META_JSON)).rows[0].status, 'reading');

    const history = readFile('reading-history-2026.csv', Buffer.from(HISTORY_CSV));
    assert.equal(history.kind, 'history');
    assert.equal(history.rows[3].author, 'Marcus Aurelius, Gregory Hays');
    const historyJson = readFile('reading-history-2026.json', Buffer.from(HISTORY_JSON));
    assert.deepEqual(historyJson.rows[0], { bookId: '20', title: 'Pride and Prejudice', author: 'Jane Austen', format: 'epub', outcome: 'completed', finishedOn: '2026-11-30', rating: 4.5 });
  });

  test('files join per book: finishes from the history, half stars from the latest read', async () => {
    const { files, bundle } = await readUploads('bookorbit', [
      file('library-annotations.csv', HIGHLIGHTS_CSV),
      file('bookorbit-library-all-matching.csv', metadataCsv('library', META_ROWS)),
      file('reading-history-all.csv', HISTORY_CSV)
    ]);
    assert.deepEqual(files.map((f) => f.kind), ['highlights', 'books', 'history']);
    const pride = bundle.titles.find((t) => t.title === 'Pride and Prejudice');
    // The details' finish (a UTC time) is the history's latest read, not a third one.
    assert.deepEqual(pride.finishes, ['2025-03-14', '2026-11-30']);
    assert.equal(pride.rating, 4.5);
    assert.equal(pride.highlights.length, 1, 'the CSV highlight joined the book by ISBN');
    assert.equal(bundle.titles.find((t) => t.title === 'The Left Hand of Darkness').progress.percent, 12.5);
    assert.equal(bundle.titles.find((t) => t.title === 'Not On This Server').mediaType, 'audiobook');
  });

  test('a collection page export becomes a library, named after the file when it was renamed', async () => {
    const named = (await readUploads('bookorbit', [file('Favourites.csv', metadataCsv('collection', META_ROWS.slice(0, 1)))])).bundle;
    assert.deepEqual(named.libraries, [{ key: 'library-1', name: 'Favourites', file: 'Favourites.csv' }]);
    assert.deepEqual(named.titles[0].libraries, ['library-1']);
    const unnamed = (await readUploads('bookorbit', [file('bookorbit-collection-all-matching-2026-12-24.csv', metadataCsv('collection', META_ROWS.slice(0, 1)))])).bundle;
    assert.equal(unnamed.libraries[0].name, null);
  });

  test('rows without the book id join a large library quickly', async () => {
    const n = 3000;
    const books = metadataCsv('library', Array.from({ length: n }, (_, i) => `${i + 1},1,Books,present,Book Number ${i},,Author ${i},,,,,,,,,,,,,,,,,,,,1,epub,epub,1,,,read,,,`));
    const history = `finished_on,started_on,title,authors,outcome,format,rating\n${Array.from({ length: n }, (_, i) => `2025-01-02,,Book Number ${i},Author ${i},completed,epub,`).join('\n')}\n`;
    const started = Date.now();
    const { bundle } = await readUploads('bookorbit', [file('books.csv', books), file('history.csv', history)]);
    assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
    assert.equal(bundle.titles.length, n, 'each history row joined its book');
    assert.deepEqual(bundle.titles[5].finishes, ['2025-01-02']);
  });

  test('a file that would take too much to read stops early with P512', () => {
    const tooLarge = (e) => e.plinthioCode === 'P512';
    const wide = `${Array.from({ length: 20000 }, (_, i) => `c${i}`).join(',')},title,text\n${'x\n'.repeat(1500)}`;
    assert.throws(() => readFile('wide.csv', Buffer.from(wide)), tooLarge);
    assert.throws(() => readFile('empty.json', Buffer.from(`[${Array(300000).fill('{}').join(',')}]`), { maxRows: 1000 }), tooLarge);
    const history = JSON.stringify(Array.from({ length: 20 }, () => ({ outcome: 'completed', endedOn: '2025-01-01', title: 'A' })));
    assert.throws(() => readFile('history.json', Buffer.from(history), { maxRows: 10 }), tooLarge);
    assert.throws(() => readFile('history.csv', Buffer.from(HISTORY_CSV), { maxRows: 3 }), tooLarge);
    assert.throws(() => readFile('notes.md', Buffer.from(HIGHLIGHTS_MD), { maxRows: 1 }), tooLarge);
    assert.equal(readFile('history.csv', Buffer.from(HISTORY_CSV), { maxRows: 4 }).rows.length, 4);
  });

  test('a date that isn’t on the calendar is left out', () => {
    const rows = readFile('h.csv', Buffer.from('finished_on,title,authors,outcome\n2024-13-01,A,B,completed\n2024-02-30,A,B,completed\n2024-02-29,A,B,completed\n')).rows;
    assert.deepEqual(rows.map((r) => r.finishedOn), [null, null, '2024-02-29']);
  });

  test('anything else is P511, naming the file', () => {
    for (const [name, text] of [['notes.txt', 'just some notes'], ['broken.json', '{"items": ['], ['other.csv', 'a,b\n1,2'], ['reading-history-2026.md', '# Reading history, 2026\n\n## November 2026\n']]) {
      assert.throws(() => readFile(name, Buffer.from(text)), (e) => e.plinthioCode === 'P511' && e.file === name, name);
    }
  });

  test('colours map onto the reader’s five', () => {
    assert.equal(highlightColor('#FACC15'), 'yellow');
    assert.equal(highlightColor('#22d3ee'), 'blue');
    assert.equal(highlightColor('#C084FC'), 'pink');
    assert.equal(highlightColor('#FF8800'), 'orange');
    assert.equal(highlightColor('yellow'), 'yellow');
    assert.equal(highlightColor('#10E030'), 'green', 'an unknown hex goes to the nearest');
    assert.equal(highlightColor(null), 'yellow');
  });
});

describe('placing highlights in an EPUB', () => {
  let dir;
  let book;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-epub-'));
    const target = path.join(dir, 'pride.epub');
    writeEpub(target, prideChapters, { spineIds: [null, null, null, null, 'two'] });
    book = openEpub(target);
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('writes the CFI epub.js would: text steps count text nodes only', () => {
    assert.equal(placeHighlight(book, { text: OPENING }).cfi, 'epubcfi(/6/8!/4/2/2,/1:0,/1:117)');
    // After a leading <b>, the text is /1 to epub.js (the spec would say /3).
    assert.equal(placeHighlight(book, { text: 'Bennet was among' }).cfi, 'epubcfi(/6/10[two]!/4/4,/1:1,/1:17)');
    // Across the inline element the range starts inside it.
    assert.equal(placeHighlight(book, { text: 'Mr. Bennet' }).cfi, 'epubcfi(/6/10[two]!/4/4,/2/1:0,/1:7)');
  });

  test('another app’s spec CFI is checked against the text and written again epub.js’s way', () => {
    const placed = placeHighlight(book, { text: 'Bennet was among', cfi: 'epubcfi(/6/10!/4/4,/3:1,/3:17)' });
    assert.equal(placed.cfi, 'epubcfi(/6/10[two]!/4/4,/1:1,/1:17)');
    assert.ok(placed.progress > 50 && placed.progress < 100);
    assert.deepEqual(parseCfi('epubcfi(/6/8[x,y]!/4/2/2,/1:0,/1:117)').spine, 3);
  });

  test('repeated text needs a position, a chapter name or KOReader’s pointer to place it', () => {
    assert.deepEqual(placeHighlight(book, { text: 'Repeat me.' }), { reason: 'ambiguous' });
    assert.equal(placeHighlight(book, { text: 'Repeat me.', cfi: 'epubcfi(/6/10!/4/6,/1:11,/1:21)' }).cfi, 'epubcfi(/6/10[two]!/4/6,/1:11,/1:21)');
    assert.equal(placeHighlight(book, { text: 'Repeat me.', xpointer: '/body/DocFragment[5]/body/p[2]/text().0' }).cfi, 'epubcfi(/6/10[two]!/4/6,/1:0,/1:10)');
    assert.equal(placeHighlight(book, { text: 'A short preface', chapter: 'Preface' }).cfi, 'epubcfi(/6/6!/4/4,/1:0,/1:15)');
  });

  test('text that isn’t in the book, or a page note without text, is not placed', () => {
    assert.deepEqual(placeHighlight(book, { text: 'Nowhere in this book' }), { reason: 'notFound' });
    assert.deepEqual(placeHighlight(book, { text: '' }), { reason: 'noText' });
  });
});

describe('importing from BookOrbit', () => {
  let server;
  let token;
  let readerToken;
  let ids;
  let dir;

  const plan = async (files, as = token) => {
    const form = new FormData();
    form.append('source', 'bookorbit');
    for (const [name, text] of files) form.append('files', new Blob([text]), name);
    const res = await fetch(`${server.baseUrl}/api/import/plan`, { method: 'POST', headers: { authorization: `Bearer ${as}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const apply = (runId, body = {}, as = token) => call(server.baseUrl, as, 'POST', `/import/runs/${runId}/apply`, body);
  const ALL = [
    ['library-annotations.csv', HIGHLIGHTS_CSV],
    ['book-20-annotations.json', HIGHLIGHTS_JSON],
    ['bookorbit-library-all-matching.csv', metadataCsv('library', META_ROWS)],
    ['reading-history-all.csv', HISTORY_CSV],
    ['bookorbit-collection-all-matching-2026-12-24.csv', metadataCsv('collection', META_ROWS.slice(0, 3))]
  ];

  before(async () => {
    server = await startTestServer();
    ({ token } = await setupAdmin(server.baseUrl));
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-import-'));
    writeEpub(path.join(dir, 'pride.epub'), prideChapters);
    writeEpub(path.join(dir, 'moby.epub'), ['<h1>Etymology</h1>', '<p>Call me Ishmael. Some years ago, never mind how long precisely, having little or no money in my purse.</p>']);
    ({ ids } = await insertRows(server.dataDir, {
      items: [
        { key: 'pride', title: 'Pride and Prejudice', author: 'Jane Austen', isbn: '9780141439518', path: path.join(dir, 'pride.epub') },
        { key: 'pride-audio', title: 'Pride and Prejudice', author: 'Jane Austen', media_type: 'audiobook', format: 'm4b', duration: 40000 },
        { key: 'moby', title: 'Moby-Dick; or, The Whale', author: 'Herman Melville', path: path.join(dir, 'moby.epub') },
        { key: 'moby-audio', title: 'Moby-Dick', author: 'Herman Melville', media_type: 'audiobook', format: 'm4b', duration: 80000 },
        { key: 'left', title: 'The Left Hand of Darkness', author: 'Le Guin, Ursula K.', isbn: '9780441478125' },
        { key: 'piranesi', title: 'Piranesi', author: 'Susanna Clarke', age_rating: 'Mature' }
      ]
    }));
    await call(server.baseUrl, token, 'POST', '/users', { username: 'reader', password: 'reader-password-1' });
    const login = await call(server.baseUrl, null, 'POST', '/auth/login', { username: 'reader', password: 'reader-password-1' });
    readerToken = login.body.token;
  });

  after(async () => {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('the preview counts each kind and changes nothing', async () => {
    const res = await plan(ALL);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { counts } = res.body;
    assert.deepEqual(counts.finished, { add: 1, already: 0, kept: 0, missing: 1 }, 'Pride and Prejudice; Meditations is not here');
    assert.deepEqual(counts.reads, { add: 2, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(counts.progress, { add: 1, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(counts.ratings, { add: 2, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(counts.toRead, { add: 2, already: 0, kept: 0, missing: 0 }, 'Piranesi, and the one not on the server as a title to find');
    assert.deepEqual(counts.libraries, { add: 3, already: 0, kept: 0, missing: 0 });
    // The opening (in the CSV and the JSON, added once), chapter 2's sentence placed by its
    // text, Moby-Dick by KOReader's pointer; the page note can't be placed.
    assert.deepEqual(counts.highlights, { add: 3, already: 0, kept: 0, missing: 1 });
    assert.deepEqual(res.body.unmatched.map((u) => u.title).sort(), ['Little Nemo in Slumberland, Vol. 1', 'Meditations', 'Not On This Server']);
    assert.deepEqual(res.body.libraries, [{ key: 'library-1', name: null, file: 'bookorbit-collection-all-matching-2026-12-24.csv', titles: 3 }]);

    const db = await openDb(server.dataDir);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM highlights')).n, 0);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM user_progress')).n, 0);
    assert.equal((await db.get("SELECT COUNT(*) AS n FROM collections WHERE type != 'smart'")).n, 0);
    await db.close();
  });

  test('a local rating is kept, then the import applies once and only once', async () => {
    await call(server.baseUrl, token, 'PUT', `/ratings/${ids.left}`, { rating: 3 });
    const preview = await plan(ALL);
    const done = await apply(preview.body.runId, { libraryNames: { 'library-1': 'Favourites' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.counts.highlights.add, 3);

    const pride = await call(server.baseUrl, token, 'GET', `/items/${ids.pride}`);
    assert.equal(pride.body.item.is_finished, 1);
    assert.equal(pride.body.item.user_rating, 4.5);
    const audio = await call(server.baseUrl, token, 'GET', `/items/${ids['pride-audio']}`);
    assert.ok(!audio.body.item.is_finished, 'the ebook was read, not the audiobook');
    assert.equal((await call(server.baseUrl, token, 'GET', `/items/${ids.left}`)).body.item.user_rating, 3);

    const db = await openDb(server.dataDir);
    const finishes = await db.all('SELECT finished_at, estimated FROM play_finishes WHERE item_id = ? ORDER BY finished_at', [ids.pride]);
    assert.deepEqual(finishes, [{ finished_at: '2025-03-14 12:00:00', estimated: 1 }, { finished_at: '2026-11-30 12:00:00', estimated: 1 }]);
    const left = await db.get('SELECT progress_percent, current_page, total_pages, cfi, updated_at FROM user_progress WHERE item_id = ?', [ids.left]);
    assert.deepEqual(left, { progress_percent: 12.5, current_page: 13, total_pages: 100, cfi: null, updated_at: '2026-12-23 22:41:09' });
    const highlights = await db.all('SELECT item_id, cfi_range, color, note, chapter, created_at FROM highlights ORDER BY progress');
    assert.deepEqual(highlights.find((h) => h.item_id === ids.pride && h.chapter === 'Chapter 1'), {
      item_id: ids.pride, cfi_range: 'epubcfi(/6/8!/4/2/2,/1:0,/1:117)', color: 'yellow', note: 'The famous opening.', chapter: 'Chapter 1', created_at: '2026-06-01 10:00:00'
    });
    assert.ok(highlights.some((h) => h.item_id === ids.moby && h.cfi_range === 'epubcfi(/6/4!/4/2,/1:0,/1:63)' && h.color === 'pink'));
    const lists = await db.all("SELECT id, name, type, category FROM collections WHERE type != 'smart' ORDER BY name");
    assert.deepEqual(lists.map((l) => [l.name, l.type, l.category]), [['Favourites', 'collection', null], ['Want to Listen', 'readlist', 'listen'], ['Want to Read', 'readlist', 'read']]);
    const outside = await db.get("SELECT media_type, title FROM list_external_entries WHERE collection_id = (SELECT id FROM collections WHERE name = 'Want to Listen')");
    assert.deepEqual(outside, { media_type: 'audiobook', title: 'Not On This Server' });
    await db.close();

    const again = await apply(preview.body.runId);
    assert.equal(again.status, 404);
    assert.equal(again.body.code, 'P513');
  });

  test('importing the same files again adds nothing, and a deleted highlight stays deleted', async () => {
    const db = await openDb(server.dataDir);
    await db.run("DELETE FROM highlights WHERE chapter = 'Chapter 2'");
    await db.close();
    // The collection's file now carries the library's name, so the preview can find it.
    const res = await plan([...ALL.slice(0, 4), ['Favourites.csv', ALL[4][1]]]);
    for (const [kind, c] of Object.entries(res.body.counts)) assert.equal(c.add, 0, kind);
    assert.equal(res.body.counts.highlights.already, 3);
    assert.deepEqual(res.body.counts.ratings, { add: 0, already: 1, kept: 1, missing: 1 }, 'the rating given here first is kept');
    const done = await apply(res.body.runId);
    assert.equal(Object.values(done.body.counts).reduce((s, c) => s + c.add, 0), 0);
  });

  test('newer progress on this server is never moved back', async () => {
    const db = await openDb(server.dataDir);
    // Further along here: kept, whatever the dates say.
    await db.run("UPDATE user_progress SET progress_percent = 30, updated_at = '2026-01-01 00:00:00' WHERE item_id = ?", [ids.left]);
    await db.close();
    let res = await plan([['m.json', META_JSON]]);
    assert.deepEqual(res.body.counts.progress, { add: 0, already: 0, kept: 1, missing: 0 });

    // Less far but read here more recently than in the other app: kept too.
    const db2 = await openDb(server.dataDir);
    await db2.run("UPDATE user_progress SET progress_percent = 5, updated_at = '2026-12-24 08:00:00' WHERE item_id = ?", [ids.left]);
    await db2.close();
    res = await plan([['m.json', META_JSON]]);
    assert.equal(res.body.counts.progress.kept, 1);

    // Less far and older: the other app's position wins.
    const db3 = await openDb(server.dataDir);
    await db3.run("UPDATE user_progress SET updated_at = '2026-12-01 08:00:00' WHERE item_id = ?", [ids.left]);
    await db3.close();
    res = await plan([['m.json', META_JSON]]);
    assert.equal(res.body.counts.progress.add, 1);
  });

  test('another account sees only what it may: no hidden or over-limit titles, and nothing of anyone else’s', async () => {
    const db = await openDb(server.dataDir);
    const reader = await db.get("SELECT id FROM users WHERE username = 'reader'");
    await db.run("UPDATE users SET max_age_rating = 'Teen' WHERE id = ?", [reader.id]);
    await db.run('INSERT INTO item_visibility (item_id, user_id, hidden_by) VALUES (?, ?, ?)', [ids.left, reader.id, reader.id]);
    await db.close();

    const res = await plan(ALL, readerToken);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const unmatched = res.body.unmatched.map((u) => u.title);
    assert.ok(unmatched.includes('The Left Hand of Darkness'), 'hidden from this account');
    assert.ok(unmatched.includes('Piranesi'), 'above its content limit');
    assert.equal(res.body.counts.highlights.add, 3, 'its own highlights, though the admin has the same ones');

    // Someone else's preview can't be confirmed.
    assert.equal((await apply(res.body.runId)).status, 404);
    const done = await apply(res.body.runId, {}, readerToken);
    assert.equal(done.status, 200);
    const check = await openDb(server.dataDir);
    assert.equal((await check.get('SELECT COUNT(*) AS n FROM highlights WHERE user_id = ?', [reader.id])).n, 3);
    assert.equal((await check.get('SELECT COUNT(*) AS n FROM user_progress WHERE user_id = ? AND item_id = ?', [reader.id, ids.left])).n, 0);
    assert.equal((await check.get('SELECT rating FROM user_ratings WHERE item_id = ? AND user_id != ?', [ids.left, reader.id])).rating, 3);
    await check.close();
  });

  test('a book read again here since it was finished there stays in progress', async () => {
    const db = await openDb(server.dataDir);
    const admin = await db.get("SELECT id FROM users WHERE username != 'reader' ORDER BY created_at LIMIT 1");
    await db.run(`INSERT INTO user_progress (user_id, item_id, progress_percent, is_finished, updated_at) VALUES (?, ?, 30, 0, '2026-12-20 09:00:00')
      ON CONFLICT(user_id, item_id) DO UPDATE SET progress_percent = 30, is_finished = 0, updated_at = '2026-12-20 09:00:00'`, [admin.id, ids.moby]);
    await db.close();
    const history = 'finished_on,title,authors,outcome,format\n2023-05-01,"Moby-Dick; or, The Whale",Herman Melville,completed,epub\n';
    let res = await plan([['h.csv', history]]);
    assert.deepEqual(res.body.counts.finished, { add: 0, already: 0, kept: 1, missing: 0 });
    assert.equal(res.body.counts.reads.add, 1, 'the earlier read is still added to the history');

    // Progress from before that finish: the finish wins.
    const db2 = await openDb(server.dataDir);
    await db2.run("UPDATE user_progress SET updated_at = '2023-04-01 09:00:00' WHERE user_id = ? AND item_id = ?", [admin.id, ids.moby]);
    await db2.close();
    res = await plan([['h.csv', history]]);
    assert.equal(res.body.counts.finished.add, 1);
  });

  test('a title on Want to Read and in a library counts twice, as the import adds it, and a new preview replaces the last', async () => {
    await call(server.baseUrl, token, 'POST', '/users', { username: 'lister', password: 'lister-password-1' });
    const login = await call(server.baseUrl, null, 'POST', '/auth/login', { username: 'lister', password: 'lister-password-1' });
    const files = [['Shelf.csv', metadataCsv('collection', META_ROWS.slice(3))], ['library-annotations.csv', HIGHLIGHTS_CSV]];
    const first = await plan(files, login.body.token);
    const res = await plan(files, login.body.token);
    assert.deepEqual(res.body.counts.toRead, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.deepEqual(res.body.counts.libraries, { add: 2, already: 0, kept: 0, missing: 0 });
    assert.equal(res.body.libraries[0].file, 'Shelf.csv');

    const db = await openDb(server.dataDir);
    const runs = await db.all("SELECT id, plan FROM import_runs WHERE user_id = (SELECT id FROM users WHERE username = 'lister')");
    await db.close();
    assert.deepEqual(runs.map((r) => r.id), [res.body.runId], 'only the newest preview is kept');
    assert.ok(!runs[0].plan.includes('The splash page.'), 'a highlight with no place isn’t stored with its note');
    assert.equal((await apply(first.body.runId, {}, login.body.token)).body.code, 'P513');

    const done = await apply(res.body.runId, { libraryNames: { 'library-1': 'Shelf' } }, login.body.token);
    assert.equal(done.body.counts.toRead.add, 2);
    assert.equal(done.body.counts.libraries.add, 2);
  });

  test('bad uploads get a clear code', async () => {
    const wrong = await plan([['library-annotations.csv', HIGHLIGHTS_CSV], ['notes.txt', 'hello']]);
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, 'P511');
    assert.equal(wrong.body.file, 'notes.txt');

    const big = await plan([['big.csv', 'x'.repeat(16 * 1024 * 1024 + 1)]]);
    assert.equal(big.status, 413);
    assert.equal(big.body.code, 'P512');
    const many = await plan(Array.from({ length: 7 }, (_, i) => [`h${i}.csv`, HIGHLIGHTS_CSV]));
    assert.equal(many.body.code, 'P512');

    const noSource = await call(server.baseUrl, token, 'POST', '/import/plan', {});
    assert.equal(noSource.status, 400);
    assert.equal((await apply('no-such-run')).body.code, 'P513');
  });
});
