// Plinthio's own collections (services/featured.js): seasonal and themed films and shows,
// owned ones to play and the rest as suggestions to request.
import express from 'express';
import crypto from 'crypto';
import { getDb } from '../config/database.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { FEATURED_COLLECTIONS } from '../config/featuredCollections.js';
import {
  featuredDefinition, featuredCollectionFor, featuredIndexFor, featuredHomeFor,
  getFeaturedSettings, saveFeaturedSettings, inSeason
} from '../services/featured.js';

const router = express.Router();
router.use(authenticateToken);

router.get('/', handle(async (req, res) => {
  const db = await getDb();
  res.json(await featuredIndexFor(db, req.user));
}));

// The collections in season, for Home's rows.
router.get('/home', handle(async (req, res) => {
  const db = await getDb();
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 60);
  res.json({ collections: await featuredHomeFor(db, req.user, { limit }) });
}));

// Admin → Features: the switches, and every collection with its season.
router.get('/settings', requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  res.json({
    settings: await getFeaturedSettings(db),
    collections: FEATURED_COLLECTIONS.map((c) => ({
      id: c.id,
      icon: c.icon,
      seasonal: !!c.season,
      inSeason: inSeason(c),
      season: c.season || null,
      titleCount: c.titles.length
    }))
  });
}));

router.put('/settings', requireAdmin, handle(async (req, res) => {
  const body = req.body || {};
  for (const key of ['enabled', 'suggestions']) {
    if (body[key] !== undefined && typeof body[key] !== 'boolean') {
      return res.status(400).json({ error: `${key} must be true or false` });
    }
  }
  if (body.off !== undefined && (!Array.isArray(body.off) || body.off.some((id) => typeof id !== 'string'))) {
    return res.status(400).json({ error: 'off must be a list of collection ids' });
  }
  const db = await getDb();
  res.json({ settings: await saveFeaturedSettings(db, body) });
}));

// One collection, whole. Unknown and switched-off ones answer the same "not found".
async function openCollection(req, res) {
  const def = featuredDefinition(req.params.id);
  const db = await getDb();
  const settings = await getFeaturedSettings(db);
  if (!def || !settings.enabled || settings.off.includes(def.id)) {
    res.status(404).json({ error: 'That collection is not available' });
    return null;
  }
  return { db, def, settings };
}

router.get('/:id', handle(async (req, res) => {
  const open = await openCollection(req, res);
  if (!open) return;
  res.json({ collection: await featuredCollectionFor(open.db, req.user, open.def, { settings: open.settings }) });
}));

// A copy as one of the account's own libraries, to reorder and trim: owned titles as they
// are, suggestions as titles not on the server.
router.post('/:id/save', handle(async (req, res) => {
  const open = await openCollection(req, res);
  if (!open) return;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'A library needs a name' });
  if (name.length > 200) return sendError(req, res, 'P001', { message: 'The name is too long (200 characters at most)' });

  const { db } = open;
  const collection = await featuredCollectionFor(db, req.user, open.def, { settings: open.settings });
  const id = crypto.randomUUID();
  await db.run('BEGIN TRANSACTION');
  try {
    await db.run(
      "INSERT INTO collections (id, user_id, name, description, type, category) VALUES (?, ?, ?, '', 'collection', NULL)",
      [id, req.user.id, name]
    );
    let position = 0;
    for (const entry of collection.entries) {
      if (entry.item) {
        await db.run('INSERT OR IGNORE INTO collection_items (collection_id, item_id, position) VALUES (?, ?, ?)', [id, entry.item.id, position++]);
      } else {
        await db.run(
          `INSERT OR IGNORE INTO list_external_entries
             (id, collection_id, media_type, source, external_id, title, release_date, overview, cover_url, position)
           VALUES (?, ?, ?, 'tmdb', ?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), id, entry.kind === 'show' ? 'show' : 'movie', entry.tmdbId, entry.title,
            entry.releaseDate, entry.overview, entry.posterUrl, position++]
        );
      }
    }
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }
  const saved = await db.get('SELECT * FROM collections WHERE id = ?', [id]);
  saved.pinned_home = !!saved.pinned_home;
  res.status(201).json({ collection: saved });
}));

export default router;
