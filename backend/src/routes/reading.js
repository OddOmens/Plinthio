// Reading goals, moving a reading history in and out (Goodreads-style CSV), and Hardcover.
import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { accessSql } from '../services/visibility.js';
import {
  readHistoryCsv, indexLibrary, importKey, toCsv, hardcoverMe, hardcoverPushBook
} from '../services/readingImport.js';
import { logger, oneLine } from '../services/logger.js';

const router = express.Router();
router.use(authenticateToken);

const BOOKISH = ['book', 'audiobook', 'manga'];
const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } });

// ── Goals ─────────────────────────────────────────────────────────────────────────────

function yearOf(q) {
  const y = q === undefined ? new Date().getUTCFullYear() : Number(q);
  return Number.isInteger(y) && y >= 1970 && y <= 2200 ? y : null;
}

async function goalFor(db, userId, year) {
  const goal = await db.get('SELECT books, hours FROM reading_goals WHERE user_id = ? AND year = ?', [userId, year]);
  const from = `${year}-01-01 00:00:00`;
  const to = `${year + 1}-01-01 00:00:00`;
  // Each title counts once a year, however often it was finished.
  const finished = await db.get(`
    SELECT COUNT(DISTINCT item_id) AS n FROM play_finishes
    WHERE user_id = ? AND finished_at >= ? AND finished_at < ? AND media_type IN (${BOOKISH.map(() => '?').join(',')})
  `, [userId, from, to, ...BOOKISH]);
  const time = await db.get(`
    SELECT COALESCE(SUM(seconds), 0) AS s FROM play_hours
    WHERE user_id = ? AND hour >= ? AND hour < ? AND media_type IN ('book', 'audiobook', 'manga', 'podcast')
  `, [userId, from, to]);
  const titles = await db.all(`
    SELECT f.item_id, MAX(f.finished_at) AS finished_at, MAX(f.item_title) AS title, MAX(f.media_type) AS media_type
    FROM play_finishes f
    WHERE f.user_id = ? AND f.finished_at >= ? AND f.finished_at < ? AND f.media_type IN (${BOOKISH.map(() => '?').join(',')})
    GROUP BY f.item_id ORDER BY finished_at DESC LIMIT 200
  `, [userId, from, to, ...BOOKISH]);

  // Ahead or behind: what the goal would expect by today, for the current year.
  const now = new Date();
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const share = now.getTime() <= start ? 0 : Math.min((now.getTime() - start) / (end - start), 1);
  return {
    year,
    goal: { books: goal?.books ?? null, hours: goal?.hours ?? null },
    progress: { books: finished.n, hours: Math.round((time.s / 3600) * 10) / 10 },
    expectedByNow: goal?.books ? Math.round(goal.books * share * 10) / 10 : null,
    finished: titles.map((t) => ({ itemId: t.item_id, title: t.title, mediaType: t.media_type, finishedAt: t.finished_at }))
  };
}

router.get('/goal', handle(async (req, res) => {
  const year = yearOf(req.query.year);
  if (!year) return sendError(req, res, 'P001', { message: 'year is not valid' });
  const db = await getDb();
  res.json(await goalFor(db, req.user.id, year));
}));

// { year?, books?, hours? }: null or 0 clears that part of the goal.
router.put('/goal', handle(async (req, res) => {
  const year = yearOf(req.body?.year);
  if (!year) return sendError(req, res, 'P001', { message: 'year is not valid' });
  const num = (v, max) => {
    if (v === null || v === undefined || v === '' || Number(v) === 0) return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
  };
  const books = num(req.body?.books, 10000);
  const hours = num(req.body?.hours, 8760);
  if (books === undefined || hours === undefined || (books !== null && !Number.isInteger(books))) {
    return sendError(req, res, 'P001', { message: 'books must be a whole number and hours a number of hours in a year' });
  }
  const db = await getDb();
  if (books === null && hours === null) {
    await db.run('DELETE FROM reading_goals WHERE user_id = ? AND year = ?', [req.user.id, year]);
  } else {
    await db.run(`
      INSERT INTO reading_goals (user_id, year, books, hours, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, year) DO UPDATE SET books = excluded.books, hours = excluded.hours, updated_at = CURRENT_TIMESTAMP
    `, [req.user.id, year, books, hours]);
  }
  res.json(await goalFor(db, req.user.id, year));
}));

// ── Export ────────────────────────────────────────────────────────────────────────────

