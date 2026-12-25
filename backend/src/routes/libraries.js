import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb } from '../config/database.js';
import { config } from '../config/env.js';
import { authenticateToken, requireAdmin, requireEditor } from '../middleware/auth.js';
import { scanLibrary } from '../services/scanner.js';
import { logger, oneLine, oneLineError } from '../services/logger.js';
import { handle, serverError } from '../utils/http.js';
import { sendError } from '../errors.js';
import { knownSql, isLimitedAccount } from '../services/visibility.js';

const router = express.Router();

// Library types the scanner can walk (walkDirectory); shared with the setup wizard in auth.js.
export const LIBRARY_TYPES = ['audiobooks', 'manga', 'books', 'shows', 'movies', 'anime', 'podcasts', 'music'];

router.use(authenticateToken);

export function resolveLibraryPath(inputPath) {
  let p = inputPath.trim();
  if (fs.existsSync(p)) return p;

  // Map a host path like /media/<user>/Database... to /media (Docker only)
  if (config.mediaRoot === '/media') {
    const hostMatch = p.match(/^\/media\/[^/]+\/Database\d*(\/.*)?$/i);
    if (hostMatch) {
      const relative = hostMatch[1] || '';
      const containerPath = path.join('/media', relative);
      if (fs.existsSync(containerPath)) return containerPath;
    }
  }

  // A Windows path with a drive letter means exactly that place.
  if (process.platform === 'win32' && /^[a-z]:/i.test(p)) return p;

  // Also look under the media folder when the user typed just "Books" or "/Books"
  const mediaSub = path.join(config.mediaRoot, p.replace(/^[\\/]+/, ''));
  if (fs.existsSync(mediaSub)) return mediaSub;

  return p;
}

// The picker's "computer" level on Windows, above the drive roots.
export const DRIVES_DIR = ':drives';

function windowsDrives() {
  const drives = [];
  // A: and B: are floppy letters; probing an empty one can stall.
  for (let code = 67; code <= 90; code++) {
    const root = `${String.fromCharCode(code)}:\\`;
    try {
      if (fs.statSync(root).isDirectory()) drives.push({ name: root.slice(0, 2), path: root });
    } catch (e) { /* no such drive, or an empty card reader */ }
  }
  return drives;
}

// Folders a person never keeps media in, at the top of a Windows drive.
const WINDOWS_SYSTEM_FOLDERS = new Set(['$recycle.bin', 'system volume information', 'recovery', 'config.msi', '$windows.~bt', '$windows.~ws']);

// Restricted accounts get only libraries they can see something in, counted by what they can
// see: a library's name and size reveal what's being kept from them.
router.get('/', handle(async (req, res) => {
  const db = await getDb();
  const limited = isLimitedAccount(req.user);
  let libraries = await db.all(`
      SELECT l.*, COUNT(i.id) as item_count
      FROM libraries l
      LEFT JOIN items i ON l.id = i.library_id AND i.missing_since IS NULL AND i.extra_type IS NULL${limited ? knownSql(req.user, 'i') : ''}
      GROUP BY l.id
      ORDER BY l.name ASC
    `);
  if (limited) libraries = libraries.filter((lib) => lib.item_count > 0);
  // Mount paths are server layout; only admins (who manage libraries) need them.
  if (req.user.role !== 'admin') {
    for (const lib of libraries) delete lib.path;
  }
  res.json({ libraries });
}));

