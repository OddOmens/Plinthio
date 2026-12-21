#!/usr/bin/env node
// Gathers everything the Plinthio Server app ships into server-app/bundle/, for the computer
// it runs on: a Node runtime, the backend with its production dependencies, the built web
// app, and the media tools (ffmpeg, ffprobe, poppler's pdfinfo/pdftoppm, 7-Zip).
//
// Run it on the system you are building for (macOS on Apple silicon, or Windows x64), after
// `npm run build` in frontend/. Every download is pinned to a version and checked against
// its SHA-256, so a changed or tampered file stops the build.
//
//   node server-app/scripts/prepare-bundle.mjs
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const repo = path.resolve(appDir, '..');
const out = path.join(appDir, 'bundle');
const cache = path.join(appDir, '.download-cache');

const NODE_VERSION = '24.24.0';

// Pinned downloads. Node's own hashes come from nodejs.org's SHASUMS256.txt instead.
const TOOLS = {
  'darwin-arm64': [
    {
      name: 'ffmpeg',
      url: 'https://github.com/jellyfin/jellyfin-ffmpeg/releases/download/v8.1.3-2/jellyfin-ffmpeg_8.1.3-2_portable_macarm64-gpl.tar.xz',
      sha256: 'd898cc819e7c4e9219d6410ddbdaada0838f14bec6ff89e283639915394cb43f',
      files: { ffmpeg: 'bin/ffmpeg', ffprobe: 'bin/ffprobe' }
    },
    {
      name: '7-Zip',
      url: 'https://github.com/ip7z/7zip/releases/download/26.06/7z2606-mac.tar.xz',
      sha256: 'b6f17920b4240940461dac8ef4009891881ac44d2a5ead625ede2ec8472185dd',
      files: { '7zz': 'bin/7zz', 'License.txt': 'licenses/7-Zip.txt' }
    }
  ],
  'win32-x64': [
    {
      name: 'ffmpeg',
      url: 'https://github.com/jellyfin/jellyfin-ffmpeg/releases/download/v8.1.3-2/jellyfin-ffmpeg_8.1.3-2_portable_win64-clang-gpl.zip',
      sha256: 'b65dd5011a80b5abec08bd559489cf188217238c8e38b5bf553504c974f5694d',
      files: { 'ffmpeg.exe': 'bin/ffmpeg.exe', 'ffprobe.exe': 'bin/ffprobe.exe' }
    },
    {
      name: '7-Zip',
      url: 'https://github.com/ip7z/7zip/releases/download/26.06/7zr.exe',
      sha256: 'e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc',
      file: 'bin/7zr.exe'
    },
    {
      name: 'poppler',
      url: 'https://github.com/oschwartz10612/poppler-windows/releases/download/v26.09.0-0/Release-26.09.0-0.zip',
      sha256: '7a6f256a0ddf7536182246a5733331bf4677cbcc34f4663774947ad34556c8d0',
      // pdfinfo and pdftoppm with the DLLs beside them; Windows finds DLLs next to the .exe.
      dir: { from: 'poppler-26.09.0/Library/bin', to: 'poppler' }
    }
  ]
};

const target = `${process.platform}-${process.arch}`;
if (!TOOLS[target]) {
  console.error(`The server app is built for macOS on Apple silicon (darwin-arm64) and Windows x64 (win32-x64), not ${target}.`);
  process.exit(1);
}

function log(msg) { console.log(`[bundle] ${msg}`); }

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

async function download(url, expected) {
  fs.mkdirSync(cache, { recursive: true });
  const file = path.join(cache, path.basename(new URL(url).pathname));
  if (!fs.existsSync(file) || (expected && sha256(file) !== expected)) {
    log(`downloading ${url}`);
    const res = await fetch(url, { headers: { 'User-Agent': 'Plinthio-build/1.0' } });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  if (expected) {
    const actual = sha256(file);
    if (actual !== expected) throw new Error(`${path.basename(file)}: SHA-256 is ${actual}, expected ${expected}`);
  }
  return file;
}

// bsdtar (macOS, and tar.exe on Windows 10+) unpacks .tar.gz, .tar.xz and .zip alike.
function extract(archive, into) {
  fs.rmSync(into, { recursive: true, force: true });
  fs.mkdirSync(into, { recursive: true });
  execFileSync('tar', ['-xf', archive, '-C', into], { stdio: 'inherit' });
}

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true, dereference: true });
  if (process.platform !== 'win32' && fs.statSync(to).isFile() && !to.endsWith('.txt')) fs.chmodSync(to, 0o755);
}

