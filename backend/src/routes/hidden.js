import express from 'express';
import crypto from 'crypto';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { knownSql, LIBRARY_ID_PATTERN } from '../services/visibility.js';
import { handle } from '../utils/http.js';

// Everything one account has hidden from itself, in one place, for the web app and the
// phone and desktop apps to sync: whole libraries and kids content (stored in preferences),
// series and authors (user_hidden_rules) and single titles (item_visibility).
// GET answers with an ETag and `version`; a client that sends If-None-Match gets 304.

const router = express.Router();
router.use(authenticateToken);

const KINDS = { series: 'series', authors: 'author' };
const ITEM_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_NAME = 500;
const MAX_RULES = 1000;

function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && name.length <= MAX_NAME ? name : null;
}

// '' (every library) unless a valid library id is given.
function cleanLibrary(value) {
  if (value === undefined || value === null || value === '') return '';
  return typeof value === 'string' && LIBRARY_ID_PATTERN.test(value) ? value : null;
}

function ruleJson(row) {
  return {
    id: row.id,
    name: row.value,
    libraryId: row.library_id || null,
    libraryName: row.library_name || null,
    count: row.count ?? 0,
    createdAt: row.created_at
  };
}

// Titles still known to the account (content limits, Kids Mode, global hides) that a rule
// covers. Personal hides are left out of knownSql, so this counts what the rule hides.
async function countFor(db, user, rule) {
  const column = rule.kind === 'series' ? 'i.series' : 'i.author';
  const scope = rule.library_id ? ' AND i.library_id = ?' : '';
  const params = rule.library_id ? [rule.value, rule.library_id] : [rule.value];
  const row = await db.get(
    `SELECT COUNT(*) AS n FROM items i
      WHERE ${column} = ? COLLATE NOCASE${scope} AND i.extra_of IS NULL${knownSql(user, 'i')}`,
    params
  );
  return row?.n || 0;
}

export async function hiddenState(db, user) {
  const prefs = user.preferences && typeof user.preferences === 'object' ? user.preferences : {};
  const rules = await db.all(
    `SELECT r.*, l.name AS library_name FROM user_hidden_rules r
       LEFT JOIN libraries l ON l.id = r.library_id
      WHERE r.user_id = ? ORDER BY r.value COLLATE NOCASE`,
    [user.id]
  );
  for (const rule of rules) rule.count = await countFor(db, user, rule);

  const titles = await db.all(
    `SELECT i.id, i.title, i.author, i.series, i.library_id, i.media_type, v.created_at AS hidden_at
       FROM item_visibility v JOIN items i ON i.id = v.item_id
      WHERE v.user_id = ?${knownSql(user, 'i')}
      ORDER BY v.created_at DESC`,
    [user.id]
  );

  const state = {
    libraries: Array.isArray(prefs.hiddenLibraries) ? prefs.hiddenLibraries.filter((id) => typeof id === 'string') : [],
    hideKids: prefs.hideKids === true,
    series: rules.filter((r) => r.kind === 'series').map(ruleJson),
    authors: rules.filter((r) => r.kind === 'author').map(ruleJson),
    titles: titles.map((row) => ({
      id: row.id,
      title: row.title,
      author: row.author || null,
      series: row.series || null,
      libraryId: row.library_id,
      mediaType: row.media_type,
      hiddenAt: row.hidden_at
    }))
  };
  state.version = crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 16);
  return state;
}