// Shared with the setup wizard's folder picker in auth.js.
// currentDir is the folder shown, parentDir the one Up goes to (null at the top), and
// separator what the picker joins a new folder name with.
export function listMediaDirectories(dir) {
  const info = { separator: path.sep, mediaRoot: config.mediaRoot, install: config.install };
  if (process.platform === 'win32' && dir === DRIVES_DIR) {
    return { ...info, currentDir: DRIVES_DIR, parentDir: null, directories: windowsDrives() };
  }

  const targetDir = dir ? resolveLibraryPath(dir) : config.mediaRoot;
  const up = path.dirname(targetDir);
  const parentDir = up !== targetDir ? up : (process.platform === 'win32' ? DRIVES_DIR : null);
  if (!fs.existsSync(targetDir)) {
    return { ...info, currentDir: targetDir, parentDir, directories: [] };
  }

  let entries;
  try {
    entries = fs.readdirSync(targetDir, { withFileTypes: true });
  } catch (err) {
    // A protected system folder: show it empty rather than failing the picker.
    if (err.code === 'EPERM' || err.code === 'EACCES') return { ...info, currentDir: targetDir, parentDir, directories: [] };
    throw err;
  }
  const directories = entries
    .filter(e => e.isDirectory() && !e.name.startsWith('.')
      && !(process.platform === 'win32' && (e.name.startsWith('$') || WINDOWS_SYSTEM_FOLDERS.has(e.name.toLowerCase()))))
    .map(e => ({
      name: e.name,
      path: path.join(targetDir, e.name)
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { ...info, currentDir: targetDir, parentDir, directories };
}

router.get('/browse', requireAdmin, handle(async (req, res) => {
  res.json(listMediaDirectories(req.query.dir));
}));

router.post('/', requireAdmin, async (req, res) => {
  let { name, path: libPath, type } = req.body;

  if (!name || !libPath || !type) {
    return res.status(400).json({ error: 'Name, path, and type are required' });
  }

  // Must match walkDirectory(), the Admin "Add Library" dropdown and the setup wizard.
  if (!LIBRARY_TYPES.includes(type)) {
    return res.status(400).json({ error: `Type must be one of: ${LIBRARY_TYPES.join(', ')}` });
  }

  const resolvedPath = resolveLibraryPath(libPath);

  if (!fs.existsSync(resolvedPath)) {
    return sendError(req, res, 'P200', {
      message: config.install === 'app'
        ? `Directory not found: "${libPath}". Use the full path of a folder on this computer, or Browse to pick one.`
        : `Directory not found: "${libPath}". In Docker, your media folder is mounted at "/media" (e.g., "/media/Books" or "/media/Manga").`
    });
  }

  try {
    const db = await getDb();
    const id = crypto.randomUUID();

    await db.run(
      'INSERT INTO libraries (id, name, path, type) VALUES (?, ?, ?, ?)',
      [id, name.trim(), resolvedPath, type]
    );
    logger.info('library', `Library "${name.trim()}" (${type}) created by admin ${req.user.username}`, { libraryId: id, path: resolvedPath });

    // Initial scan in the background
    scanLibrary(id).catch(err => console.error(`Error in initial scan for ${oneLine(name)}:`, oneLineError(err)));

    res.json({
      message: 'Media folder added and scanning started',
      library: { id, name: name.trim(), path: resolvedPath, type }
    });
  } catch (err) {
    serverError(req, res, err);
  }
});

// Editor-changeable options: kids-safe, and whether missing metadata is flagged
// (off for home videos; services/metadataGaps.js).
const LIBRARY_OPTIONS = { kidsAllowed: 'kids_allowed', ignoreMissingMetadata: 'ignore_missing_metadata' };

router.patch('/:id', requireEditor, handle(async (req, res) => {
  const changes = Object.entries(LIBRARY_OPTIONS).filter(([field]) => req.body?.[field] !== undefined);
  if (!changes.length || changes.some(([field]) => typeof req.body[field] !== 'boolean')) {
    return res.status(400).json({ error: `Send ${Object.keys(LIBRARY_OPTIONS).join(' or ')} as true or false` });
  }
  const db = await getDb();
  const result = await db.run(
    `UPDATE libraries SET ${changes.map(([, column]) => `${column} = ?`).join(', ')} WHERE id = ?`,
    [...changes.map(([field]) => (req.body[field] ? 1 : 0)), req.params.id]
  );
  if (!result.changes) return res.status(404).json({ error: 'Media folder not found' });
  for (const [field] of changes) {
    const on = req.body[field];
    logger.info('library', field === 'kidsAllowed'
      ? `Library ${req.params.id} ${on ? 'added to' : 'removed from'} Kids Mode by ${req.user.username}`
      : `Library ${req.params.id}: missing metadata ${on ? 'ignored' : 'flagged again'} by ${req.user.username}`);
  }
  res.json({ id: req.params.id, ...Object.fromEntries(changes.map(([field]) => [field, req.body[field]])) });
}));

router.post('/:id/scan', requireAdmin, handle(async (req, res) => {
  const result = await scanLibrary(req.params.id);
  res.json(result);
}));

// Cascades to every item, progress row and bookmark, so log what's lost first.
router.delete('/:id', requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  const lib = await db.get('SELECT name, type, path FROM libraries WHERE id = ?', [req.params.id]);
  if (!lib) {
    return res.status(404).json({ error: 'Media folder not found' });
  }
  const itemCount = await db.get('SELECT COUNT(*) as count FROM items WHERE library_id = ?', [req.params.id]);

  await db.run('DELETE FROM libraries WHERE id = ?', [req.params.id]);
  logger.warn(
    'library',
    `Library "${lib.name}" (${lib.type}) deleted by admin ${req.user.username} — ${itemCount.count} catalog item(s) removed (reading progress/bookmarks are preserved and will re-attach if the same folder is re-scanned)`,
    { libraryId: req.params.id, path: lib.path }
  );

  res.json({ message: 'Media folder deleted' });
}));

export default router;