// This person's books, audiobooks and manga they've started, finished or rated, plus their
// Read and Listen lists as "to-read", in Goodreads' CSV layout (StoryGraph and Hardcover
// import it too).
router.get('/export.csv', handle(async (req, res) => {
  const db = await getDb();
  const rows = await db.all(`
    SELECT i.id, i.title, i.author, i.isbn, i.publisher, i.release_date, i.total_pages, i.media_type, i.series, i.volume,
      p.is_finished, p.progress_percent, p.updated_at AS progress_at, r.rating,
      (SELECT MAX(finished_at) FROM play_finishes f WHERE f.user_id = ? AND f.item_id = i.id) AS finished_at
    FROM items i
    LEFT JOIN user_progress p ON p.item_id = i.id AND p.user_id = ?
    LEFT JOIN user_ratings r ON r.item_id = i.id AND r.user_id = ?
    WHERE i.media_type IN ('book', 'audiobook', 'manga') AND i.extra_type IS NULL
    AND (p.item_id IS NOT NULL OR r.item_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(req.user, 'i', { includeOffloaded: true })}
    ORDER BY i.title COLLATE NOCASE
  `, [req.user.id, req.user.id, req.user.id, req.user.id]);
  const wanted = await db.all(`
    SELECT le.title, le.author, le.external_id, le.source, le.added_at FROM list_external_entries le
    JOIN collections c ON c.id = le.collection_id
    WHERE c.user_id = ? AND c.type != 'smart'
    AND (c.category IN ('read', 'listen') OR (c.category IS NULL AND le.media_type IN ('book', 'audiobook', 'manga')))
  `, [req.user.id]);
  const wantedItems = await db.all(`
    SELECT i.id, i.title, i.author, i.isbn, ci.added_at FROM collection_items ci
    JOIN collections c ON c.id = ci.collection_id JOIN items i ON i.id = ci.item_id
    WHERE c.user_id = ? AND c.type != 'smart'
    AND (c.category IN ('read', 'listen') OR (c.category IS NULL AND i.media_type IN ('book', 'audiobook', 'manga')))
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(req.user, 'i', { includeOffloaded: true })}
  `, [req.user.id, req.user.id]);

  const date = (v) => (v ? String(v).slice(0, 10).replace(/-/g, '/') : '');
  const header = ['Title', 'Author', 'ISBN', 'ISBN13', 'My Rating', 'Publisher', 'Number of Pages', 'Year Published', 'Date Read', 'Date Added', 'Bookshelves', 'Exclusive Shelf', 'Binding'];
  const out = [header];
  const seen = new Set();
  for (const r of rows) {
    seen.add(r.id);
    const shelf = r.is_finished ? 'read' : (r.progress_percent > 0 ? 'currently-reading' : 'to-read');
    out.push([
      r.title, r.author || '', '', r.isbn ? `="${r.isbn}"` : '', r.rating ? Math.round(r.rating) : 0,
      r.publisher || '', r.total_pages || '', String(r.release_date || '').slice(0, 4),
      r.is_finished ? date(r.finished_at || r.progress_at) : '', date(r.progress_at), shelf, shelf,
      r.media_type === 'audiobook' ? 'Audiobook' : (r.media_type === 'manga' ? 'Comic' : 'ebook')
    ]);
  }
  for (const w of wantedItems) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    out.push([w.title, w.author || '', '', w.isbn ? `="${w.isbn}"` : '', 0, '', '', '', '', date(w.added_at), 'to-read', 'to-read', '']);
  }
  for (const w of wanted) {
    const isbn = w.source === 'import' && /^isbn:/.test(w.external_id) ? w.external_id.slice(5) : '';
    out.push([w.title, w.author || '', '', isbn ? `="${isbn}"` : '', 0, '', '', '', '', date(w.added_at), 'to-read', 'to-read', '']);
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="plinthio-reading-history.csv"');
  res.send(toCsv(out));
}));

// ── Import ────────────────────────────────────────────────────────────────────────────

async function wantList(db, userId) {
  const existing = await db.get("SELECT id FROM collections WHERE user_id = ? AND type = 'readlist' AND category = 'read' AND name = 'Want to Read'", [userId]);
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await db.run("INSERT INTO collections (id, user_id, name, description, type, category) VALUES (?, ?, 'Want to Read', 'Imported from your reading history', 'readlist', 'read')", [id, userId]);
  return id;
}

async function nextPosition(db, collectionId) {
  const row = await db.get(`
    SELECT COALESCE(MAX(position), -1) + 1 AS position FROM (
      SELECT position FROM collection_items WHERE collection_id = ?
      UNION ALL SELECT position FROM list_external_entries WHERE collection_id = ?
    )`, [collectionId, collectionId]);
  return row.position;
}

