import path from 'path';
import crypto from 'crypto';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { authed } from './server.js';

// A second connection to a running test server's database (WAL mode allows it).
export async function openDb(dataDir) {
  const db = await open({ filename: path.join(dataDir, 'plinthio.sqlite'), driver: sqlite3.Database });
  await db.run('PRAGMA busy_timeout = 5000');
  return db;
}

export const itemId = (key) => crypto.createHash('md5').update(String(key)).digest('hex');

// Inserts a library and items with whatever columns each row names. Returns the item ids
// (md5 of `key`, like the scanner's path-derived ids), keyed by `key`.
export async function insertRows(dataDir, { library = {}, items = [] } = {}) {
  const db = await openDb(dataDir);
  const libraryId = library.id || crypto.randomUUID();
  await db.run(
    'INSERT OR IGNORE INTO libraries (id, name, path, type) VALUES (?, ?, ?, ?)',
    [libraryId, library.name || 'Rows', library.path || '/tmp/rows', library.type || 'books']
  );
  const ids = {};
  for (const row of items) {
    const { key, ...fields } = row;
    const id = fields.id || itemId(key);
    ids[key] = id;
    const record = {
      id,
      library_id: libraryId,
      path: `/tmp/rows/${key}`,
      media_type: 'book',
      format: 'epub',
      ...fields
    };
    delete record.key;
    const cols = Object.keys(record);
    await db.run(
      `INSERT INTO items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map((c) => record[c])
    );
  }
  await db.close();
  return { libraryId, ids };
}

// fetch against /api with a JSON body; returns { status, body }.
export async function call(baseUrl, token, method, apiPath, body) {
  const headers = { ...authed(token) };
  let payload;
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}/api${apiPath}`, { method, headers, body: payload });
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch (e) { /* not JSON */ }
  return { status: res.status, body: parsed, headers: res.headers };
}
