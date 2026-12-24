import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { accessSql, isLimitedAccount } from '../services/visibility.js';
import { evaluateRules, parseStoredRules } from '../services/smartCollections.js';
import { setSetting } from '../services/settings.js';
import { logger, oneLineError } from '../services/logger.js';
import {
  NAV_DEFAULTS_KEY, NavigationError, effectiveNavigation, loadNavigationDefaults, normalizeNavigationDefaults,
  storedNavigationDefaults
} from '../services/navigation.js';

const router = express.Router();
router.use(authenticateToken);

const LIBRARY_MEDIA_TYPES = {
  audiobooks: 'audiobook', manga: 'manga', books: 'book', shows: 'show', movies: 'movie', anime: 'anime', podcasts: 'podcast'
};

// The media folders are still sent, though the side bar no longer lists them: the shelf names
// the one it's narrowed to from them.
// Every page asks for this, so counts are kept briefly per person. The key holds whatever
// changes what they may see, so hiding a media folder or a rating limit shows at once; scans
// and list edits show within the window, or straight away with ?fresh=1.
const COUNTS_MS = 30 * 1000;
const counts = new Map();

// Smart lists are counted by running their rules, too slow for every page: the last count
// is served while a fresh one runs in the background, and null until there is one.
const SMART_MS = 5 * 60 * 1000;
const smartCounts = new Map();
const smartRunning = new Set();

function accessKey(user) {
  const prefs = user.preferences || {};
  return JSON.stringify([
    user.role, user.kids_mode, user.max_age_rating, user.allow_unrated,
    prefs.hiddenLibraries || null, prefs.hideKids === true
  ]);
}

const NOT_HIDDEN = `NOT EXISTS (
    SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
  )`;

async function loadCounts(db, user) {
  // Counted the way the shelf groups them: a series once, a title outside one on its own.
  const rows = await db.all(`
    SELECT i.library_id, i.media_type,
      COUNT(DISTINCT CASE WHEN COALESCE(i.series, '') <> '' THEN i.series END)
        + SUM(CASE WHEN COALESCE(i.series, '') = '' THEN 1 ELSE 0 END) AS count
    FROM items i
    WHERE i.extra_type IS NULL AND ${NOT_HIDDEN}${accessSql(user, 'i')}
    GROUP BY i.library_id, i.media_type
  `, [user.id]);

  const byLibrary = new Map();
  const mediaTypes = {};
  for (const row of rows) {
    byLibrary.set(row.library_id, (byLibrary.get(row.library_id) || 0) + row.count);
    mediaTypes[row.media_type] = (mediaTypes[row.media_type] || 0) + row.count;
  }

  const prefs = user.preferences || {};
  const hiddenLibraries = new Set(Array.isArray(prefs.hiddenLibraries) ? prefs.hiddenLibraries : []);
  const limited = isLimitedAccount(user);
  const hideKids = prefs.hideKids === true && !(user.kids_mode === 1 || user.kids_mode === true);
  const libraryRows = await db.all('SELECT id, name, type, kids_allowed FROM libraries ORDER BY name COLLATE NOCASE ASC');
  const libraries = [];
  for (const lib of libraryRows) {
    const count = byLibrary.get(lib.id) || 0;
    if (hiddenLibraries.has(lib.id) || (hideKids && lib.kids_allowed)) continue;
    // A restricted account isn't told about libraries it can see nothing in (as GET /libraries).
    if (limited && !count) continue;
    libraries.push({ id: lib.id, name: lib.name, type: lib.type, mediaType: LIBRARY_MEDIA_TYPES[lib.type] || null, count });
  }

  // Folders ('collection') leave out offloaded titles as the shelf does; lists keep them.
  const listRows = await db.all(`
    SELECT c.id, c.name, COALESCE(c.type, 'collection') AS type, c.category, c.rules, c.pinned_home,
      (SELECT COUNT(*) FROM collection_items ci JOIN items i ON i.id = ci.item_id
        WHERE ci.collection_id = c.id AND ${NOT_HIDDEN}
          AND (COALESCE(c.type, 'collection') <> 'collection' OR i.offloaded_at IS NULL)${accessSql(user, 'i', { includeOffloaded: true })}
      ) + (SELECT COUNT(*) FROM list_external_entries le WHERE le.collection_id = c.id) AS count
    FROM collections c
    WHERE c.user_id = ?
    ORDER BY c.name COLLATE NOCASE ASC
  `, [user.id, user.id]);
  const lists = listRows.map(({ pinned_home: pinned, ...list }) => ({ ...list, pinnedHome: !!pinned }));

  return { libraries, mediaTypes, lists };
}

