import express from 'express';
import crypto from 'crypto';
import { getDb } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { handle, serverError } from '../utils/http.js';
import { sendError } from '../errors.js';
import { shapeItems } from '../services/itemView.js';
import { accessSql, knownSql } from '../services/visibility.js';
import { ALL_MEDIA_TYPES, LIST_CATEGORIES, categoryForMediaType, categoryFits } from '../config/mediaTypes.js';
import { matchLibraryTitles, latestRequestStatuses } from '../services/listMatching.js';
import { validateRules, evaluateRules, parseStoredRules, RulesError } from '../services/smartCollections.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/', handle(async (req, res) => {
  const userId = req.user.id;
  const { type, category } = req.query;
  const db = await getDb();
  const params = [userId];
  if (type) params.push(type);
  if (category) params.push(category);
  // External entries (titles picked from a metadata search) count toward a list's size too.
  const collections = await db.all(`
      SELECT
        c.*,
        COUNT(ci.item_id)
          + (SELECT COUNT(*) FROM list_external_entries le WHERE le.collection_id = c.id) as item_count,
        MIN(ci.item_id) as sample_item_id
      FROM collections c
      LEFT JOIN collection_items ci ON c.id = ci.collection_id
      WHERE c.user_id = ?
      ${type ? "AND COALESCE(c.type, 'collection') = ?" : ''}
      ${category ? 'AND c.category = ?' : ''}
      GROUP BY c.id
      ORDER BY c.name ASC
    `, params);

  // Smart lists hold no rows: their size and artwork come from running their rules.
  // media_types says what each library holds right now, for filtering libraries by kind.
  for (const c of collections) {
    if (c.type !== 'smart') continue;
    c.rules = parseStoredRules(c.rules);
    const rows = c.rules ? await evaluateRules(db, c.rules, req.user) : [];
    c.item_count = rows.length;
    c.sample_item_id = rows[0]?.id || null;
    c.previews = rows.slice(0, 4).map((r) => ({ item: { id: r.id, updated_at: r.updated_at, cover_path: r.cover_path, offloaded: false } }));
    c.media_types = [...new Set(rows.map((r) => r.media_type))];
  }
  for (const c of collections) c.pinned_home = !!c.pinned_home;

  // Card artwork: library items give an id (+ updated_at to version the URL), external a URL.
  const manual = collections.filter((c) => c.type !== 'smart');
  if (manual.length) {
    const ids = manual.map((c) => c.id);
    const marks = ids.map(() => '?').join(', ');
    const [items, externals] = await Promise.all([
      db.all(`
          SELECT ci.collection_id, ci.position, ci.added_at, i.id, i.updated_at, i.cover_path, i.offloaded_at, i.media_type
          FROM collection_items ci JOIN items i ON i.id = ci.item_id
          WHERE ci.collection_id IN (${marks})
          AND NOT EXISTS (
            SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
          )${accessSql(req.user, 'i', { includeOffloaded: true })}
        `, [...ids, userId]),
      db.all(`SELECT collection_id, position, added_at, cover_url, media_type FROM list_external_entries WHERE collection_id IN (${marks})`, ids)
    ]);
    const byList = new Map(ids.map((id) => [id, []]));
    for (const it of items) byList.get(it.collection_id).push({ position: it.position, added_at: it.added_at, mediaType: it.media_type, item: { id: it.id, updated_at: it.updated_at, cover_path: it.cover_path, offloaded: !!it.offloaded_at } });
    for (const ext of externals) byList.get(ext.collection_id).push({ position: ext.position, added_at: ext.added_at, mediaType: ext.media_type, coverUrl: ext.cover_url || null, external: true });
    for (const c of manual) {
      const entries = byList.get(c.id);
      c.media_types = [...new Set(entries.map((e) => e.mediaType))];
      c.previews = entries
        .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || String(a.added_at).localeCompare(String(b.added_at)))
        .slice(0, 4)
        .map(({ item, coverUrl, external }) => (item ? { item } : { coverUrl, external }));
    }
  }

  res.json({ collections });
}));

