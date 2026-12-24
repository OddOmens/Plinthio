// Importing from other apps. Each source reads its own export files, or asks the other
// server or service, and hands over the shared bundle (model.js); the engine matches it to
// the library (plan.js) and applies it (reconcile.js).
//
// Every module in sources/ is a source, loaded at startup, so adding an app is adding one
// file. Files starting with "_" are helpers (_files.js, _remote.js). A source's default
// export:
//   id          its file name: 'bookorbit' for sources/bookorbit.js
//   group       'reading' | 'servers' | 'trackers' | 'video': where the card lists it
//   ns          the locale file with its copy: importReading | importServers | importTrackers |
//               importVideo (frontend/src/locales/<lang>/<ns>.json, keys under <id>: name,
//               desc, intro, steps.1…n, and optionally hint, fileKinds.*, warnings.*)
//   input       'files' | 'server' | 'username', or a list when it takes more than one way
//   accept      file types for the picker: ['.json', '.csv'] (files)
//   maxFileBytes  per file, up to MAX_UPLOAD_BYTES (files; 16 MB when left out)
//   auth        what the server form asks for: ['apiKey'], ['password'] or both (server)
//   readFile(name, buffer, { maxRows }) → { kind, rows, meta? }   one uploaded file (files)
//   toBundle(files, { username }) → bundle   every file read, joined ({ name, kind, rows,
//               meta }[]); username is this person's here, to find their account in a file
//               that holds several (files)
//               Either may return a promise: a SQLite upload is read with _files.js withSqlite.
//   fetchRemote(ctx) → bundle     (server, username) ctx: { server (sources/_remote.js
//               openServer, for 'server'), apiKey, username, password, public (openPublic),
//               user: { id, role }, maxRows }
// Throw a PlinthioError (P511 naming err.file, P512, P514–P520) for what the person can fix.

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { PlinthioError } from '../../errors.js';
import { normalizeBundle } from './model.js';
import { openServer, openPublic } from './sources/_remote.js';

export const GROUPS = ['reading', 'servers', 'trackers', 'video'];
const NAMESPACES = { reading: 'importReading', servers: 'importServers', trackers: 'importTrackers', video: 'importVideo' };
const INPUTS = new Set(['files', 'server', 'username']);
const AUTH = new Set(['apiKey', 'password']);

export const MAX_FILES = 6;
const DEFAULT_FILE_BYTES = 16 * 1024 * 1024;
// A device's whole database (KoboReader.sqlite, an Audiobookshelf backup) can be this large.
export const MAX_UPLOAD_BYTES = 128 * 1024 * 1024;
// Rows across all files: a whole library's highlights, history and book details fit easily.
const MAX_ROWS = 200000;
// What a server import may take before it's stopped: many pages from a slow server.
const REMOTE_MS = 5 * 60 * 1000;

const inputsOf = (source) => (Array.isArray(source.input) ? source.input : [source.input]);

function checkSource(source, file) {
  const id = path.basename(file, '.js');
  const problems = [];
  if (!source || source.id !== id) problems.push(`its id must be "${id}"`);
  if (!GROUPS.includes(source?.group)) problems.push(`group must be one of ${GROUPS.join(', ')}`);
  if (source?.ns !== NAMESPACES[source?.group]) problems.push(`ns must be "${NAMESPACES[source?.group]}" for its group`);
  const inputs = source ? inputsOf(source) : [];
  if (!inputs.length || !inputs.every((i) => INPUTS.has(i))) problems.push('input must be files, server or username');
  if (inputs.includes('files') && (typeof source.readFile !== 'function' || typeof source.toBundle !== 'function' || !Array.isArray(source.accept))) {
    problems.push('a files source needs accept, readFile and toBundle');
  }
  if ((inputs.includes('server') || inputs.includes('username')) && typeof source.fetchRemote !== 'function') problems.push('a server or username source needs fetchRemote');
  if (inputs.includes('server') && !(Array.isArray(source.auth) && source.auth.length && source.auth.every((a) => AUTH.has(a)))) problems.push('a server source needs auth: apiKey and/or password');
  if (source?.maxFileBytes !== undefined && !(source.maxFileBytes > 0 && source.maxFileBytes <= MAX_UPLOAD_BYTES)) problems.push(`maxFileBytes must be at most ${MAX_UPLOAD_BYTES}`);
  if (problems.length) throw new Error(`Import source ${file}: ${problems.join('; ')}`);
}

