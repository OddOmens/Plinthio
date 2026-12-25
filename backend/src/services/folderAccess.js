// What an admin lets an account see: per media folder everything, nothing, only some titles or
// everything except some. Enforced by services/visibility.js (folderAccessSql); this file reads
// and writes the setting (Admin → Users → What they can see).
import { FOLDER_MODES } from './visibility.js';

export const MAX_ACCESS_TITLES = 20000;
const MAX_SERIES_NAME = 500;
const PICKER_LIMIT = 200;

export class AccessError extends Error {}

// The account's setting with a label for every chosen title, or null for "everything".
export async function loadFolderAccess(db, userId) {
  const user = await db.get('SELECT folder_access FROM users WHERE id = ?', [userId]);
  if (!user || (user.folder_access !== 'all' && user.folder_access !== 'none')) return null;

  const rows = await db.all('SELECT library_id, mode FROM user_library_access WHERE user_id = ?', [userId]);
  const titles = await db.all(
    `SELECT t.library_id, t.kind, t.value,
        CASE t.kind WHEN 'item' THEN (SELECT i.title FROM items i WHERE i.id = t.value) ELSE t.value END AS label,
        CASE t.kind
          WHEN 'item' THEN (SELECT COUNT(*) FROM items i WHERE i.id = t.value AND i.library_id = t.library_id)
          ELSE (SELECT COUNT(*) FROM items i WHERE i.library_id = t.library_id AND i.series = t.value AND i.extra_of IS NULL)
        END AS count
      FROM user_access_titles t WHERE t.user_id = ?
      ORDER BY t.kind DESC, label COLLATE NOCASE`,
    [userId]
  );
  const byFolder = new Map(rows.map((row) => [row.library_id, { libraryId: row.library_id, mode: row.mode, titles: [] }]));
  for (const title of titles) {
    const folder = byFolder.get(title.library_id);
    if (folder) folder.titles.push({ kind: title.kind, value: title.value, label: title.label || null, count: title.count });
  }
  return { newFolders: user.folder_access, folders: [...byFolder.values()] };
}

// Validate and store a setting. `access` null (or everything everywhere) clears it.
export async function saveFolderAccess(db, userId, access) {
  const normalized = await normalize(db, access);
  await db.run('BEGIN TRANSACTION');
  try {
    await db.run('DELETE FROM user_access_titles WHERE user_id = ?', [userId]);
    await db.run('DELETE FROM user_library_access WHERE user_id = ?', [userId]);
    if (normalized) {
      for (const folder of normalized.folders) {
        await db.run('INSERT INTO user_library_access (user_id, library_id, mode) VALUES (?, ?, ?)', [userId, folder.libraryId, folder.mode]);
        for (const title of folder.titles) {
          await db.run(
            'INSERT OR IGNORE INTO user_access_titles (user_id, library_id, kind, value) VALUES (?, ?, ?, ?)',
            [userId, folder.libraryId, title.kind, title.value]
          );
        }
      }
    }
    await db.run(
      'UPDATE users SET folder_access = ?, access_version = COALESCE(access_version, 0) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [normalized ? normalized.newFolders : null, userId]
    );
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }
  return normalized;
}

async function normalize(db, access) {
  if (access === null || access === undefined) return null;
  if (typeof access !== 'object' || Array.isArray(access)) throw new AccessError('Access must be an object, or null for everything');
  const newFolders = access.newFolders;
  if (newFolders !== 'all' && newFolders !== 'none') throw new AccessError('newFolders must be "all" or "none"');
  if (!Array.isArray(access.folders)) throw new AccessError('folders must be a list');

  const libraries = new Set((await db.all('SELECT id FROM libraries')).map((row) => row.id));
  const seen = new Set();
  const folders = [];
  let total = 0;
  for (const folder of access.folders) {
    if (!folder || typeof folder !== 'object') throw new AccessError('Each folder needs a libraryId and a mode');
    const { libraryId, mode } = folder;
    if (typeof libraryId !== 'string' || !libraries.has(libraryId)) throw new AccessError('Unknown media folder');
    if (seen.has(libraryId)) throw new AccessError('A media folder is listed twice');
    seen.add(libraryId);
    if (!FOLDER_MODES.includes(mode)) throw new AccessError(`mode must be one of: ${FOLDER_MODES.join(', ')}`);

    const titles = [];
    if (mode === 'only' || mode === 'except') {
      if (!Array.isArray(folder.titles)) throw new AccessError('Choose the titles for "only" and "except"');
      total += folder.titles.length;
      if (total > MAX_ACCESS_TITLES) throw new AccessError(`At most ${MAX_ACCESS_TITLES} titles can be chosen`);
      for (const title of folder.titles) {
        if (!title || (title.kind !== 'item' && title.kind !== 'series') || typeof title.value !== 'string' || !title.value) {
          throw new AccessError('Each chosen title needs a kind (item or series) and a value');
        }
        if (title.kind === 'series' && title.value.length > MAX_SERIES_NAME) throw new AccessError('Series name too long');
        titles.push({ kind: title.kind, value: title.value });
      }
      await checkTitlesExist(db, libraryId, titles);
    }
    folders.push({ libraryId, mode, titles });
  }

  // Everything everywhere, including folders added later, is no limit at all.
  if (newFolders === 'all' && folders.every((folder) => folder.mode === 'all')) return null;
  return { newFolders, folders };
}

