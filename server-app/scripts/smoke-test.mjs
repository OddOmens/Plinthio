#!/usr/bin/env node
// End-to-end check of an installed Plinthio Server app, run by CI on real macOS and Windows
// machines: starts the app, sets the server up the way a person would, scans a small library
// and proves each bundled tool works through the server, then kills the app and checks the
// server went with it.
//
//   node server-app/scripts/smoke-test.mjs --app "<path to the app's executable>" --tools <bundle/tools>
//
// --tools is only used to make the test media (a video, a PDF, a .cb7) with the same bundled
// ffmpeg and 7-Zip.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
  return acc;
}, []));
const PORT = Number(args.port || 8088);
const BASE = `http://127.0.0.1:${PORT}`;
const win = process.platform === 'win32';
const exe = (n) => (win ? `${n}.exe` : n);

let failures = 0;
function ok(name) { console.log(`  ✓ ${name}`); }
function fail(name, detail) { failures++; console.log(`  ✗ ${name}: ${detail}`); }
async function check(name, fn) {
  try {
    const detail = await fn();
    ok(detail ? `${name} (${detail})` : name);
  } catch (err) {
    fail(name, err.message);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(what, fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      last = err;
    }
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${last.message}` : ''}`);
}

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

// --- test media, made with the bundled tools --------------------------------------------
function makeMedia(root) {
  const bin = path.join(args.tools, 'bin');
  const ffmpeg = path.join(bin, exe('ffmpeg'));
  const sevenZip = path.join(bin, win ? '7zr.exe' : '7zz');

  const film = path.join(root, 'movies', 'Smoke Test Film (2024)');
  fs.mkdirSync(film, { recursive: true });
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=duration=12:size=640x360:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest', path.join(film, 'Smoke Test Film (2024).mkv')]);

  const comic = path.join(root, 'comics', 'Smoke Series');
  const pages = path.join(root, 'pages');
  fs.mkdirSync(comic, { recursive: true });
  fs.mkdirSync(pages, { recursive: true });
  for (const n of [1, 2]) {
    execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=800x1200:rate=1`, '-frames:v', '1',
      path.join(pages, `00${n}.png`)]);
  }
  execFileSync(sevenZip, ['a', '-bd', '-y', path.join(comic, 'Smoke Series v01.cb7'),
    path.join(pages, '001.png'), path.join(pages, '002.png')], { stdio: 'ignore' });

  const books = path.join(root, 'books', 'Smoke Author');
  fs.mkdirSync(books, { recursive: true });
  fs.writeFileSync(path.join(books, 'Smoke Document.pdf'), tinyPdf(2));
}

// A valid two-page PDF with correct cross-reference offsets.
function tinyPdf(pageCount) {
  const objects = [];
  const kids = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(null); // pages, filled in below
  for (let i = 0; i < pageCount; i++) {
    const pageId = objects.length + 1;
    const contentId = pageId + 1;
    kids.push(`${pageId} 0 R`);
    const text = `BT /F1 36 Tf 72 700 Td (Page ${i + 1}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>`);
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageCount} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

// --- the test -----------------------------------------------------------------------------
async function api(pathname, { token, method = 'GET', body } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`${method} ${pathname}: HTTP ${res.status} ${text.slice(0, 200)}`);
  return json;
}

async function fetchBytes(url) {
  const res = await fetch(url);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok) throw new Error(`HTTP ${res.status} ${buf.toString('utf8', 0, 200)}`);
  return { buf, type: res.headers.get('content-type') || '' };
}

async function main() {
  if (!args.app || !args.tools) {
    console.error('usage: smoke-test.mjs --app <executable> --tools <bundle/tools>');
    process.exit(2);
  }
  if (await portInUse(PORT)) throw new Error(`port ${PORT} is already in use before the app started`);

  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'plinthio-smoke-'));
  console.log(`Making test media in ${media}`);
  makeMedia(media);

  console.log(`Starting ${args.app}`);
  const app = spawn(args.app, ['--background'], { stdio: 'ignore', detached: !win });
  app.on('exit', (code, signal) => console.log(`  (app exited: ${code ?? signal})`));

  await check('server answers /api/health', async () => {
    const health = await waitFor('the server to start', () => api('/api/health'), 180000);
    if (health.status !== 'healthy') throw new Error(JSON.stringify(health));
    return `version ${health.version}`;
  });

  const password = `smoke-${Math.random().toString(36).slice(2)}-pass`;
  await check('setup wizard creates the admin and libraries', async () => {
    const status = await api('/api/auth/setup-status');
    if (status.isSetup) throw new Error('server was already set up');
    const browse = await api('/api/auth/setup/browse');
    if (browse.install !== 'app') throw new Error(`install is ${browse.install}, expected app`);
    if (path.resolve(browse.mediaRoot) !== path.resolve(os.homedir())) throw new Error(`media root ${browse.mediaRoot}, expected ${os.homedir()}`);
    await api('/api/auth/setup', {
      method: 'POST',
      body: {
        username: 'smoke',
        password,
        libraries: [
          { name: 'Movies', type: 'movies', path: path.join(media, 'movies') },
          { name: 'Comics', type: 'manga', path: path.join(media, 'comics') },
          { name: 'Books', type: 'books', path: path.join(media, 'books') }
        ]
      }
    });
    return `media root ${browse.mediaRoot}`;
  });

  const session = await api('/api/auth/login', { method: 'POST', body: { username: 'smoke', password } });
  const token = session.token;
  const mediaToken = session.mediaToken;

  let items = [];
  await check('library scan finds the film, the comic and the PDF', async () => {
    items = await waitFor('the scan', async () => {
      const { items: found } = await api('/api/items?limit=50', { token });
      return found.length >= 3 && found.every((i) => i.format) ? found : null;
    }, 120000);
    return items.map((i) => `${i.title} [${i.format}]`).join(', ');
  });
  const byFormat = (f) => items.find((i) => String(i.format).toLowerCase() === f);

  await check('ffprobe: the film has its length', async () => {
    const film = byFormat('mkv');
    if (!film) throw new Error('no mkv item');
    if (!(film.duration > 10)) throw new Error(`duration ${film.duration}`);
    return `${Math.round(film.duration)} s`;
  });

  await check('ffmpeg: the film transcodes to HLS', async () => {
    const film = byFormat('mkv');
    const q = `videoCodecs=vp8&token=${encodeURIComponent(mediaToken)}`;
    const masterUrl = `${BASE}/api/media/video/${film.id}/hls/master.m3u8?${q}`;
    const master = (await fetchBytes(masterUrl)).buf.toString('utf8');
    const variantRef = master.split(/\r?\n/).find((l) => l && !l.startsWith('#'));
    if (!variantRef) throw new Error(`no variant in master playlist: ${master.slice(0, 200)}`);
    const variantUrl = new URL(variantRef, masterUrl).toString();
    const variant = await waitFor('the first segment to be listed', async () => {
      const text = (await fetchBytes(variantUrl)).buf.toString('utf8');
      return text.split(/\r?\n/).some((l) => l && !l.startsWith('#')) ? text : null;
    }, 90000);
    const lines = variant.split(/\r?\n/);
    const map = lines.find((l) => l.startsWith('#EXT-X-MAP'));
    const segRef = lines.find((l) => l && !l.startsWith('#'));
    const segUrl = new URL(segRef, variantUrl).toString();
    const seg = await waitFor('the first segment', async () => {
      try { return await fetchBytes(segUrl); } catch { return null; }
    }, 90000);
    if (seg.buf.length < 1000) throw new Error(`segment is only ${seg.buf.length} bytes`);
    return `segment ${seg.buf.length} bytes${map ? ', fMP4' : ''}`;
  });

  for (const [format, label] of [['pdf', 'poppler: the PDF'], ['cb7', '7-Zip: the .cb7 comic']]) {
    await check(`${label} has 2 pages and renders page 1`, async () => {
      const item = byFormat(format);
      if (!item) throw new Error(`no ${format} item`);
      const pages = await api(`/api/media/manga/${item.id}/pages?token=${encodeURIComponent(mediaToken)}`, { token });
      const count = Array.isArray(pages) ? pages.length : (pages.pages?.length ?? pages.totalPages ?? pages.count);
      if (count !== 2) throw new Error(`page list says ${JSON.stringify(pages).slice(0, 200)}`);
      const img = await fetchBytes(`${BASE}/api/media/manga/${item.id}/page/0?token=${encodeURIComponent(mediaToken)}`);
      if (!img.type.startsWith('image/') || img.buf.length < 500) throw new Error(`page 0: ${img.type}, ${img.buf.length} bytes`);
      return `${img.type}, ${img.buf.length} bytes`;
    });
  }

  await check('folder picker starts in the home folder', async () => {
    const browse = await api('/api/libraries/browse', { token });
    if (browse.install !== 'app') throw new Error(`install ${browse.install}`);
    if (!browse.directories.length) throw new Error('no folders listed');
    if (win && browse.separator !== '\\') throw new Error(`separator ${browse.separator}`);
    return `${browse.currentDir}, ${browse.directories.length} folders`;
  });

  await check('update notice knows this is the app', async () => {
    const update = await api('/api/system/update', { token });
    if (update.install !== 'app') throw new Error(`install ${update.install}`);
  });

  await check('killing the app stops the server too', async () => {
    if (win) execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(app.pid, 'SIGKILL');
    // taskkill /T takes the server with it, so on Windows also start and kill without /T below.
    await waitFor('the port to be free', async () => !(await portInUse(PORT)), 30000);
  });

  if (win) {
    // Without /T only the app dies: the server must notice its pipe closing and stop by itself.
    await check('server stops by itself when the app is killed alone', async () => {
      const again = spawn(args.app, ['--background'], { stdio: 'ignore' });
      await waitFor('the server to start again', () => api('/api/health'), 120000);
      execFileSync('taskkill', ['/PID', String(again.pid), '/F'], { stdio: 'ignore' });
      await waitFor('the port to be free', async () => !(await portInUse(PORT)), 30000);
    });
  }

  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(`smoke test crashed: ${err.stack || err.message}`);
  process.exit(1);
});