async function loadSources() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sources');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('_')).sort();
  const sources = {};
  for (const file of files) {
    const source = (await import(pathToFileURL(path.join(dir, file)).href)).default;
    checkSource(source, file);
    sources[source.id] = source;
  }
  return sources;
}

export const SOURCES = await loadSources();

export function sourceList() {
  return Object.values(SOURCES)
    .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      group: s.group,
      ns: s.ns,
      input: inputsOf(s),
      accept: s.accept || [],
      maxFiles: MAX_FILES,
      maxFileBytes: s.maxFileBytes || DEFAULT_FILE_BYTES,
      auth: s.auth || []
    }));
}

export const takes = (sourceId, input) => !!SOURCES[sourceId] && inputsOf(SOURCES[sourceId]).includes(input);

const fileName = (u) => String(u.originalname || 'file').slice(0, 200);

// Uploaded files ([{ originalname, size, buffer | path }]) → { files: [{ name, kind, rows }],
// bundle }. Each file is read only once all of them are known to fit, one at a time, and is
// told how many rows are left, so it stops while parsing rather than after.
export async function readUploads(sourceId, uploads, { username = null } = {}) {
  const source = SOURCES[sourceId];
  const maxBytes = source.maxFileBytes || DEFAULT_FILE_BYTES;
  const tooLarge = uploads.find((u) => (u.size ?? u.buffer?.length ?? 0) > maxBytes);
  if (tooLarge) {
    const err = new PlinthioError('P512');
    err.file = fileName(tooLarge);
    throw err;
  }
  const files = [];
  let total = 0;
  for (const u of uploads) {
    const buffer = u.buffer || await fs.promises.readFile(u.path);
    const file = await source.readFile(String(u.originalname || ''), buffer, { maxRows: MAX_ROWS - total });
    total += file.rows.length;
    if (total > MAX_ROWS) throw new PlinthioError('P512');
    files.push({ name: fileName(u), ...file });
  }
  return {
    files: files.map((f) => ({ name: f.name, kind: f.kind, rows: f.rows.length })),
    bundle: checkedBundle(await source.toBundle(files, { username }))
  };
}

function checkedBundle(raw) {
  const bundle = normalizeBundle(raw);
  if (bundle.titles.length + bundle.videos.length > MAX_ROWS) throw new PlinthioError('P512');
  return bundle;
}

// { server: { url, apiKey, username, password } } or { username } → the same as readUploads,
// with the server's host (or the account) standing in for a file. Keys and passwords live in
// this call only.
export async function readRemote(db, user, sourceId, input) {
  const source = SOURCES[sourceId];
  const ctx = { user: { id: user.id, role: user.role }, maxRows: MAX_ROWS, public: openPublic() };
  let label;
  if (input.server) {
    ctx.server = await openServer(db, user, input.server.url);
    ctx.apiKey = input.server.apiKey || null;
    ctx.username = input.server.username || null;
    ctx.password = input.server.password || null;
    label = { name: ctx.server.host, kind: 'server' };
  } else {
    ctx.username = input.username;
    label = { name: input.username, kind: 'account' };
  }
  let timer;
  const stop = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new PlinthioError('P514', undefined, { cause: new Error('The import took too long') })), REMOTE_MS);
  });
  try {
    const bundle = checkedBundle(await Promise.race([source.fetchRemote(ctx), stop]));
    return { files: [{ ...label, rows: bundle.titles.length + bundle.videos.length }], bundle };
  } finally {
    clearTimeout(timer);
  }
}