function run(cmd, args, opts = {}) {
  log(`${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
}

async function bundleNode() {
  const name = process.platform === 'win32'
    ? `node-v${NODE_VERSION}-win-x64.zip`
    : `node-v${NODE_VERSION}-darwin-arm64.tar.gz`;
  const base = `https://nodejs.org/dist/v${NODE_VERSION}`;
  const sums = await (await fetch(`${base}/SHASUMS256.txt`)).text();
  const line = sums.split('\n').find((l) => l.trim().endsWith(`  ${name}`));
  if (!line) throw new Error(`${name} is not in Node's SHASUMS256.txt`);
  const archive = await download(`${base}/${name}`, line.split(/\s+/)[0]);
  const tmp = path.join(cache, 'node-unpacked');
  extract(archive, tmp);
  const root = path.join(tmp, name.replace(/\.(zip|tar\.gz)$/, ''));
  if (process.platform === 'win32') {
    copy(path.join(root, 'node.exe'), path.join(out, 'node', 'node.exe'));
  } else {
    copy(path.join(root, 'bin', 'node'), path.join(out, 'node', 'node'));
  }
  copy(path.join(root, 'LICENSE'), path.join(out, 'tools', 'licenses', 'Node.js.txt'));
}

function bundleServer() {
  const dist = path.join(repo, 'frontend', 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    throw new Error('frontend/dist is missing: run `npm ci && npm run build` in frontend/ first');
  }
  const backend = path.join(out, 'app', 'backend');
  copy(path.join(repo, 'backend', 'src'), path.join(backend, 'src'));
  // The default intro video (services/intro.js). backend/data is a developer's own data: never shipped.
  copy(path.join(repo, 'backend', 'assets'), path.join(backend, 'assets'));
  for (const f of ['package.json', 'package-lock.json']) copy(path.join(repo, 'backend', f), path.join(backend, f));
  // Production dependencies for this system; sqlite3 and sharp fetch their prebuilt binaries.
  run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: backend });
  fs.rmSync(path.join(backend, 'node_modules', '.bin'), { recursive: true, force: true });
  copy(dist, path.join(out, 'app', 'frontend', 'dist'));
  copy(path.join(repo, 'LICENSE'), path.join(out, 'LICENSE.txt'));
  // Release builds carry the same built-in TMDB key as the Docker image (TMDB_BUILTIN_KEY, a
  // CI secret; see RELEASING.md). Like the image's, anyone with the app can read it.
  const tmdb = (process.env.TMDB_BUILTIN_KEY || '').trim();
  if (tmdb) fs.writeFileSync(path.join(out, 'builtin-tmdb-key'), tmdb);
  copy(path.join(repo, 'THIRD_PARTY_NOTICES.md'), path.join(out, 'THIRD_PARTY_NOTICES.md'));
}

async function bundleTools() {
  for (const tool of TOOLS[target]) {
    const archive = await download(tool.url, tool.sha256);
    if (tool.file) {
      copy(archive, path.join(out, 'tools', tool.file));
      continue;
    }
    const tmp = path.join(cache, `${tool.name}-unpacked`);
    extract(archive, tmp);
    if (tool.files) {
      for (const [from, to] of Object.entries(tool.files)) copy(path.join(tmp, from), path.join(out, 'tools', to));
    }
    if (tool.dir) {
      copy(path.join(tmp, tool.dir.from), path.join(out, 'tools', tool.dir.to));
      const license = path.join(tmp, 'poppler-26.09.0', 'share', 'doc', 'poppler', 'COPYING');
      if (fs.existsSync(license)) copy(license, path.join(out, 'tools', 'licenses', 'poppler.txt'));
    }
  }
  if (process.platform === 'darwin') bundleMacPoppler();
  fs.writeFileSync(path.join(out, 'tools', 'licenses', 'ffmpeg.txt'),
    'ffmpeg and ffprobe are portable GPL builds from https://github.com/jellyfin/jellyfin-ffmpeg (v8.1.3-2),\n'
    + 'licensed under the GNU General Public License version 3. Source: https://github.com/jellyfin/jellyfin-ffmpeg\n');
}