// All collections with items, plus an "Unorganized" section for the rest.
router.get('/all-grouped', handle(async (req, res) => {
  const userId = req.user.id;
  const { mediaType } = req.query;

  const db = await getDb();

  // Every library, as the side bar lists them. Only the ones filled by hand keep their titles out
  // of the catch-all group: a smart one's titles are picked by rules and may change any time.
  const collections = await db.all(
    "SELECT * FROM collections WHERE user_id = ? AND COALESCE(type, 'collection') <> 'smart' ORDER BY name COLLATE NOCASE ASC",
    [userId]
  );
  const smartLibraries = await db.all(
    "SELECT * FROM collections WHERE user_id = ? AND type = 'smart' ORDER BY name COLLATE NOCASE ASC",
    [userId]
  );

  // Every collection's items in one query, grouped here.
  const groupedCollections = [];
  if (collections.length > 0) {
    const placeholders = collections.map(() => '?').join(', ');
    let itemsQuery = `
        SELECT ci.collection_id, i.*, p.current_time, p.current_page, p.progress_percent, p.is_finished
        FROM collection_items ci
        JOIN items i ON ci.item_id = i.id
        LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
        WHERE ci.collection_id IN (${placeholders})
        AND NOT EXISTS (
          SELECT 1 FROM item_visibility v
          WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
        )${accessSql(req.user, 'i')}
      `;
    const params = [userId, ...collections.map((c) => c.id), userId];
    if (mediaType && mediaType !== 'all') {
      itemsQuery += ' AND i.media_type = ?';
      params.push(mediaType);
    }
    itemsQuery += ' ORDER BY ci.position ASC, ci.added_at ASC';

    const rows = await db.all(itemsQuery, params);
    await shapeItems(db, rows, req.user);
    const itemsByCollection = new Map(collections.map((c) => [c.id, []]));
    for (const row of rows) {
      const { collection_id: collectionId, ...item } = row;
      itemsByCollection.get(collectionId)?.push(item);
    }

    for (const col of collections) {
      groupedCollections.push({
        id: col.id,
        name: col.name,
        description: col.description,
        type: col.type || 'collection',
        category: col.category,
        isDefault: false,
        items: itemsByCollection.get(col.id) || []
      });
    }
  }

  for (const col of smartLibraries) {
    const rules = parseStoredRules(col.rules);
    let items = rules ? await evaluateRules(db, rules, req.user) : [];
    if (mediaType && mediaType !== 'all') items = items.filter((item) => item.media_type === mediaType);
    await shapeItems(db, items, req.user);
    groupedCollections.push({
      id: col.id,
      name: col.name,
      description: col.description,
      type: 'smart',
      category: col.category,
      isDefault: false,
      items
    });
  }
  groupedCollections.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  // Visible items in none of this user's collections.
  let unorgQuery = `
      SELECT i.*, p.current_time, p.current_page, p.progress_percent, p.is_finished
      FROM items i
      LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
      WHERE i.extra_type IS NULL AND i.media_type != 'music'
      AND i.id NOT IN (
        SELECT ci.item_id FROM collection_items ci
        JOIN collections c ON ci.collection_id = c.id
        WHERE c.user_id = ? AND COALESCE(c.type, 'collection') <> 'smart'
      )
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i')}
    `;
  const unorgParams = [userId, userId, userId];
  if (mediaType && mediaType !== 'all') {
    unorgQuery += ' AND i.media_type = ?';
    unorgParams.push(mediaType);
  }
  unorgQuery += ' ORDER BY i.title ASC';

  const unorganizedItems = await db.all(unorgQuery, unorgParams);
  await shapeItems(db, unorganizedItems, req.user);

  groupedCollections.push({
    id: 'unorganized',
    name: 'Unorganized',
    description: 'Media titles not assigned to any custom folder',
    isDefault: true,
    items: unorganizedItems
  });

  res.json({ collections: groupedCollections });
}));

