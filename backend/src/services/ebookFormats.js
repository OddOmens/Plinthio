// Ebook formats other than EPUB and PDF: MOBI / AZW / AZW3 (Kindle) and FB2.
//
// The scanner lists them as books, with the title and author read from the file (a MOBI's
// EXTH header, an FB2's <title-info>). The readers only open EPUB, so for reading they're
// converted once with Calibre's `ebook-convert`, when the server has it, and the EPUB is
// kept in DATA_DIR/converted. Without it they can still be downloaded, and KOReader reads
// them as they are.

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import sax from 'sax';
import { config } from '../config/env.js';
import { logger, oneLine } from './logger.js';

export const CONVERTIBLE_EXTS = new Set(['.mobi', '.azw', '.azw3', '.fb2']);
export const CONVERTIBLE_FORMATS = new Set(['mobi', 'azw', 'azw3', 'fb2']);

const MAX_HEADER_BYTES = 256 * 1024;
const MAX_FB2_SCAN_BYTES = 2 * 1024 * 1024;

function readStart(filePath, bytes) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const size = Math.min(fs.fstatSync(fd).size, bytes);
    const buf = Buffer.alloc(size);
    fs.readSync(fd, buf, 0, size, 0);
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

// PalmDB → record 0 → MOBI header → EXTH: 100 author, 503 title, 101 publisher, 104 ISBN,
// 106 date, 103 description, 524 language. Falls back to the PalmDB/MOBI full name.
export function readMobiMeta(filePath) {
  const buf = readStart(filePath, MAX_HEADER_BYTES);
  if (buf.length < 78 + 8) return null;
  const type = buf.toString('latin1', 60, 68);
  if (type !== 'BOOKMOBI' && type !== 'TEXtREAd') return null;
  const records = buf.readUInt16BE(76);
  if (records < 1) return null;
  const rec0 = buf.readUInt32BE(78);
  if (rec0 + 16 + 24 > buf.length) return null;
  const mobi = rec0 + 16;
  if (buf.toString('latin1', mobi, mobi + 4) !== 'MOBI') return { title: buf.toString('latin1', 0, 32).replace(/\0.*$/s, '').trim() || null };
  const headerLength = buf.readUInt32BE(mobi + 4);
  const encoding = buf.readUInt32BE(mobi + 12) === 65001 ? 'utf8' : 'latin1';
  const fullNameOffset = buf.readUInt32BE(mobi + 68);
  const fullNameLength = buf.readUInt32BE(mobi + 72);
  const exthFlags = buf.readUInt32BE(mobi + 112);
  const out = {};
  if (fullNameLength > 0 && fullNameLength < 2000 && rec0 + fullNameOffset + fullNameLength <= buf.length) {
    out.title = buf.toString(encoding, rec0 + fullNameOffset, rec0 + fullNameOffset + fullNameLength).trim() || null;
  }
  if (exthFlags & 0x40) {
    let p = mobi + headerLength;
    if (buf.toString('latin1', p, p + 4) === 'EXTH' && p + 12 <= buf.length) {
      const count = buf.readUInt32BE(p + 8);
      p += 12;
      const authors = [];
      for (let i = 0; i < count && i < 1000 && p + 8 <= buf.length; i++) {
        const recType = buf.readUInt32BE(p);
        const len = buf.readUInt32BE(p + 4);
        if (len < 8 || p + len > buf.length) break;
        const value = buf.toString(encoding, p + 8, p + len).replace(/\0+$/, '').trim();
        if (value) {
          if (recType === 100) authors.push(value);
          else if (recType === 503) out.title = value;
          else if (recType === 101) out.publisher = value;
          else if (recType === 104) out.isbn = value;
          else if (recType === 106) out.releaseDate = value.slice(0, 10);
          else if (recType === 103) out.description = value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 8000);
          else if (recType === 524) out.language = value;
        }
        p += len;
      }
      if (authors.length) out.author = [...new Set(authors)].join(', ');
    }
  }
  return out;
}

