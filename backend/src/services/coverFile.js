import fs from 'fs';
import path from 'path';
import { config } from '../config/env.js';

let sequence = 0;

// Windows refuses to replace a file another process has open, and a thumbnail render can be
// reading the old cover for a moment. Those errors clear on their own, so retry briefly.
const BUSY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'UNKNOWN']);
const pause = new Int32Array(new SharedArrayBuffer(4));

export function replaceFile(tempPath, finalPath) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tempPath, finalPath);
      return;
    } catch (err) {
      if (process.platform !== 'win32' || !BUSY_CODES.has(err.code) || attempt >= 8) throw err;
      Atomics.wait(pause, 0, 0, 25 * (attempt + 1));
    }
  }
}

/**
 * Stores art read from a file as the item's cover. `write(tempPath)` fills a file beside it,
 * which is renamed over the cover unless `keep()` then says the item's art must stay: reading a
 * large file can take minutes, long enough for someone to upload a cover meanwhile. Returns the
 * filename, or null when the art was kept. A failed write throws and leaves nothing behind.
 */
export async function placeCover(itemId, write, keep = null) {
  const coverFilename = `${itemId}.jpg`;
  const finalPath = path.join(config.coversDir, coverFilename);
  const tempPath = `${finalPath}.${process.pid}.${++sequence}.tmp`;
  try {
    await write(tempPath);
    if (keep && await keep()) {
      fs.rmSync(tempPath, { force: true });
      return null;
    }
    replaceFile(tempPath, finalPath);
    return coverFilename;
  } catch (err) {
    fs.rmSync(tempPath, { force: true });
    throw err;
  }
}
