// Importing from other apps. Each source reads its own export files into the shared bundle
// (model.js); the engine matches it to the library (plan.js) and applies it (reconcile.js).
// A new app is a module in sources/ with the same shape as bookorbit.js, listed here.

import { PlinthioError } from '../../errors.js';
import bookorbit from './sources/bookorbit.js';

export const SOURCES = { bookorbit };

export const MAX_FILES = 6;
export const MAX_FILE_BYTES = 16 * 1024 * 1024;
// Rows across all files: a whole library's highlights, history and book details fit easily.
const MAX_ROWS = 200000;

export function sourceList() {
  return Object.values(SOURCES).map((s) => ({ id: s.id, accept: s.accept, maxFiles: MAX_FILES, maxFileBytes: MAX_FILE_BYTES }));
}

// [{ originalname, buffer }] → { files: [{ name, kind, rows }], bundle }. Each file is told
// how many rows are left, so it stops while parsing rather than after.
export function readUploads(sourceId, uploads) {
  const source = SOURCES[sourceId];
  const files = [];
  let total = 0;
  for (const u of uploads) {
    const file = source.readFile(String(u.originalname || ''), u.buffer, { maxRows: MAX_ROWS - total });
    total += file.rows.length;
    if (total > MAX_ROWS) throw new PlinthioError('P512');
    files.push({ name: String(u.originalname || 'file').slice(0, 200), ...file });
  }
  return {
    files: files.map((f) => ({ name: f.name, kind: f.kind, rows: f.rows.length })),
    bundle: source.toBundle(files)
  };
}