router.post('/', async (req, res) => {
  const userId = req.user.id;
  const { name, description, type } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'A library needs a name' });
  }
  if (type && !['collection', 'readlist', 'smart'].includes(type)) {
    return res.status(400).json({ error: 'Type must be collection, readlist or smart' });
  }
  if (String(name).trim().length > 200) {
    return sendError(req, res, 'P001', { message: 'The name is too long (200 characters at most)' });
  }
  // The category is a library's media scope; 'all' (or none, on a 'collection') means any media.
  // Older clients send no category for a list or smart list; theirs were reading orders.
  // A smart list's category only groups it: its rules pick the titles.
  const wanted = req.body.category;
  const anyMedia = wanted === 'all' || ((type || 'collection') === 'collection' && (wanted === undefined || wanted === null || wanted === ''));
  let kind = type || 'collection';
  // A readlist can't keep an empty category (startup fills it in as 'read'), so a list for any
  // media is stored as a 'collection', which has every ability a readlist has.
  if (kind === 'readlist' && wanted === 'all') kind = 'collection';
  const category = anyMedia ? null : (wanted || 'read');
  if (category && !LIST_CATEGORIES[category]) {
    return res.status(400).json({ error: `Category must be one of: all, ${Object.keys(LIST_CATEGORIES).join(', ')}` });
  }
  let rules = null;
  if (kind === 'smart') {
    try {
      rules = validateRules(req.body.rules || {});
    } catch (err) {
      if (err instanceof RulesError) return sendError(req, res, 'P508', { message: err.message });
      throw err;
    }
  }

  try {
    const db = await getDb();
    const id = crypto.randomUUID();
    await db.run(
      `INSERT INTO collections (id, user_id, name, description, type, category, rules, pinned_home) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, String(name).trim(), String(description || '').trim(), kind, category, rules ? JSON.stringify(rules) : null, req.body.pinnedHome === true ? 1 : 0]
    );

    const collection = await db.get('SELECT * FROM collections WHERE id = ?', [id]);
    collection.rules = rules;
    collection.pinned_home = !!collection.pinned_home;
    res.status(201).json({ message: 'Library created', collection });
  } catch (err) {
    serverError(req, res, err);
  }
});

// What a smart list's rules would hold, while they're being edited. Nothing is saved.
router.post('/smart/preview', handle(async (req, res) => {
  let rules;
  try {
    rules = validateRules(req.body.rules || {});
  } catch (err) {
    if (err instanceof RulesError) return sendError(req, res, 'P508', { message: err.message });
    throw err;
  }
  const db = await getDb();
  const all = await evaluateRules(db, rules, req.user);
  const items = all.slice(0, 60);
  await shapeItems(db, items, req.user);
  res.json({ count: all.length, items });
}));

// Lists and smart lists pinned to Home, in their Home order, each with its first titles.
router.get('/home', handle(async (req, res) => {
  const db = await getDb();
  const lists = await db.all(`
    SELECT * FROM collections WHERE user_id = ? AND pinned_home = 1
    ORDER BY COALESCE(home_position, 1e9) ASC, name COLLATE NOCASE ASC
  `, [req.user.id]);
  const perList = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 60);
  const shelves = [];
  for (const list of lists) {
    let items;
    if (list.type === 'smart') {
      list.rules = parseStoredRules(list.rules);
      items = list.rules ? await evaluateRules(db, list.rules, req.user, { limit: perList }) : [];
    } else {
      items = await db.all(`
        SELECT i.*, p.current_time, p.current_page, p.progress_percent, p.is_finished,
          p.cfi as current_page_cfi, COALESCE(p.is_skipped, 0) as is_skipped
        FROM collection_items ci
        JOIN items i ON ci.item_id = i.id
        LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
        WHERE ci.collection_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
        )${accessSql(req.user, 'i')}
        ORDER BY ci.position ASC, ci.added_at ASC
        LIMIT ?
      `, [req.user.id, list.id, req.user.id, perList]);
    }
    await shapeItems(db, items, req.user);
    list.pinned_home = true;
    shelves.push({ collection: list, items });
  }
  res.json({ shelves });
}));

// Which libraries a title from an external search is already in (by source and id), among
// the ones filled by hand that take its media type. entry_id is what DELETE /:id/external takes.
router.get('/for-external', handle(async (req, res) => {
  const { source, externalId, mediaType } = req.query;
  if (!source || !externalId || !mediaType) {
    return res.status(400).json({ error: 'source, externalId and mediaType are required' });
  }
  const db = await getDb();
  const rows = await db.all(`
      SELECT c.id, c.name, COALESCE(c.type, 'collection') as type, c.category,
        le.id as entry_id,
        CASE WHEN le.id IS NOT NULL THEN 1 ELSE 0 END as in_collection
      FROM collections c
      LEFT JOIN list_external_entries le ON le.collection_id = c.id AND le.source = ? AND le.external_id = ?
      WHERE c.user_id = ?
      AND COALESCE(c.type, 'collection') <> 'smart'
      AND (c.category IS NULL OR c.category = ?)
      ORDER BY c.name COLLATE NOCASE ASC
    `, [String(source), String(externalId), req.user.id, categoryForMediaType(String(mediaType))]);
  res.json({ folders: rows });
}));

// Rename, describe, change a smart list's rules, or pin a list to Home.
router.put('/:id', handle(async (req, res) => {
  const db = await getDb();
  const collection = await db.get('SELECT * FROM collections WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!collection) return sendError(req, res, 'P500');

  const sets = [];
  const params = [];
  if (req.body.name !== undefined) {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name) return sendError(req, res, 'P001', { message: 'A name is required' });
    if (name.length > 200) return sendError(req, res, 'P001', { message: 'The name is too long (200 characters at most)' });
    sets.push('name = ?');
    params.push(name);
  }
  if (req.body.description !== undefined) {
    sets.push('description = ?');
    params.push(String(req.body.description || '').trim().slice(0, 2000));
  }
  if (req.body.rules !== undefined) {
    if (collection.type !== 'smart') return sendError(req, res, 'P508', { message: 'Only a smart library has rules' });
    try {
      sets.push('rules = ?');
      params.push(JSON.stringify(validateRules(req.body.rules)));
    } catch (err) {
      if (err instanceof RulesError) return sendError(req, res, 'P508', { message: err.message });
      throw err;
    }
  }
  if (req.body.pinnedHome !== undefined) {
    sets.push('pinned_home = ?');
    params.push(req.body.pinnedHome ? 1 : 0);
    if (req.body.pinnedHome && !collection.pinned_home && req.body.homePosition === undefined) {
      const last = await db.get('SELECT COALESCE(MAX(home_position), -1) + 1 AS next FROM collections WHERE user_id = ? AND pinned_home = 1', [req.user.id]);
      sets.push('home_position = ?');
      params.push(last.next);
    }
  }
  if (req.body.homePosition !== undefined) {
    const pos = Number(req.body.homePosition);
    if (!Number.isInteger(pos) || pos < 0 || pos > 10000) return sendError(req, res, 'P001', { message: 'homePosition must be a whole number' });
    sets.push('home_position = ?');
    params.push(pos);
  }
  if (!sets.length) return sendError(req, res, 'P001', { message: 'Nothing to change' });

  await db.run(`UPDATE collections SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...params, collection.id]);
  const updated = await db.get('SELECT * FROM collections WHERE id = ?', [collection.id]);
  updated.pinned_home = !!updated.pinned_home;
  if (updated.type === 'smart') updated.rules = parseStoredRules(updated.rules);
  res.json({ collection: updated });
}));