function refreshSmartCounts(user, lists, key) {
  if (smartRunning.has(user.id)) return;
  smartRunning.add(user.id);
  setImmediate(async () => {
    try {
      const db = await getDb();
      const entry = { key, at: Date.now(), lists: new Map() };
      for (const list of lists) {
        const rules = parseStoredRules(list.rules);
        const rows = rules ? await evaluateRules(db, rules, user) : [];
        entry.lists.set(list.id, { rules: list.rules, count: rows.length });
      }
      smartCounts.set(user.id, entry);
    } catch (err) {
      logger.warn('nav', `Couldn't count smart lists: ${oneLineError(err)}`);
    } finally {
      smartRunning.delete(user.id);
    }
  });
}

// Smart list counts from the last background run, when it was for these rules and access.
function withSmartCounts(user, lists, key, fresh) {
  const smart = lists.filter((l) => l.type === 'smart');
  const known = smartCounts.get(user.id);
  const usable = known && known.key === key ? known : null;
  let pending = false;
  const out = lists.map(({ rules, ...list }) => {
    if (list.type !== 'smart') return list;
    const hit = usable?.lists.get(list.id);
    if (hit && hit.rules === rules) return { ...list, count: hit.count };
    pending = true;
    return { ...list, count: null };
  });
  if (smart.length && (pending || fresh || !usable || Date.now() - usable.at > SMART_MS)) {
    refreshSmartCounts(user, smart, key);
    pending = true;
  }
  return { lists: out, pending };
}

router.get('/', handle(async (req, res) => {
  const db = await getDb();
  const user = req.user;
  const key = accessKey(user);
  const fresh = req.query.fresh === '1' || req.query.fresh === 'true';

  let cached = counts.get(user.id);
  if (fresh || !cached || cached.key !== key || Date.now() - cached.at > COUNTS_MS) {
    cached = { key, at: Date.now(), data: await loadCounts(db, user) };
    counts.set(user.id, cached);
  }
  const { lists, pending } = withSmartCounts(user, cached.data.lists, key, fresh);

  const { defaults, stored } = await loadNavigationDefaults(db);
  const { userCanChange, ...layout } = defaults;
  res.json({
    libraries: cached.data.libraries,
    mediaTypes: cached.data.mediaTypes,
    lists,
    pendingCounts: pending,
    navigation: effectiveNavigation(defaults, user.preferences?.navigation, { stored }),
    defaults: layout,
    userCanChange
  });
}));

router.get('/defaults', requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  res.json({ defaults: (await loadNavigationDefaults(db)).defaults });
}));

router.put('/defaults', requireAdmin, handle(async (req, res) => {
  let defaults;
  try {
    defaults = normalizeNavigationDefaults(req.body);
  } catch (err) {
    if (err instanceof NavigationError) return sendError(req, res, 'P001', { message: err.message });
    throw err;
  }
  const db = await getDb();
  await setSetting(db, NAV_DEFAULTS_KEY, storedNavigationDefaults(defaults));
  logger.info('settings', `"${req.user.username}" changed the navigation defaults`);
  res.json({ defaults });
}));

export default router;
