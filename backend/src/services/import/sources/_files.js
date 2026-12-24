// Reading what people upload, safely: archives with caps on what they unpack to, SQLite files
// opened read-only from a private copy that is always removed, and CSV and XML text. Every
// limit is checked before the work, or stops it partway, so a crafted file can't fill memory.

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import zlib from 'zlib';
import sax from 'sax';
import AdmZip from 'adm-zip';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { config } from '../../../config/env.js';
import { PlinthioError } from '../../../errors.js';
import { parseCsv } from '../../readingImport.js';

const MB = 1024 * 1024;

// An error that names the uploaded file, as the import card shows it.
export function fileError(code, file) {
  const err = new PlinthioError(code);
  if (file) err.file = file;
  return err;
}

// ── Text ──────────────────────────────────────────────────────────────────────────────

// A file's text, whichever Unicode encoding its byte-order mark says (UTF-8 without one).
export function textOf(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString('utf16le');
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.from(buffer.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

// Header names compared without case, spaces or punctuation: "Date Rated" is "daterated".
export const headerKey = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');

// A CSV's rows of cells, stopping with P512 as soon as there are more than maxRows rows (blank
// ones too) or a row has more than maxColumns cells.
export function csvRows(input, { maxRows = Infinity, maxColumns = 500, file = null } = {}) {
  try {
    return parseCsv(Buffer.isBuffer(input) ? textOf(input) : String(input), { maxRows, maxColumns });
  } catch (err) {
    if (err instanceof RangeError) throw fileError('P512', file);
    throw err;
  }
}

// A CSV with a header row → { columns: [header as written], records: [{ [headerKey]: value }] },
// or null when there are no rows. Stops before building rows past maxRows (P512).
export function readCsv(input, { maxRows = Infinity, maxColumns = 500, file = null } = {}) {
  const rows = csvRows(input, { maxRows: maxRows + 1, maxColumns, file });
  if (!rows.length) return null;
  const keys = rows[0].map(headerKey);
  const records = rows.slice(1)
    .filter((r) => r.some((cell) => cell !== ''))
    .map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])));
  return { columns: rows[0], records };
}

// JSON.parse, after counting the objects and arrays: text of empty ones ("[{},{},…]") parses
// to many times its size, so past maxContainers '{' and '[' (quoted ones too, which only makes
// the count a bound) it stops with a RangeError before parsing.
export function parseJson(text, { maxContainers = Infinity } = {}) {
  let containers = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if ((c === 0x7b || c === 0x5b) && ++containers > maxContainers) throw new RangeError('Too many JSON objects');
  }
  return JSON.parse(text);
}

// XML as a small tree: { name, attrs, children: [nodes], text }. Names are lower case.
// Entities beyond XML's own five are never fetched or expanded. Throws P511 for XML that
// doesn't parse and P512 past maxNodes.
export function readXml(input, { maxNodes = 500000, file = null } = {}) {
  const parser = sax.parser(true, { lowercase: true, trim: false });
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  let nodes = 0;
  let failed = null;
  parser.onopentag = (tag) => {
    if (++nodes > maxNodes) {
      failed = fileError('P512', file);
      throw failed;
    }
    const node = { name: String(tag.name).toLowerCase(), attrs: tag.attributes || {}, children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  };
  parser.onclosetag = () => { stack.pop(); };
  parser.ontext = (t) => { stack[stack.length - 1].text += t; };
  parser.oncdata = (t) => { stack[stack.length - 1].text += t; };
  parser.onerror = (err) => {
    failed = failed || fileError('P511', file);
    throw err;
  };
  try {
    parser.write(Buffer.isBuffer(input) ? textOf(input) : String(input)).close();
  } catch {
    throw failed || fileError('P511', file);
  }
  return root;
}

// The first child of that name, its trimmed text, and every child of that name.
export const xmlChild = (node, name) => node?.children.find((c) => c.name === name) || null;
export const xmlText = (node, name) => {
  const child = name ? xmlChild(node, name) : node;
  const text = child?.text?.trim();
  return text || null;
};
export const xmlChildren = (node, name) => node?.children.filter((c) => c.name === name) || [];

// ── Archives ──────────────────────────────────────────────────────────────────────────

export const ARCHIVE_LIMITS = { maxEntries: 5000, maxEntryBytes: 64 * MB, maxTotalBytes: 256 * MB };

// A gzipped file's contents, refused (P518) once they pass maxBytes.
export function gunzip(buffer, { maxBytes = ARCHIVE_LIMITS.maxEntryBytes, file = null } = {}) {
  try {
    return zlib.gunzipSync(buffer, { maxOutputLength: maxBytes });
  } catch (err) {
    throw fileError(err instanceof RangeError || err.code === 'ERR_BUFFER_TOO_LARGE' ? 'P518' : 'P511', file);
  }
}
export const isGzip = (buffer) => buffer[0] === 0x1f && buffer[1] === 0x8b;
export const isZip = (buffer) => buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;

// A ZIP's files → [{ name, data }], read in memory and never written out. Names are the
// archive's own, with folders as '/'; anything that would climb out of the archive, or is a
// folder or macOS's resource fork copy, is left out. `want(name)` skips files before they're
// unpacked. Sizes are checked as each one inflates, so a header that lies doesn't help.
export function unzip(buffer, { want = () => true, file = null, ...limits } = {}) {
  const { maxEntries, maxEntryBytes, maxTotalBytes } = { ...ARCHIVE_LIMITS, ...limits };
  let zip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw fileError('P511', file);
  }
  const entries = zip.getEntries();
  if (entries.length > maxEntries) throw fileError('P518', file);
  const out = [];
  let total = 0;
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const name = entry.entryName.replace(/\\/g, '/');
    const parts = name.split('/');
    if (name.startsWith('/') || /^[a-z]:/i.test(name) || parts.includes('..') || parts[0] === '__MACOSX' || parts.at(-1).startsWith('._')) continue;
    if (!want(name)) continue;
    // Bit 0 of the flags: the entry is encrypted.
    if (entry.header.flags & 1) throw fileError('P518', file);
    const room = Math.min(maxEntryBytes, maxTotalBytes - total);
    let data;
    try {
      const raw = entry.getCompressedData();
      if (entry.header.method === 0) data = raw;
      else if (entry.header.method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, room) });
      else throw fileError('P511', file);
    } catch (err) {
      if (err.plinthioCode) throw err;
      throw fileError(err instanceof RangeError || err.code === 'ERR_BUFFER_TOO_LARGE' ? 'P518' : 'P511', file);
    }
    if (data.length > room) throw fileError('P518', file);
    total += data.length;
    out.push({ name, data });
  }
  return out;
}