router.get('/:id', handle(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;

  const db = await getDb();
  const collection = await db.get('SELECT * FROM collections WHERE id = ? AND user_id = ?', [id, userId]);
  if (!collection) {
    return sendError(req, res, 'P500');
  }
  collection.pinned_home = !!collection.pinned_home;

  if (collection.type === 'smart') {
    collection.rules = parseStoredRules(collection.rules);
    const rows = collection.rules ? await evaluateRules(db, collection.rules, req.user) : [];
    await shapeItems(db, rows, req.user);
    return res.json({
      collection,
      items: rows,
      entries: rows.map((item, position) => ({ kind: 'item', id: item.id, position, item }))
    });
  }

  const items = await db.all(`
      SELECT
        i.*,
        p.current_time,
        p.current_page,
        p.progress_percent,
        p.is_finished,
        ci.added_at as collection_added_at,
        ci.position as collection_position
      FROM collection_items ci
      JOIN items i ON ci.item_id = i.id
      LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
      WHERE ci.collection_id = ?
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i', { includeOffloaded: true })}
      ORDER BY ci.position ASC, ci.added_at ASC
    `, [userId, id, userId]);

  await shapeItems(db, items, req.user);

  // `items` is library-only; `entries` merges library items and external titles in order.
  const externals = await db.all(
    'SELECT * FROM list_external_entries WHERE collection_id = ? ORDER BY position ASC, added_at ASC',
    [id]
  );
  const [matches, requestStatuses] = await Promise.all([
    matchLibraryTitles(db, req.user, externals),
    latestRequestStatuses(db, externals)
  ]);
  const entries = [
    ...items.map((item) => ({ kind: 'item', id: item.id, position: item.collection_position, item })),
    ...externals.map((ext) => ({
      kind: 'external',
      id: ext.id,
      position: ext.position,
      external: {
        ...ext,
        library_item: matches.get(ext.id) || null,
        request_status: requestStatuses.get(`${ext.source}:${ext.external_id}`) || null
      }
    }))
  ].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));

  res.json({ collection, items, entries });
}));

