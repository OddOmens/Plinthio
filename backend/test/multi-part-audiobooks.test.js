import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { startTestServer, setupAdmin, authed } from './helpers/server.js';

// Parts are made with ffmpeg and joined with it, so the scan tests skip without it.
const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
})();

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-parts-'));
process.env.DATA_DIR = dataDir;
process.env.JWT_SECRET = 'test-secret';

const { getDb } = await import('../src/config/database.js');
const { scanLibrary } = await import('../src/services/scanner.js');
const { partStem, looksLikeParts, joinedFileFor } = await import('../src/services/joinedAudio.js');
const { probeChapters } = await import('../src/services/chapters.js');

let mediaRoot;

function makePart(relPath, { album, title, track, seconds = 2 }) {
  const full = path.join(mediaRoot, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tags = [];
  if (album) tags.push('-metadata', `album=${album}`);
  if (title) tags.push('-metadata', `title=${title}`);
  if (track) tags.push('-metadata', `track=${track}`);
  tags.push('-metadata', 'artist=Test Author');
  execFileSync('ffmpeg', [
    '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
    '-ar', '22050', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '32k', ...tags, full
  ]);
  return full;
}

async function addLibrary(id, dir) {
  const db = await getDb();
  await db.run('INSERT OR REPLACE INTO libraries (id, name, path, type) VALUES (?, ?, ?, ?)', [id, id, dir, 'audiobooks']);
}

const visible = async (libraryId) => (await getDb()).all(
  'SELECT * FROM items WHERE library_id = ? AND missing_since IS NULL ORDER BY title', [libraryId]);

describe('telling parts of one book from separate books', () => {
  test('part numbers and words are ignored', () => {
    assert.equal(partStem('Quiet-Part01.mp3'), partStem('Quiet-Part09.mp3'));
    assert.equal(partStem('Quiet - Part 1'), partStem('Quiet - Part 12'));
    assert.equal(partStem('Book CD1 Track 03'), partStem('Book CD2 Track 11'));
    assert.notEqual(partStem('The Blade Itself'), partStem('Before They Are Hanged'));
  });

  test('same titles once numbers are gone make one book; different titles stay apart', () => {
    assert.equal(looksLikeParts([
      { path: '/a/x-1.mp3', title: 'Quiet - Part 1' },
      { path: '/a/x-2.mp3', title: 'Quiet - Part 2' }
    ]), true);
    // Untagged, but the file names match.
    assert.equal(looksLikeParts([
      { path: '/a/Game Untold-Part01.mp3', title: 'Unknown Book-Part01' },
      { path: '/a/Game Untold-Part02.mp3', title: 'Unknown Book-Part02' }
    ]), true);
    // A series folder: each file is its own book.
    assert.equal(looksLikeParts([
      { path: '/a/01 The Blade Itself.m4b', title: 'The Blade Itself' },
      { path: '/a/02 Before They Are Hanged.m4b', title: 'Before They Are Hanged' }
    ]), false);
    assert.equal(looksLikeParts([{ path: '/a/only.mp3', title: 'Only' }]), false);
  });
});

describe('scanning an audiobook in parts', { skip: !hasFfmpeg && 'needs ffmpeg' }, () => {
  before(() => {
    mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-parts-media-'));
  });

  after(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(mediaRoot, { recursive: true, force: true });
  });

  test('parts become one title with a chapter per part', async () => {
    const dir = path.join(mediaRoot, 'Books');
    for (let i = 1; i <= 3; i++) {
      makePart(`Books/Author/Quiet/Quiet-Part0${i}.mp3`, { album: 'Quiet', title: `Quiet - Part ${i}`, track: i });
    }
    // A single-file book next door is untouched.
    makePart('Books/Author/Other Book/Other Book.mp3', { album: 'Other Book', title: 'Other Book' });
    await addLibrary('lib-parts', dir);

    const db = await getDb();
    // Rows from before parts were understood: one per part.
    await db.run(`INSERT INTO items (id, library_id, title, path, media_type, file_size, format)
                  VALUES ('oldpart2', 'lib-parts', 'Quiet - Part 2', ?, 'audiobook', 1, 'mp3')`,
    [path.join(dir, 'Author/Quiet/Quiet-Part02.mp3')]);

    await scanLibrary('lib-parts');
    const items = await visible('lib-parts');
    assert.deepEqual(items.map((i) => i.title), ['Other Book', 'Quiet']);

    const book = items.find((i) => i.title === 'Quiet');
    assert.equal(book.series, null);
    assert.ok(Math.abs(book.duration - 6) < 0.5, `duration ${book.duration}`);
    assert.equal(book.format, 'mp3');
    assert.equal(JSON.parse(book.audio_parts).parts, 3);
    const joined = joinedFileFor(book);
    assert.ok(joined.startsWith(path.join(dataDir, 'joined')));
    assert.ok(fs.existsSync(joined));

    const chapters = await probeChapters(joined);
    assert.deepEqual(chapters.map((c) => c.title), ['Quiet - Part 1', 'Quiet - Part 2', 'Quiet - Part 3']);

    const other = items.find((i) => i.title === 'Other Book');
    assert.equal(other.audio_parts, null);

    // The old per-part row is hidden, not deleted, like any title whose file is gone.
    const old = await db.get("SELECT missing_since FROM items WHERE id = 'oldpart2'");
    assert.ok(old.missing_since);
  });

  test('a rescan keeps the joined copy; a new part rebuilds it under the same title', async () => {
    const db = await getDb();
    const before = (await visible('lib-parts')).find((i) => i.title === 'Quiet');
    const joined = joinedFileFor(before);
    const builtAt = fs.statSync(joined).mtimeMs;

    await scanLibrary('lib-parts');
    assert.equal(fs.statSync(joinedFileFor((await visible('lib-parts')).find((i) => i.title === 'Quiet'))).mtimeMs, builtAt);

    makePart('Books/Author/Quiet/Quiet-Part04.mp3', { album: 'Quiet', title: 'Quiet - Part 4', track: 4 });
    await scanLibrary('lib-parts');
    const after = await db.get("SELECT * FROM items WHERE library_id = 'lib-parts' AND title = 'Quiet' AND missing_since IS NULL");
    assert.equal(after.id, before.id);
    assert.equal(JSON.parse(after.audio_parts).parts, 4);
    assert.ok(Math.abs(after.duration - 8) < 0.5, `duration ${after.duration}`);
    assert.equal((await probeChapters(joinedFileFor(after))).length, 4);
  });

  test('books of a series in one folder stay separate', async () => {
    const dir = path.join(mediaRoot, 'Series');
    makePart('Series/Author/01 First Book.mp3', { album: 'The Series', title: 'First Book', track: 1 });
    makePart('Series/Author/02 Second Book.mp3', { album: 'The Series', title: 'Second Book', track: 2 });
    await addLibrary('lib-series', dir);
    await scanLibrary('lib-series');
    const items = await visible('lib-series');
    assert.deepEqual(items.map((i) => i.title), ['First Book', 'Second Book']);
    assert.ok(items.every((i) => i.audio_parts === null && i.series === 'The Series'));
  });
});

