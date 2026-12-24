// Importing from another app: upload its export files for a preview, then confirm it.
// Everything is the signed-in person's own: their progress, ratings, lists and highlights.
import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError, ERROR_CODES } from '../errors.js';
import { SOURCES, MAX_FILES, MAX_FILE_BYTES, sourceList, readUploads } from '../services/import/index.js';
import { buildPlan, planLists } from '../services/import/plan.js';
import { reconcile } from '../services/import/reconcile.js';
import { logger } from '../services/logger.js';

const router = express.Router();
router.use(authenticateToken);

const RUN_HOURS = 24;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES } });

// A preview opens every EPUB that has highlights, so it is the expensive call.
const planLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => `import:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: ERROR_CODES.P005.message, code: 'P005' }
});

function receiveFiles(req, res, next) {
  upload.array('files', MAX_FILES)(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) return sendError(req, res, 'P512');
    next(err);
  });
}

// Also run at startup (config/database.js), so an abandoned preview's highlights don't stay.
async function purgeOldRuns(db) {
  await db.run(`DELETE FROM import_runs WHERE created_at < datetime('now', '-${RUN_HOURS} hours')`);
}

function libraryShape(plan) {
  return plan.libraries.map((l) => ({ key: l.key, name: l.name, file: l.file, titles: plan.titles.filter((t) => t.libraries.includes(l.key)).length }));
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

// multipart: source, files[] → the preview, kept for a day under runId.
router.post('/plan', planLimit, receiveFiles, handle(async (req, res) => {
  const source = String(req.body?.source || '');
  if (!SOURCES[source]) return sendError(req, res, 'P001', { message: 'Choose which app the files come from' });
  if (!req.files?.length) return sendError(req, res, 'P001', { message: 'Upload the files your other app exported' });

  let read;
  try {
    read = readUploads(source, req.files);
  } catch (err) {
    if (err.plinthioCode) return sendError(req, res, err.plinthioCode, { extra: err.file ? { file: err.file } : undefined });
    throw err;
  }
  const db = await getDb();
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
    titles: plan.titles.length,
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