router.delete('/:id', handle(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;

  const db = await getDb();
  const result = await db.run('DELETE FROM collections WHERE id = ? AND user_id = ?', [id, userId]);
  if (result.changes === 0) {
    return sendError(req, res, 'P500');
  }
  res.json({ message: 'Library deleted' });
}));

router.post('/:id/items', handle(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;
  const { itemId } = req.body;

  if (!itemId) {
    return res.status(400).json({ error: 'Item ID is required' });
  }

  const db = await getDb();
  const collection = await db.get('SELECT id, type, category FROM collections WHERE id = ? AND user_id = ?', [id, userId]);
  if (!collection) {
    return sendError(req, res, 'P500');
  }
  if (collection.type === 'smart') {
    return sendError(req, res, 'P508', { message: 'A smart library picks its own titles: change its rules instead' });
  }

  // Reject unknown or hidden ids, or they'd sit unseen in collection_items forever.
  const item = await db.get(`
      SELECT i.id, i.media_type FROM items i
      WHERE i.id = ?
      AND NOT EXISTS (
        SELECT 1 FROM item_visibility v
        WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
      )${accessSql(req.user, 'i', { includeOffloaded: true })}
    `, [itemId, userId]);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  if (!categoryFits(collection.category, item.media_type)) {
    return sendError(req, res, 'P501', { message: `This library only holds ${collection.category}` });
  }

  // New items go at the end of the reading order.
  await db.run(`
      INSERT OR IGNORE INTO collection_items (collection_id, item_id, position)
      VALUES (?, ?, ?)
    `, [id, itemId, await nextPosition(db, id)]);

  res.json({ message: 'Added to library' });
}));

// Takes the full ordered list and renumbers, so the client sends what it shows.
router.put('/:id/reorder', handle(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;
  // `entries` ([{ kind: 'item' | 'external', id }]) for mixed lists; `itemIds` from older clients.
  const entries = Array.isArray(req.body.entries)
    ? req.body.entries
    : Array.isArray(req.body.itemIds) ? req.body.itemIds.map((itemId) => ({ kind: 'item', id: itemId })) : null;

  if (!entries) {
    return res.status(400).json({ error: 'entries must be an array of { kind, id }' });
  }

  const db = await getDb();
  const collection = await db.get('SELECT id FROM collections WHERE id = ? AND user_id = ?', [id, userId]);
  if (!collection) {
    return sendError(req, res, 'P500');
  }

  await db.run('BEGIN TRANSACTION');
  try {
    for (const [position, entry] of entries.entries()) {
      await db.run(
        entry?.kind === 'external'
          ? 'UPDATE list_external_entries SET position = ? WHERE collection_id = ? AND id = ?'
          : 'UPDATE collection_items SET position = ? WHERE collection_id = ? AND item_id = ?',
        [position, id, entry?.id]
      );
    }
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }

  res.json({ message: 'Reading order saved' });
}));

router.delete('/:id/items/:itemId', handle(async (req, res) => {
  const userId = req.user.id;
  const { id, itemId } = req.params;

  const db = await getDb();
  const collection = await db.get('SELECT id FROM collections WHERE id = ? AND user_id = ?', [id, userId]);
  if (!collection) {
    return sendError(req, res, 'P500');
  }

  await db.run('DELETE FROM collection_items WHERE collection_id = ? AND item_id = ?', [id, itemId]);
  res.json({ message: 'Removed from library' });
}));

const EXTERNAL_TEXT_LIMITS = { title: 300, subtitle: 300, author: 300, releaseDate: 40, overview: 4000, coverUrl: 1000 };

function clip(value, max) {
  if (value === undefined || value === null || value === '') return null;
  return String(value).slice(0, max);
}