router.get('/', handle(async (req, res) => {
  const db = await getDb();
  const state = await hiddenState(db, req.user);
  res.set('Cache-Control', 'private, no-cache');
  const etag = `"${state.version}"`;
  res.set('ETag', etag);
  const sent = String(req.get('If-None-Match') || '').split(',').map((tag) => tag.trim().replace(/^W\//, ''));
  if (sent.includes(etag) || sent.includes('*')) return res.status(304).end();
  res.json(state);
}));

// Hide a series or an author: { name, libraryId? }. No libraryId = every library, so a
// series hidden in Books is hidden in Audiobooks too. Repeating it is harmless (200).
router.post('/:kind', handle(async (req, res, next) => {
  const kind = Object.hasOwn(KINDS, req.params.kind) ? KINDS[req.params.kind] : null;
  if (!kind) return next();
  const name = cleanName(req.body?.name);
  const libraryId = cleanLibrary(req.body?.libraryId);
  if (!name || libraryId === null) {
    return res.status(400).json({ error: 'Send a name (and optionally a libraryId)' });
  }

  const db = await getDb();
  // Only names the account can see, so hiding can't be used to probe for restricted titles.
  // The stored name takes the library's spelling.
  const column = kind === 'series' ? 'i.series' : 'i.author';
  const scope = libraryId ? ' AND i.library_id = ?' : '';
  const found = await db.get(
    `SELECT ${column} AS value FROM items i
      WHERE ${column} = ? COLLATE NOCASE${scope}${knownSql(req.user, 'i')} LIMIT 1`,
    libraryId ? [name, libraryId] : [name]
  );
  if (!found) {
    return res.status(404).json({ error: kind === 'series' ? 'Series not found' : 'Author not found' });
  }

  const existing = await db.get(
    'SELECT * FROM user_hidden_rules WHERE user_id = ? AND kind = ? AND library_id = ? AND value = ? COLLATE NOCASE',
    [req.user.id, kind, libraryId, found.value]
  );
  if (existing) {
    existing.count = await countFor(db, req.user, existing);
    return res.json({ rule: ruleJson(existing) });
  }

  const total = await db.get('SELECT COUNT(*) AS n FROM user_hidden_rules WHERE user_id = ?', [req.user.id]);
  if (total.n >= MAX_RULES) {
    return res.status(400).json({ error: `You can hide up to ${MAX_RULES} series and authors` });
  }

  const rule = { id: crypto.randomUUID(), user_id: req.user.id, kind, library_id: libraryId, value: found.value };
  await db.run(
    'INSERT OR IGNORE INTO user_hidden_rules (id, user_id, kind, library_id, value) VALUES (?, ?, ?, ?, ?)',
    [rule.id, rule.user_id, rule.kind, rule.library_id, rule.value]
  );
  const saved = await db.get(
    `SELECT r.*, l.name AS library_name FROM user_hidden_rules r LEFT JOIN libraries l ON l.id = r.library_id
      WHERE r.user_id = ? AND r.kind = ? AND r.library_id = ? AND r.value = ? COLLATE NOCASE`,
    [rule.user_id, rule.kind, rule.library_id, rule.value]
  );
  saved.count = await countFor(db, req.user, saved);
  res.status(201).json({ rule: ruleJson(saved) });
}));

// Unhide by rule id, or by the same body as POST (for a client that only kept the name).
router.delete('/:kind{/:id}', handle(async (req, res, next) => {
  const kind = Object.hasOwn(KINDS, req.params.kind) ? KINDS[req.params.kind] : null;
  if (!kind) return next();
  const db = await getDb();
  let result;
  if (req.params.id) {
    result = await db.run('DELETE FROM user_hidden_rules WHERE id = ? AND user_id = ? AND kind = ?', [req.params.id, req.user.id, kind]);
  } else {
    const name = cleanName(req.body?.name);
    const libraryId = cleanLibrary(req.body?.libraryId);
    if (!name || libraryId === null) return res.status(400).json({ error: 'Send a rule id, or a name (and optionally a libraryId)' });
    result = await db.run(
      'DELETE FROM user_hidden_rules WHERE user_id = ? AND kind = ? AND library_id = ? AND value = ? COLLATE NOCASE',
      [req.user.id, kind, libraryId, name]
    );
  }
  if (!result.changes) return res.status(404).json({ error: 'Not hidden' });
  res.json({ message: 'Shown again' });
}));

// Single titles, the same as POST /items/:id/hide and /unhide, here so a client needs only
// this one route family.
router.post('/titles', handle(async (req, res) => {
  const itemId = req.body?.itemId;
  if (typeof itemId !== 'string' || !ITEM_ID_RE.test(itemId)) return res.status(400).json({ error: 'Send an itemId' });
  const db = await getDb();
  const allowed = await db.get(`SELECT 1 FROM items i WHERE i.id = ?${knownSql(req.user, 'i')}`, [itemId]);
  if (!allowed) return res.status(404).json({ error: 'Item not found' });
  await db.run(
    `INSERT INTO item_visibility (item_id, user_id, hidden_by, created_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(item_id, user_id) DO NOTHING`,
    [itemId, req.user.id, req.user.id]
  );
  res.status(201).json({ message: 'Hidden' });
}));

router.delete('/titles/:itemId', handle(async (req, res) => {
  if (!ITEM_ID_RE.test(req.params.itemId)) return res.status(400).json({ error: 'Invalid item id' });
  const db = await getDb();
  const result = await db.run('DELETE FROM item_visibility WHERE item_id = ? AND user_id = ?', [req.params.itemId, req.user.id]);
  if (!result.changes) return res.status(404).json({ error: 'Not hidden' });
  res.json({ message: 'Shown again' });
}));

export default router;
