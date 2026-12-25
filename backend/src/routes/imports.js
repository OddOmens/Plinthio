// Importing from another app: upload its export files, or name the server or account to read,
// for a preview, then confirm it. Everything is the signed-in person's own: their progress,
// ratings, lists and highlights.
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { getDb } from '../config/database.js';
import { config } from '../config/env.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError, ERROR_CODES } from '../errors.js';
import { SOURCES, MAX_FILES, MAX_UPLOAD_BYTES, sourceList, readUploads, readRemote, takes } from '../services/import/index.js';
import { buildPlan, planLists } from '../services/import/plan.js';
import { reconcile } from '../services/import/reconcile.js';
import { logger } from '../services/logger.js';

const router = express.Router();
router.use(authenticateToken);

const RUN_HOURS = 24;
// Uploads wait on disk, in a folder of their own under the cache, so six large files aren't
// all held in memory; each source's own size limit is checked before any is read.
const UPLOADS = path.join(config.cacheDir, 'import');
const upload = multer({
  storage: multer.diskStorage({
    destination(req, file, done) {
      try {
        if (!req.importDir) {
          fs.mkdirSync(UPLOADS, { recursive: true, mode: 0o700 });
          req.importDir = fs.mkdtempSync(path.join(UPLOADS, 'upload-'));
        }
        done(null, req.importDir);
      } catch (err) {
        done(err);
      }
    },
    filename(req, file, done) {
      done(null, crypto.randomUUID());
    }
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_FILES }
});

// A preview opens every EPUB that has highlights, so it is the expensive call.
const planLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => `import:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: ERROR_CODES.P005.message, code: 'P005' }
});

const dropUploads = (req) => {
  if (req.importDir) fs.rmSync(req.importDir, { recursive: true, force: true });
};

function receiveFiles(req, res, next) {
  // Gone when the answer is sent, whatever it was.
  res.on('close', () => dropUploads(req));
  upload.array('files', MAX_FILES)(req, res, (err) => {
    if (!err) return next();
    dropUploads(req);
    if (err instanceof multer.MulterError) return sendError(req, res, 'P512');
    next(err);
  });
}

const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// What the person typed for a server or account import, or the message saying what's missing.
function remoteInput(source, body) {
  if (body.server && typeof body.server === 'object') {
    if (!takes(source, 'server')) return { error: 'This app is imported from files' };
    const url = text(body.server.url, 2000);
    if (!url || !/^https?:\/\/[^\s/]/i.test(url)) return { error: 'Enter the address of your other server, starting with http:// or https://' };
    const server = { url, apiKey: text(body.server.apiKey, 4000), username: text(body.server.username, 200), password: typeof body.server.password === 'string' ? body.server.password.slice(0, 1000) : null };
    if (!server.apiKey && !(server.username && server.password)) return { error: 'Enter an API key, or a username and password' };
    return { input: { server } };
  }
  if (body.username !== undefined) {
    if (!takes(source, 'username')) return { error: 'This app is not imported by username' };
    const username = text(body.username, 100);
    if (!username) return { error: 'Enter the username' };
    return { input: { username } };
  }
  return null;
}

// Also run at startup (config/database.js), so an abandoned preview's highlights don't stay.
async function purgeOldRuns(db) {
  await db.run(`DELETE FROM import_runs WHERE created_at < datetime('now', '-${RUN_HOURS} hours')`);
}

function libraryShape(plan) {
  const entries = [...plan.titles, ...(plan.videos || [])];
  return plan.libraries.map((l) => ({ key: l.key, name: l.name, file: l.file, titles: entries.filter((t) => t.libraries.includes(l.key)).length }));
}

// What confirming needs: a highlight that wasn't placed is only counted, so its text and note
// aren't kept.
function storedPlan(plan) {
  return {
    ...plan,
    titles: plan.titles.map((t) => ({ ...t, highlights: t.highlights.map((h) => (h.cfi ? h : { cfi: null })) }))
  };
}

router.get('/sources', (req, res) => {
  res.json({ sources: sourceList() });
});

// multipart: source, files[] — or JSON: { source, server: { url, apiKey | username, password } }
// or { source, username } → the preview, kept for a day under runId.
router.post('/plan', planLimit, receiveFiles, handle(async (req, res) => {
  const source = String(req.body?.source || '');
  if (!SOURCES[source]) return sendError(req, res, 'P001', { message: 'Choose which app the files come from' });
  const remote = req.files?.length ? null : remoteInput(source, req.body);
  if (remote?.error) return sendError(req, res, 'P001', { message: remote.error });
  if (!remote && !req.files?.length) return sendError(req, res, 'P001', { message: 'Upload the files your other app exported' });
  if (req.files?.length && !takes(source, 'files')) return sendError(req, res, 'P001', { message: 'This app is imported from its server, not from files' });

  const db = await getDb();
  let read;
  try {
    read = remote ? await readRemote(db, req.user, source, remote.input) : await readUploads(source, req.files, { username: req.user.username });
  } catch (err) {
    if (!err.plinthioCode) throw err;
    // What went wrong on the network is for admins: everyone else gets the code's message.
    return sendError(req, res, err.plinthioCode, { err, extra: err.file ? { file: err.file } : undefined });
  } finally {
    dropUploads(req);
  }
  await purgeOldRuns(db);
  const plan = await buildPlan(db, req.user, read.bundle);
  const counts = await reconcile(db, req.user, source, plan);
  const runId = crypto.randomUUID();
  // One preview per person: a new one replaces any not confirmed.
  await db.run('DELETE FROM import_runs WHERE user_id = ?', [req.user.id]);
  await db.run('INSERT INTO import_runs (id, user_id, source, plan) VALUES (?, ?, ?, ?)', [runId, req.user.id, source, JSON.stringify(storedPlan(plan))]);
  res.json({
    runId,
    source,
    files: read.files,
    titles: plan.titles.length + plan.videos.length,
    counts,
    libraries: libraryShape(plan),
    warnings: plan.warnings,
    ...planLists(plan)
  });
}));

// { libraryNames: { [libraryKey]: name } } → what was added. A preview is used once.
router.post('/runs/:id/apply', handle(async (req, res) => {
  const db = await getDb();
  await purgeOldRuns(db);
  const run = await db.get(`SELECT source, plan FROM import_runs WHERE id = ? AND user_id = ? AND created_at >= datetime('now', '-${RUN_HOURS} hours')`,
    [String(req.params.id), req.user.id]);
  if (!run) return sendError(req, res, 'P513');
  const names = req.body?.libraryNames && typeof req.body.libraryNames === 'object' ? req.body.libraryNames : {};
  const plan = JSON.parse(run.plan);

  // The walk reads first; the transaction on the shared connection then only runs the writes.
  const { counts, writes } = await reconcile(db, req.user, run.source, plan, { write: true, libraryNames: names });
  await db.run('BEGIN TRANSACTION');
  try {
    // Two confirms of one preview: the second finds it gone.
    const taken = await db.run('DELETE FROM import_runs WHERE id = ? AND user_id = ?', [String(req.params.id), req.user.id]);
    if (!taken.changes) {
      await db.run('ROLLBACK');
      return sendError(req, res, 'P513');
    }
    for (const [sql, params] of writes) await db.run(sql, params);
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }
  const added = Object.values(counts).reduce((sum, c) => sum + c.add, 0);
  logger.info('import', `${req.user.username} imported ${added} change(s) from ${run.source}`);
  res.json({ counts, libraries: libraryShape(plan) });
}));

router.delete('/runs/:id', handle(async (req, res) => {
  const db = await getDb();
  await purgeOldRuns(db);
  await db.run('DELETE FROM import_runs WHERE id = ? AND user_id = ?', [String(req.params.id), req.user.id]);
  res.json({ ok: true });
}));

export default router;