// A Goodreads / StoryGraph / Hardcover / BookOrbit CSV export: ratings and finished books are
// applied to matching library titles; want-to-read books go on a "Want to Read" list (as
// library titles, or as titles to find when the library doesn't have them). dryRun: true reports what would happen and changes nothing.
router.post('/import', upload.single('file'), handle(async (req, res) => {
  const text = req.file ? req.file.buffer.toString('utf8') : (typeof req.body?.csv === 'string' ? req.body.csv : '');
  if (!text || text.length > MAX_IMPORT_BYTES) return sendError(req, res, 'P509', { message: 'Upload the CSV file your other app exported' });
  const books = readHistoryCsv(text);
  if (!books) return sendError(req, res, 'P509');
  const dryRun = req.body?.dryRun === true || req.body?.dryRun === 'true';

  const db = await getDb();
  const library = await db.all(`
    SELECT i.id, i.title, i.author, i.isbn, i.media_type, i.total_pages, i.duration FROM items i
    WHERE i.media_type IN ('book', 'audiobook', 'manga') AND i.extra_type IS NULL
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(req.user, 'i')}
  `, [req.user.id]);
  const find = indexLibrary(library);
  const summary = { rows: books.length, matched: 0, rated: 0, finished: 0, wantToRead: 0, unmatched: [] };
  let listId = null;

  if (!dryRun) await db.run('BEGIN TRANSACTION');
  try {
    for (const book of books) {
      const hits = find(book);
      if (hits.length) summary.matched++;
      for (const item of hits) {
        if (book.rating) {
          summary.rated++;
          if (!dryRun) {
            await db.run(`INSERT INTO user_ratings (user_id, item_id, rating) VALUES (?, ?, ?)
              ON CONFLICT(user_id, item_id) DO UPDATE SET rating = excluded.rating, updated_at = CURRENT_TIMESTAMP`, [req.user.id, item.id, book.rating]);
          }
        }
        if (book.shelf === 'read') {
          const progress = await db.get('SELECT is_finished FROM user_progress WHERE user_id = ? AND item_id = ?', [req.user.id, item.id]);
          if (!progress?.is_finished) {
            summary.finished++;
            if (!dryRun) {
              await db.run(`INSERT INTO user_progress (user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, updated_at)
                VALUES (?, ?, 0, ?, ?, ?, 100, 1, CURRENT_TIMESTAMP)
                ON CONFLICT(user_id, item_id) DO UPDATE SET progress_percent = 100, is_finished = 1, is_skipped = 0, updated_at = CURRENT_TIMESTAMP`,
              [req.user.id, item.id, item.duration || 0, item.total_pages || 0, item.total_pages || 0]);
              // Dated by the export where it has a date, so last year's books count last year.
              const at = /^\d{4}-\d{2}-\d{2}$/.test(book.dateRead || '') ? `${book.dateRead} 12:00:00` : null;
              await db.run(`INSERT INTO play_finishes (user_id, item_id, media_type, item_title, finished_at, estimated)
                VALUES (?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), 1)`, [req.user.id, item.id, item.media_type, item.title, at]);
            }
          }
        }
      }
      if (book.shelf === 'want') {
        summary.wantToRead++;
        if (!dryRun) {
          listId = listId || await wantList(db, req.user.id);
          if (hits.length) {
            await db.run('INSERT OR IGNORE INTO collection_items (collection_id, item_id, position) VALUES (?, ?, ?)', [listId, hits[0].id, await nextPosition(db, listId)]);
          } else {
            await db.run(`INSERT OR IGNORE INTO list_external_entries (id, collection_id, media_type, source, external_id, title, author, position)
              VALUES (?, ?, 'book', 'import', ?, ?, ?, ?)`, [crypto.randomUUID(), listId, importKey(book), book.title.slice(0, 300), book.author, await nextPosition(db, listId)]);
          }
        }
      } else if (!hits.length && summary.unmatched.length < 200) {
        summary.unmatched.push({ title: book.title, author: book.author, shelf: book.shelf });
      }
    }
    if (!dryRun) await db.run('COMMIT');
  } catch (err) {
    if (!dryRun) await db.run('ROLLBACK');
    throw err;
  }
  summary.dryRun = dryRun;
  summary.listId = listId;
  res.json(summary);
}));

// ── Hardcover ─────────────────────────────────────────────────────────────────────────

async function hardcoverRow(db, userId) {
  return db.get("SELECT * FROM user_integrations WHERE user_id = ? AND service = 'hardcover'", [userId]);
}