// There is no portable poppler for macOS, so take Homebrew's and make it self-contained: copy
// every non-system library it loads (and theirs, recursively) into tools/lib, and point the
// programs and libraries at those copies. Done here with otool and install_name_tool rather
// than a helper, so nothing can stop and wait for an answer in CI.
function bundleMacPoppler() {
  const brew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find((p) => fs.existsSync(p));
  if (!brew) throw new Error('Homebrew is needed on macOS to bundle poppler');
  run(brew, ['install', '--quiet', 'poppler'], { env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_INSTALL_CLEANUP: '1' }, stdio: ['ignore', 'inherit', 'inherit'] });
  const prefix = execFileSync(brew, ['--prefix'], { encoding: 'utf8' }).trim();
  const bin = path.join(out, 'tools', 'bin');
  const lib = path.join(out, 'tools', 'lib');
  fs.mkdirSync(lib, { recursive: true });

  const isSystem = (dep) => dep.startsWith('/usr/lib/') || dep.startsWith('/System/');
  const deps = (file) => execFileSync('otool', ['-L', file], { encoding: 'utf8' })
    .split('\n').slice(1).map((l) => l.trim().split(' (')[0]).filter(Boolean);
  // Where a load command points: absolute, or @loader_path/@rpath relative to the real file.
  const locate = (dep, from) => {
    if (dep.startsWith('/')) return dep;
    const name = dep.replace(/^@(rpath|loader_path|executable_path)\//, '');
    for (const dir of [path.dirname(fs.realpathSync(from)), path.join(prefix, 'lib')]) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error(`cannot find ${dep} (needed by ${from})`);
  };

  const copied = new Map(); // real source path -> bundled file name
  const programs = ['pdfinfo', 'pdftoppm'].map((prog) => {
    const target = path.join(bin, prog);
    copy(path.join(prefix, 'bin', prog), target);
    return { file: target, source: path.join(prefix, 'bin', prog), isProgram: true };
  });
  const queue = [...programs];
  const fixups = [];
  while (queue.length) {
    const item = queue.shift();
    const changes = [];
    for (const dep of deps(item.source)) {
      if (isSystem(dep)) continue;
      const real = fs.realpathSync(locate(dep, item.source));
      // A library's first otool line is its own id.
      if (!item.isProgram && path.basename(real) === path.basename(item.source) && real === fs.realpathSync(item.source)) continue;
      const name = path.basename(real);
      if (!copied.has(real)) {
        copied.set(real, name);
        const dest = path.join(lib, name);
        copy(real, dest);
        fs.chmodSync(dest, 0o755);
        queue.push({ file: dest, source: real, isProgram: false });
      }
      changes.push([dep, item.isProgram ? `@executable_path/../lib/${name}` : `@loader_path/${name}`]);
    }
    fixups.push({ ...item, changes });
  }
  for (const { file, changes, isProgram } of fixups) {
    const args = [];
    if (!isProgram) args.push('-id', `@loader_path/${path.basename(file)}`);
    for (const [from, to] of changes) args.push('-change', from, to);
    if (args.length) execFileSync('install_name_tool', [...args, file], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  // Rewriting load paths breaks signatures, and Apple silicon refuses unsigned code: sign
  // again, ad hoc here (a Developer ID signs over this when releasing).
  for (const { file } of fixups) execFileSync('codesign', ['--force', '--sign', '-', file], { stdio: 'ignore' });
  log(`poppler: ${copied.size} libraries bundled`);
  // Nothing may still point outside the bundle.
  for (const { file } of fixups) {
    const outside = deps(file).filter((d) => !isSystem(d) && !d.startsWith('@'));
    if (outside.length) throw new Error(`${path.basename(file)} still loads ${outside.join(', ')}`);
  }
  const license = path.join(execFileSync(brew, ['--prefix', 'poppler'], { encoding: 'utf8' }).trim(), 'COPYING');
  if (fs.existsSync(license)) copy(license, path.join(out, 'tools', 'licenses', 'poppler.txt'));
}

// Proves each bundled program starts on this machine before it is packaged.
function checkTools() {
  const exe = (n) => process.platform === 'win32' ? `${n}.exe` : n;
  const bin = path.join(out, 'tools', 'bin');
  const poppler = process.platform === 'win32' ? path.join(out, 'tools', 'poppler') : bin;
  const checks = [
    [path.join(out, 'node', exe('node')), ['--version']],
    [path.join(bin, exe('ffmpeg')), ['-hide_banner', '-version']],
    [path.join(bin, exe('ffprobe')), ['-hide_banner', '-version']],
    [path.join(poppler, exe('pdfinfo')), ['-v']],
    [path.join(poppler, exe('pdftoppm')), ['-v']],
    [path.join(bin, process.platform === 'win32' ? '7zr.exe' : '7zz'), ['i']]
  ];
  for (const [prog, args] of checks) {
    try {
      const output = execFileSync(prog, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      log(`ok  ${path.basename(prog)}: ${(output.split('\n').find(Boolean) || '').trim().slice(0, 80)}`);
    } catch (err) {
      // pdfinfo -v prints to stderr and exits 0 or 99 depending on the version.
      const text = `${err.stdout || ''}${err.stderr || ''}`;
      if (/version/i.test(text)) {
        log(`ok  ${path.basename(prog)}: ${text.split('\n').find(Boolean).trim().slice(0, 80)}`);
        continue;
      }
      throw new Error(`${prog} did not run: ${err.message}`);
    }
  }
}

const started = Date.now();
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
await bundleNode();
bundleServer();
await bundleTools();
checkTools();
fs.writeFileSync(path.join(out, 'bundle.json'), JSON.stringify({
  target,
  node: NODE_VERSION,
  version: JSON.parse(fs.readFileSync(path.join(repo, 'backend', 'package.json'), 'utf8')).version,
  builtAt: new Date().toISOString()
}, null, 2));
log(`done in ${Math.round((Date.now() - started) / 1000)} s → ${out}`);