// Add a title from an external metadata search, for things the library doesn't have yet.
router.post('/:id/external', handle(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;
  const { mediaType, source, externalId, title } = req.body;

  if (!mediaType || !source || !externalId || !title) {
    return res.status(400).json({ error: 'mediaType, source, externalId and title are required' });
  }
  // Cover art is rendered straight from the provider, so only accept https URLs.
  const coverUrl = typeof req.body.coverUrl === 'string' && /^https:\/\//.test(req.body.coverUrl)
    ? req.body.coverUrl
    : null;

  const db = await getDb();
  const collection = await db.get(
    "SELECT id, category FROM collections WHERE id = ? AND user_id = ? AND COALESCE(type, 'collection') <> 'smart'",
    [id, userId]
  );
  if (!collection) {
    return sendError(req, res, 'P500');
  }
  // With no category to check against, the type still has to be one the app can show.
  if (!collection.category && !ALL_MEDIA_TYPES.includes(mediaType)) {
    return res.status(400).json({ error: `mediaType must be one of: ${ALL_MEDIA_TYPES.join(', ')}` });
  }
  if (!categoryFits(collection.category, mediaType)) {
    return sendError(req, res, 'P501', { message: `This library only holds ${collection.category}` });
  }

  const entryId = crypto.randomUUID();
  const result = await db.run(`
      INSERT OR IGNORE INTO list_external_entries
        (id, collection_id, media_type, source, external_id, title, subtitle, author, release_date, overview, cover_url, position)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
    entryId, id, mediaType, clip(source, 40), clip(externalId, 200),
    clip(title, EXTERNAL_TEXT_LIMITS.title),
    clip(req.body.subtitle, EXTERNAL_TEXT_LIMITS.subtitle),
    clip(req.body.author, EXTERNAL_TEXT_LIMITS.author),
    clip(req.body.releaseDate, EXTERNAL_TEXT_LIMITS.releaseDate),
    clip(req.body.overview, EXTERNAL_TEXT_LIMITS.overview),
    clip(coverUrl, EXTERNAL_TEXT_LIMITS.coverUrl),
    await nextPosition(db, id)
  ]);

  if (result.changes === 0) {
    return sendError(req, res, 'P502');
  }
  res.status(201).json({ message: 'Added to library', id: entryId });
}));

router.delete('/:id/external/:entryId', handle(async (req, res) => {
  const userId = req.user.id;
  const { id, entryId } = req.params;

  const db = await getDb();
  const collection = await db.get('SELECT id FROM collections WHERE id = ? AND user_id = ?', [id, userId]);
  if (!collection) {
    return sendError(req, res, 'P500');
  }

  await db.run('DELETE FROM list_external_entries WHERE collection_id = ? AND id = ?', [id, entryId]);
  res.json({ message: 'Removed from library' });
}));

// Library items and external titles share one position space per list.
async function nextPosition(db, collectionId) {
  const row = await db.get(`
    SELECT COALESCE(MAX(position), -1) + 1 AS position FROM (
      SELECT position FROM collection_items WHERE collection_id = ?
      UNION ALL
      SELECT position FROM list_external_entries WHERE collection_id = ?
    )
  `, [collectionId, collectionId]);
  return row.position;
}

// Which libraries a title is already in, among the ones filled by hand that take it.
router.get('/for-item/:itemId', handle(async (req, res) => {
  const userId = req.user.id;
  const { itemId } = req.params;

  const db = await getDb();
  // Hidden titles answer "not found", so this can't confirm they exist.
  const item = await db.get(`SELECT i.media_type FROM items i WHERE i.id = ?${knownSql(req.user, 'i')}`, [itemId]);
  if (!item) return sendError(req, res, 'P300');
  // Only libraries this kind of title fits (no "Read" library for a movie); one with no
  // category takes anything.
  const category = categoryForMediaType(item.media_type);
  const rows = await db.all(`
      SELECT c.id, c.name, COALESCE(c.type, 'collection') as type, c.category,
        CASE WHEN ci.item_id IS NOT NULL THEN 1 ELSE 0 END as in_collection
      FROM collections c
      LEFT JOIN collection_items ci ON c.id = ci.collection_id AND ci.item_id = ?
      WHERE c.user_id = ?
      AND COALESCE(c.type, 'collection') <> 'smart'
      AND (c.category IS NULL OR c.category = ?)
      ORDER BY COALESCE(c.type, 'collection') ASC, c.name ASC
    `, [itemId, userId, category]);

  res.json({ folders: rows });
}));

export default router;