// ── SQLite ────────────────────────────────────────────────────────────────────────────

const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'latin1');
export const isSqlite = (buffer) => buffer.length >= 100 && buffer.subarray(0, 16).equals(SQLITE_MAGIC);
const QUERY_MS = 20000;
// Rows from all queries on one file. Each row becomes an object, so a crafted file of many
// narrow rows would otherwise fill memory; a large real library is well under this.
const MAX_FILE_ROWS = 1000000;

// Runs fn(db) on an uploaded SQLite file, then removes it. The copy lives in its own folder
// under the cache (not /tmp, which can be memory), is opened read-only and immutable, and
// queries the file defines itself (views, triggers, functions in its schema) aren't trusted.
// db: { all(sql, params), get(sql, params), tables(), columns(table) }; each query is stopped
// after a while, and the rows are counted as they arrive and stopped past maxFileRows (P512),
// so a crafted file can't keep the server busy or fill its memory.
export async function withSqlite(buffer, fn, { file = null, timeoutMs = QUERY_MS, maxFileRows = MAX_FILE_ROWS } = {}) {
  if (!isSqlite(buffer)) throw fileError('P511', file);
  const root = path.join(config.cacheDir, 'import');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(root, 'db-'));
  let db = null;
  try {
    fs.chmodSync(dir, 0o700);
    const target = path.join(dir, 'upload.sqlite');
    fs.writeFileSync(target, buffer, { mode: 0o600 });
    try {
      db = await open({ filename: `${pathToFileURL(target).href}?immutable=1`, driver: sqlite3.Database, mode: sqlite3.OPEN_READONLY | sqlite3.OPEN_URI });
      await db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF;');
    } catch {
      throw fileError('P511', file);
    }
    const handle = db.getDatabaseInstance();
    // The stop is tracked here: on Windows an interrupted query can finish as if it had
    // simply run out of rows.
    const timed = async (run) => {
      let stopped = false;
      const timer = setTimeout(() => {
        stopped = true;
        handle.interrupt();
      }, timeoutMs);
      try {
        const result = await run();
        if (stopped) throw fileError('P512', file);
        return result;
      } catch (err) {
        if (err.plinthioCode) throw err;
        throw fileError(stopped || err.code === 'SQLITE_INTERRUPT' ? 'P512' : 'P511', file);
      } finally {
        clearTimeout(timer);
      }
    };
    let rowsLeft = maxFileRows;
    // Read-only and immutable aren't honoured on every platform (an INSERT went through on
    // Windows), so anything but a plain read is refused before it reaches SQLite.
    const readOnly = (sql) => {
      const text = String(sql).trim();
      if (/^SELECT\b/i.test(text)) return;
      if (/^WITH\b/i.test(text) && !/\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(text)) return;
      throw fileError('P511', file);
    };
    const each = (sql, params) => new Promise((resolve, reject) => {
      const rows = [];
      let over = false;
      let failed = null;
      // An error reaches the row callback; the completion still follows it.
      handle.each(sql, params, (err, row) => {
        if (err) failed ||= err;
        else if (!over && !failed) {
          if (--rowsLeft >= 0) rows.push(row);
          else {
            over = true;
            handle.interrupt();
          }
        }
      }, (err) => {
        if (over) reject(fileError('P512', file));
        else if (err || failed) reject(err || failed);
        else resolve(rows);
      });
    });
    const api = {
      all: (sql, params = []) => timed(async () => { readOnly(sql); return each(sql, params); }),
      get: (sql, params = []) => timed(async () => { readOnly(sql); return db.get(sql, params); }),
      tables: async () => new Set((await api.all("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name)),
      // A table's column names, lower case, to check a version's schema before reading it.
      columns: async (table) => new Set((await api.all('SELECT name FROM pragma_table_info(?)', [table])).map((r) => String(r.name).toLowerCase()))
    };
    return await fn(api);
  } finally {
    if (db) await db.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