// <description><title-info>: book-title, author (first/middle/last-name), genre, annotation,
// sequence name/number, lang, date. FB2 can be big (images inline), so only the start is read.
export function readFb2Meta(filePath) {
  const xml = readStart(filePath, MAX_FB2_SCAN_BYTES).toString('utf8');
  const parser = sax.parser(false, { lowercase: true, trim: false });
  const out = { authors: [], genres: [] };
  const stack = [];
  let inTitleInfo = false;
  let author = null;
  let text = '';
  let annotation = '';
  let done = false;
  parser.onopentag = (node) => {
    stack.push(node.name);
    if (node.name === 'title-info') inTitleInfo = true;
    if (!inTitleInfo) return;
    if (node.name === 'author') author = {};
    if (node.name === 'sequence' && !out.series && node.attributes.name) {
      out.series = String(node.attributes.name).trim() || null;
      const n = Number.parseFloat(node.attributes.number);
      out.volume = Number.isFinite(n) ? n : null;
    }
    text = '';
  };
  parser.ontext = (t) => {
    text += t;
    if (inTitleInfo && stack.includes('annotation')) annotation += t;
  };
  parser.onclosetag = (name) => {
    stack.pop();
    if (!inTitleInfo) return;
    const value = text.trim();
    if (author && ['first-name', 'middle-name', 'last-name', 'nickname'].includes(name) && value) author[name] = value;
    else if (name === 'author' && author) {
      const full = [author['first-name'], author['middle-name'], author['last-name']].filter(Boolean).join(' ') || author.nickname;
      if (full) out.authors.push(full);
      author = null;
    } else if (name === 'book-title' && value) out.title = value;
    else if (name === 'genre' && value) out.genres.push(value.replace(/_/g, ' '));
    else if (name === 'lang' && value) out.language = value;
    else if (name === 'date' && value) out.releaseDate = value.slice(0, 10);
    else if (name === 'title-info') { inTitleInfo = false; done = true; }
    text = '';
  };
  parser.onerror = () => { parser.error = null; parser.resume(); };
  try {
    parser.write(xml);
  } catch (e) {
    // Whatever was read before the break is kept.
  }
  if (!done && !out.title) return null;
  const description = annotation.replace(/\s+/g, ' ').trim();
  return {
    title: out.title || null,
    author: out.authors.length ? out.authors.join(', ') : null,
    series: out.series || null,
    volume: out.volume ?? null,
    genres: out.genres.slice(0, 8),
    language: out.language || null,
    releaseDate: out.releaseDate || null,
    description: description ? description.slice(0, 8000) : null
  };
}

export function readOtherEbookMeta(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  try {
    if (ext === '.fb2') return readFb2Meta(filePath);
    if (ext === '.mobi' || ext === '.azw' || ext === '.azw3') return readMobiMeta(filePath);
  } catch (err) {
    console.warn(`Could not read ebook metadata for ${oneLine(filePath)}: ${oneLine(err.message)}`);
  }
  return null;
}

// ── Conversion ────────────────────────────────────────────────────────────────────────

const CONVERT_TIMEOUT_MS = 5 * 60 * 1000;
let cachedConverter;

// EBOOK_CONVERT_PATH, else `ebook-convert` on the PATH (Calibre's), else null.
export function converterPath() {
  if (cachedConverter !== undefined) return cachedConverter;
  const configured = process.env.EBOOK_CONVERT_PATH;
  if (configured) {
    cachedConverter = fs.existsSync(configured) ? configured : null;
    return cachedConverter;
  }
  cachedConverter = null;
  const names = process.platform === 'win32' ? ['ebook-convert.exe', 'ebook-convert'] : ['ebook-convert'];
  outer: for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      try {
        if (!fs.statSync(candidate).isFile()) continue;
        fs.accessSync(candidate, fs.constants.X_OK);
        cachedConverter = candidate;
        break outer;
      } catch (e) { /* not here */ }
    }
  }
  return cachedConverter;
}

// For tests: forget the cached lookup.
export function resetConverterCache() {
  cachedConverter = undefined;
}

export function convertedDir() {
  return path.join(config.cacheDir, 'converted');
}

// The cache file for this version of the item's file (size in the name, so a replaced file converts again).
export function convertedPathFor(item) {
  return path.join(convertedDir(), `${item.id}-${item.file_size || 0}.epub`);
}

const running = new Map(); // item id → Promise

// The EPUB copy of `item` (converting it first if needed). Throws an Error with `code`
// 'P313' (no converter) or 'P314' (conversion failed).
export async function ensureEpub(item, filePath) {
  const target = convertedPathFor(item);
  if (fs.existsSync(target)) return target;
  const converter = converterPath();
  if (!converter) {
    const err = new Error('No ebook converter');
    err.plinthioCode = 'P313';
    throw err;
  }
  if (running.has(item.id)) return running.get(item.id);
  const job = convert(converter, filePath, target, item).finally(() => running.delete(item.id));
  running.set(item.id, job);
  return job;
}

function convert(converter, source, target, item) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // Older copies of this item (an earlier file size) go.
  for (const name of fs.readdirSync(path.dirname(target))) {
    if (name.startsWith(`${item.id}-`) && path.join(path.dirname(target), name) !== target) {
      fs.rmSync(path.join(path.dirname(target), name), { force: true });
    }
  }
  const temp = `${target}.part.epub`;
  return new Promise((resolve, reject) => {
    const child = spawn(converter, [source, temp], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { if (stderr.length < 4000) stderr += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), CONVERT_TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      const err = new Error(`Could not run ebook-convert: ${e.message}`);
      err.plinthioCode = 'P314';
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(temp) && fs.statSync(temp).size > 0) {
        fs.renameSync(temp, target);
        logger.info('books', `Converted "${oneLine(item.title || item.id)}" to EPUB`);
        resolve(target);
      } else {
        fs.rmSync(temp, { force: true });
        const err = new Error(`ebook-convert failed (${code}): ${oneLine(stderr.trim().split('\n').pop() || '')}`);
        err.plinthioCode = 'P314';
        reject(err);
      }
    });
  });
}