const hardcoverShape = (row) => {
  let settings = {};
  try { settings = JSON.parse(row?.settings || '{}'); } catch (e) { /* empty */ }
  return { connected: !!row?.token, username: settings.username || null, lastSyncAt: row?.last_sync_at || null, lastError: row?.last_error || null, syncedCount: Object.keys(settings.synced || {}).length };
};

router.get('/hardcover', handle(async (req, res) => {
  const db = await getDb();
  res.json(hardcoverShape(await hardcoverRow(db, req.user.id)));
}));

// Saves the token after checking it with Hardcover. The token is never sent back.
router.put('/hardcover', handle(async (req, res) => {
  const token = String(req.body?.token || '').trim().replace(/^bearer\s+/i, '');
  if (!token || token.length > 4000) return sendError(req, res, 'P001', { message: 'Paste your Hardcover API token' });
  const me = await hardcoverMe(token);
  const db = await getDb();
  await db.run(`
    INSERT INTO user_integrations (user_id, service, token, settings) VALUES (?, 'hardcover', ?, ?)
    ON CONFLICT(user_id, service) DO UPDATE SET token = excluded.token, settings = excluded.settings, last_error = NULL
  `, [req.user.id, token, JSON.stringify({ username: me.username, synced: {} })]);
  res.json(hardcoverShape(await hardcoverRow(db, req.user.id)));
}));

router.delete('/hardcover', handle(async (req, res) => {
  const db = await getDb();
  await db.run("DELETE FROM user_integrations WHERE user_id = ? AND service = 'hardcover'", [req.user.id]);
  res.json({ connected: false });
}));

// Sends finished books (with their ratings) that have an ISBN and weren't sent before.
export async function syncHardcover(db, userId) {
  const row = await hardcoverRow(db, userId);
  if (!row?.token) return null;
  let settings = {};
  try { settings = JSON.parse(row.settings || '{}'); } catch (e) { /* start over */ }
  settings.synced = settings.synced || {};
  const books = await db.all(`
    SELECT i.id, i.isbn, r.rating, p.is_finished, p.progress_percent, p.updated_at FROM user_progress p
    JOIN items i ON i.id = p.item_id
    LEFT JOIN user_ratings r ON r.item_id = i.id AND r.user_id = p.user_id
    WHERE p.user_id = ? AND i.isbn IS NOT NULL AND i.media_type IN ('book', 'audiobook')
    AND (p.is_finished = 1 OR p.progress_percent > 0)
  `, [userId]);
  let sent = 0;
  let unknown = 0;
  let lastError = null;
  // Up to 200 calls a run; books already sent as they are now don't count toward that.
  const stampOf = (b) => `${b.is_finished ? 'read' : 'reading'}:${b.rating || 0}`;
  const pending = books.filter((b) => settings.synced[b.id] !== stampOf(b));
  for (const b of pending.slice(0, 200)) {
    const status = b.is_finished ? 'read' : 'reading';
    const stamp = stampOf(b);
    try {
      if (await hardcoverPushBook(row.token, { isbn: b.isbn, status, rating: b.rating })) {
        settings.synced[b.id] = stamp;
        sent++;
      } else unknown++;
    } catch (err) {
      lastError = err.message;
      break;
    }
  }
  await db.run("UPDATE user_integrations SET settings = ?, last_sync_at = CURRENT_TIMESTAMP, last_error = ? WHERE user_id = ? AND service = 'hardcover'",
    [JSON.stringify(settings), lastError, userId]);
  if (lastError) logger.warn('hardcover', `Sync stopped: ${oneLine(lastError)}`);
  return { sent, unknown, error: lastError };
}

router.post('/hardcover/sync', handle(async (req, res) => {
  const db = await getDb();
  const result = await syncHardcover(db, req.user.id);
  if (!result) return sendError(req, res, 'P001', { message: 'Connect Hardcover first' });
  res.json({ ...result, ...hardcoverShape(await hardcoverRow(db, req.user.id)) });
}));

let hardcoverTimer = null;
// Every few hours, everyone connected is synced.
export function initHardcoverSync() {
  if (hardcoverTimer) return;
  hardcoverTimer = setInterval(async () => {
    try {
      const db = await getDb();
      for (const { user_id: userId } of await db.all("SELECT user_id FROM user_integrations WHERE service = 'hardcover' AND token IS NOT NULL")) {
        await syncHardcover(db, userId).catch(() => {});
      }
    } catch (e) { /* next time */ }
  }, 4 * 60 * 60 * 1000);
  hardcoverTimer.unref();
}

export default router;