// A chosen title must be in that folder now (a series by its exact name), so a typo can't
// quietly let nothing through. Checked in chunks to stay under SQLite's variable limit.
async function checkTitlesExist(db, libraryId, titles) {
  const check = async (kind, values, sql) => {
    for (let i = 0; i < values.length; i += 500) {
      const chunk = values.slice(i, i + 500);
      const found = new Set((await db.all(sql(chunk.map(() => '?').join(',')), [libraryId, ...chunk])).map((row) => row.v));
      const missing = chunk.find((value) => !found.has(value));
      if (missing !== undefined) throw new AccessError(`That ${kind === 'item' ? 'title' : 'series'} isn't in this media folder`);
    }
  };
  const items = [...new Set(titles.filter((t) => t.kind === 'item').map((t) => t.value))];
  const series = [...new Set(titles.filter((t) => t.kind === 'series').map((t) => t.value))];
  await check('item', items, (marks) => `SELECT id AS v FROM items WHERE library_id = ? AND id IN (${marks})`);
  await check('series', series, (marks) => `SELECT DISTINCT series AS v FROM items WHERE library_id = ? AND series IN (${marks})`);
}

// For the admin's picker: a media folder's series (with how many titles) and its titles,
// optionally narrowed by a search or to one series. Extras and missing files left out.
export async function pickerTitles(db, libraryId, { q = '', series = null } = {}) {
  const search = typeof q === 'string' ? q.trim().slice(0, 200) : '';
  const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const present = 'i.library_id = ? AND i.extra_of IS NULL AND i.extra_type IS NULL AND i.missing_since IS NULL';

  if (typeof series === 'string' && series) {
    const titles = await db.all(
      `SELECT i.id, i.title, i.series, i.volume, substr(i.release_date, 1, 4) AS year FROM items i
        WHERE ${present} AND i.series = ? ORDER BY i.volume, i.title COLLATE NOCASE LIMIT ${PICKER_LIMIT * 5}`,
      [libraryId, series]
    );
    return { series: [], titles };
  }

  const seriesRows = await db.all(
    `SELECT i.series AS name, COUNT(*) AS count FROM items i
      WHERE ${present} AND COALESCE(i.series, '') <> ''${search ? " AND i.series LIKE ? ESCAPE '\\'" : ''}
      GROUP BY i.series ORDER BY i.series COLLATE NOCASE LIMIT ${PICKER_LIMIT + 1}`,
    search ? [libraryId, like] : [libraryId]
  );
  // Without a search, the titles outside any series; with one, every matching title.
  const titles = await db.all(
    `SELECT i.id, i.title, i.series, i.volume, substr(i.release_date, 1, 4) AS year FROM items i
      WHERE ${present}${search ? " AND i.title LIKE ? ESCAPE '\\'" : " AND COALESCE(i.series, '') = ''"}
      ORDER BY i.title COLLATE NOCASE LIMIT ${PICKER_LIMIT + 1}`,
    search ? [libraryId, like] : [libraryId]
  );
  return {
    series: seriesRows.slice(0, PICKER_LIMIT),
    titles: titles.slice(0, PICKER_LIMIT),
    more: seriesRows.length > PICKER_LIMIT || titles.length > PICKER_LIMIT
  };
}

// A series renamed or merged: chosen titles follow the new name (scanner and metadata edits).
export async function renameAccessSeries(db, libraryId, oldName, newName) {
  if (!oldName || oldName === newName) return;
  if (newName) {
    await db.run(
      "UPDATE OR IGNORE user_access_titles SET value = ? WHERE kind = 'series' AND library_id = ? AND value = ?",
      [newName, libraryId, oldName]
    );
  }
  await db.run("DELETE FROM user_access_titles WHERE kind = 'series' AND library_id = ? AND value = ?", [libraryId, oldName]);
}

// A series' name is about to be cleared: its titles become loose, so a choice made by series
// is kept as a choice of each title.
export async function expandAccessSeries(db, { libraryId, mediaType, name }) {
  if (!name) return;
  await db.run(
    `INSERT OR IGNORE INTO user_access_titles (user_id, library_id, kind, value)
      SELECT t.user_id, t.library_id, 'item', i.id
        FROM user_access_titles t JOIN items i ON i.library_id = t.library_id AND i.series = t.value
       WHERE t.kind = 'series' AND t.library_id = ? AND t.value = ?${mediaType ? ' AND i.media_type = ?' : ''}`,
    mediaType ? [libraryId, name, mediaType] : [libraryId, name]
  );
}