describe('playing an audiobook in parts', { skip: !hasFfmpeg && 'needs ffmpeg' }, () => {
  let server;
  let admin;
  let root;

  before(async () => {
    server = await startTestServer();
    admin = await setupAdmin(server.baseUrl);
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-parts-http-')));
  });

  after(async () => {
    await server?.stop();
    if (root) fs.rmSync(root, { recursive: true, force: true });
  });

  test('the stream is the joined copy and the chapters are its parts', async () => {
    mediaRoot = root;
    for (let i = 1; i <= 3; i++) {
      makePart(`Audiobooks/Quiet/Quiet-Part0${i}.mp3`, { album: 'Quiet', title: `Quiet - Part ${i}`, track: i });
    }
    const api = (url, init = {}) => fetch(`${server.baseUrl}/api${url}`, { ...init, headers: { ...authed(admin.token), ...(init.headers || {}) } });
    const created = await (await api('/libraries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Audiobooks', path: path.join(root, 'Audiobooks'), type: 'audiobooks' })
    })).json();
    for (let i = 0; i < 100; i++) {
      const r = await (await api(`/libraries/${created.library.id}/scan`, { method: 'POST' })).json();
      if (r.status !== 'busy') break;
      await new Promise((res) => setTimeout(res, 100));
    }

    const conn = await open({ filename: path.join(server.dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
    const rows = await conn.all('SELECT * FROM items WHERE missing_since IS NULL');
    await conn.close();
    assert.equal(rows.length, 1);
    const [book] = rows;
    const joined = path.join(server.dataDir, 'joined', JSON.parse(book.audio_parts).file);

    const whole = await api(`/media/stream/${book.id}`);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get('content-type'), 'audio/mpeg');
    assert.equal(Number(whole.headers.get('content-length')), fs.statSync(joined).size);
    await whole.arrayBuffer();

    const ranged = await api(`/media/stream/${book.id}`, { headers: { range: 'bytes=0-99' } });
    assert.equal(ranged.status, 206);
    assert.equal((await ranged.arrayBuffer()).byteLength, 100);

    const { chapters } = await (await api(`/items/${book.id}/chapters`)).json();
    assert.deepEqual(chapters.map((c) => c.title), ['Quiet - Part 1', 'Quiet - Part 2', 'Quiet - Part 3']);

    // A joined copy that's gone (data folder cleared) is a missing file, never the first part alone.
    fs.unlinkSync(joined);
    assert.equal((await api(`/media/stream/${book.id}`)).status, 404);
  });
});
