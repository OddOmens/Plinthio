// Kobo e-reader sync. A Kobo normally syncs with Kobo's store; pointing its api_endpoint at
//   https://<server>/kobo/<device token>
// makes it sync with Plinthio instead: books (EPUB, or a converted copy) arrive on the device,
// and reading progress goes both ways with the web and iOS readers.
//
// This answers the requests the Kobo makes for its library (initialization, library sync,
// metadata, reading state, downloads, covers). Store features (buying, deals, Kobo Plus) are
// answered empty, since Plinthio isn't the store.
//
// Each device has its own token (only its SHA-256 is stored), made in Settings → Sync apps.
// A device syncs the books in one list, or every EPUB the person can see.

import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import { getDb } from '../config/database.js';
import { authenticateToken, requireSession, blockedByNetwork } from '../middleware/auth.js';
import { handle } from '../utils/http.js';
import { sendError } from '../errors.js';
import { accessSql } from '../services/visibility.js';
import { getOrCreateThumbnail } from '../services/thumbnails.js';
import { requireLibraryFile } from '../utils/libraryPath.js';
import { streamFile } from '../utils/fileStream.js';
import { ensureEpub, CONVERTIBLE_FORMATS, convertedPathFor, converterPath } from '../services/ebookFormats.js';
import { snapshotProgress, recordProgressChanges } from '../services/playHistory.js';


export const KOBO_PAGE = 100;
const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// Kobo wants UUIDs; Plinthio ids are 32 hex digits, so they're the same id with dashes.
export const toKoboId = (id) => `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
export const fromKoboId = (uuid) => {
  const id = String(uuid || '').replace(/-/g, '').toLowerCase();
  return /^[a-f0-9]{32}$/.test(id) ? id : null;
};

const iso = (sqlTime) => {
  if (!sqlTime) return new Date(0).toISOString();
  const s = String(sqlTime);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
};

// ── Device management (signed in) ────────────────────────────────────────────────────

export const manage = express.Router();
manage.use(authenticateToken, requireSession);

const deviceShape = (d) => ({ id: d.token.slice(0, 12), name: d.name, collectionId: d.collection_id, createdAt: d.created_at, lastSeenAt: d.last_seen_at });

manage.get('/devices', handle(async (req, res) => {
  const db = await getDb();
  const devices = await db.all('SELECT * FROM kobo_devices WHERE user_id = ? ORDER BY created_at', [req.user.id]);
  res.json({ devices: devices.map(deviceShape), converter: !!converterPath() });
}));

async function checkCollection(db, userId, collectionId) {
  if (collectionId === null || collectionId === undefined || collectionId === '') return null;
  const list = await db.get("SELECT id FROM collections WHERE id = ? AND user_id = ? AND COALESCE(type, 'collection') IN ('readlist', 'collection', 'smart')", [collectionId, userId]);
  return list ? list.id : undefined;
}

// Makes a device token. The address to type into the Kobo is returned once, here.
manage.post('/devices', handle(async (req, res) => {
  const name = String(req.body?.name || 'Kobo').trim().slice(0, 80) || 'Kobo';
  const db = await getDb();
  const collectionId = await checkCollection(db, req.user.id, req.body?.collectionId);
  if (collectionId === undefined) return sendError(req, res, 'P500', { message: 'List not found' });
  const count = await db.get('SELECT COUNT(*) AS n FROM kobo_devices WHERE user_id = ?', [req.user.id]);
  if (count.n >= 10) return sendError(req, res, 'P001', { message: 'At most 10 Kobo devices per account' });
  const token = crypto.randomBytes(24).toString('hex');
  await db.run('INSERT INTO kobo_devices (token, user_id, name, collection_id) VALUES (?, ?, ?, ?)', [hash(token), req.user.id, name, collectionId]);
  const device = await db.get('SELECT * FROM kobo_devices WHERE token = ?', [hash(token)]);
  res.status(201).json({ device: deviceShape(device), token, apiEndpoint: `${baseUrl(req)}/kobo/${token}` });
}));

async function ownDevice(db, req) {
  const devices = await db.all('SELECT * FROM kobo_devices WHERE user_id = ?', [req.user.id]);
  return devices.find((d) => d.token.slice(0, 12) === req.params.id) || null;
}

manage.put('/devices/:id', handle(async (req, res) => {
  const db = await getDb();
  const device = await ownDevice(db, req);
  if (!device) return sendError(req, res, 'P002', { message: 'Device not found' });
  if (req.body?.name !== undefined) {
    await db.run('UPDATE kobo_devices SET name = ? WHERE token = ?', [String(req.body.name).trim().slice(0, 80) || 'Kobo', device.token]);
  }
  if (req.body?.collectionId !== undefined) {
    const collectionId = await checkCollection(db, req.user.id, req.body.collectionId);
    if (collectionId === undefined) return sendError(req, res, 'P500', { message: 'List not found' });
    await db.run('UPDATE kobo_devices SET collection_id = ? WHERE token = ?', [collectionId, device.token]);
  }
  res.json({ device: deviceShape(await db.get('SELECT * FROM kobo_devices WHERE token = ?', [device.token])) });
}));

manage.delete('/devices/:id', handle(async (req, res) => {
  const db = await getDb();
  const device = await ownDevice(db, req);
  if (!device) return sendError(req, res, 'P002', { message: 'Device not found' });
  await db.run('DELETE FROM kobo_devices WHERE token = ?', [device.token]);
  res.json({ removed: true });
}));

// Starts the next sync from scratch (everything is sent again).
manage.post('/devices/:id/resync', handle(async (req, res) => {
  const db = await getDb();
  const device = await ownDevice(db, req);
  if (!device) return sendError(req, res, 'P002', { message: 'Device not found' });
  await db.run('DELETE FROM kobo_synced WHERE token = ?', [device.token]);
  res.json({ reset: true });
}));

// ── The device's own API (signed in by the token in the path) ────────────────────────

export const device = express.Router({ mergeParams: true });

function baseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}

device.use(handle(async (req, res, next) => {
  const db = await getDb();
  const row = await db.get('SELECT * FROM kobo_devices WHERE token = ?', [hash(req.params.token)]);
  if (!row) return sendError(req, res, 'P115');
  const user = await db.get('SELECT id, username, role, preferences, expires_at, max_age_rating, allow_unrated, kids_mode, folder_access, access_version, remote_access FROM users WHERE id = ?', [row.user_id]);
  if (!user) return sendError(req, res, 'P115');
  // Personal hides (hidden libraries, series, authors) apply on the Kobo too.
  try { user.preferences = user.preferences ? JSON.parse(user.preferences) : {}; } catch { user.preferences = {}; }
  if (user.expires_at && new Date(user.expires_at).getTime() <= Date.now()) return sendError(req, res, 'P103');
  if (await blockedByNetwork(req, res, user)) return;
  req.user = user;
  req.kobo = row;
  req.koboBase = `${baseUrl(req)}/kobo/${req.params.token}`;
  db.run('UPDATE kobo_devices SET last_seen_at = CURRENT_TIMESTAMP WHERE token = ?', [row.token]).catch(() => {});
  next();
}));

// The books this device holds: EPUBs (and books that convert to EPUB when the server can),
// from its list if it has one, as visible to its owner.
async function deviceBooks(db, req) {
  const user = req.user;
  const formats = ['epub', ...(converterPath() ? [...CONVERTIBLE_FORMATS] : [])];
  const params = [user.id, user.id, ...formats];
  let scope = '';
  if (req.kobo.collection_id) {
    const list = await db.get('SELECT type, rules FROM collections WHERE id = ?', [req.kobo.collection_id]);
    if (list?.type === 'smart') {
      const { parseStoredRules, evaluateRules } = await import('../services/smartCollections.js');
      const rules = parseStoredRules(list.rules);
      // Every ebook the rules match, in a fixed order: the list's cap counts every type, and a
      // shuffled order would swap the device's books on each sync.
      const rows = rules ? await evaluateRules(db, { ...rules, sort: rules.sort === 'random' ? 'title' : rules.sort }, user, { deviceScope: true }) : [];
      const ids = rows.map((r) => r.id);
      scope = ids.length ? ` AND i.id IN (${ids.map(() => '?').join(',')})` : ' AND 0';
      params.push(...ids);
    } else {
      scope = ' AND i.id IN (SELECT item_id FROM collection_items WHERE collection_id = ?)';
      params.push(req.kobo.collection_id);
    }
  }
  return db.all(`
    SELECT i.*, p.progress_percent, p.is_finished, p.updated_at AS progress_at, p.current_page
    FROM items i
    LEFT JOIN user_progress p ON p.item_id = i.id AND p.user_id = ?
    WHERE i.media_type = 'book' AND i.extra_type IS NULL
    AND NOT EXISTS (SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL))
    ${accessSql(user, 'i')}
    AND i.format IN (${formats.map(() => '?').join(',')})${scope}
    ORDER BY i.created_at ASC, i.id ASC
  `, params);
}

function readingState(book) {
  const id = toKoboId(book.id);
  const at = iso(book.progress_at || book.updated_at);
  const percent = Math.round(Number(book.progress_percent) || 0);
  const status = book.is_finished ? 'Finished' : (percent > 0 ? 'Reading' : 'ReadyToRead');
  return {
    EntitlementId: id,
    Created: iso(book.created_at),
    LastModified: at,
    PriorityTimestamp: at,
    StatusInfo: { LastModified: at, Status: status, TimesStartedReading: percent > 0 || book.is_finished ? 1 : 0 },
    Statistics: { LastModified: at },
    CurrentBookmark: {
      LastModified: at,
      ProgressPercent: book.is_finished ? 100 : percent,
      ContentSourceProgressPercent: book.is_finished ? 100 : percent
    }
  };
}

function bookSize(book) {
  if (book.format === 'epub') return book.file_size || 0;
  try { return fs.statSync(convertedPathFor(book)).size; } catch { return book.file_size || 0; }
}

export function bookMetadata(book, base) {
  const id = toKoboId(book.id);
  const authors = String(book.author || '').split(/\s*,\s*/).filter(Boolean);
  return {
    Categories: ['00000000-0000-0000-0000-000000000001'],
    CoverImageId: id,
    CrossRevisionId: id,
    CurrentDisplayPrice: { CurrencyCode: 'USD', TotalAmount: 0 },
    CurrentLoveDisplayPrice: { TotalAmount: 0 },
    Description: book.description || '',
    DownloadUrls: [{ Format: 'EPUB3', Size: bookSize(book), Url: `${base}/v1/books/${id}/file/epub`, Platform: 'Generic' }],
    EntitlementId: id,
    ExternalIds: [],
    Genre: '00000000-0000-0000-0000-000000000001',
    IsEligibleForKoboLove: false,
    IsInternetArchive: false,
    IsPreOrder: false,
    IsSocialEnabled: true,
    Language: book.language || 'en',
    PhoneticPronunciations: {},
    PublicationDate: book.release_date ? `${String(book.release_date).slice(0, 10)}T00:00:00Z` : iso(book.created_at),
    Publisher: { Imprint: '', Name: book.publisher || '' },
    RevisionId: id,
    Title: book.title,
    WorkId: id,
    ContributorRoles: authors.map((name) => ({ Name: name })),
    Contributors: authors,
    ...(book.series ? { Series: { Name: book.series, Number: book.volume ?? 1, NumberFloat: Number(book.volume) || 1, Id: crypto.createHash('md5').update(book.series).digest('hex') } } : {}),
    ...(book.isbn ? { Isbn: book.isbn } : {})
  };
}

function entitlement(book, base, { removed = false } = {}) {
  const id = toKoboId(book.id);
  const at = iso(book.updated_at);
  return {
    BookEntitlement: {
      Accessibility: 'Full',
      ActivePeriod: { From: iso(book.created_at) },
      Created: iso(book.created_at),
      CrossRevisionId: id,
      Id: id,
      IsHiddenFromArchive: false,
      IsLocked: false,
      IsRemoved: removed,
      LastModified: at,
      OriginCategory: 'Imported',
      RevisionId: id,
      Status: 'Active'
    },
    BookMetadata: bookMetadata(book, base),
    ReadingState: readingState(book)
  };
}

// The stamp a synced book is remembered by: its metadata and progress times.
const stampOf = (book) => `${book.updated_at || ''}|${book.progress_at || ''}`;

// The Kobo's library sync: new books, changed ones (metadata or progress), and removals, a
// page at a time ("x-kobo-sync: continue" asks it to call again).
device.get('/v1/library/sync', handle(async (req, res) => {
  const db = await getDb();
  const books = await deviceBooks(db, req);
  const synced = new Map((await db.all('SELECT item_id, synced_at FROM kobo_synced WHERE token = ?', [req.kobo.token])).map((r) => [r.item_id, r.synced_at]));
  const present = new Set(books.map((b) => b.id));
  const out = [];
  const marks = [];
  for (const book of books) {
    if (out.length >= KOBO_PAGE) break;
    const stamp = stampOf(book);
    if (!synced.has(book.id)) {
      out.push({ NewEntitlement: entitlement(book, req.koboBase) });
      marks.push([book.id, stamp]);
    } else if (synced.get(book.id) !== stamp) {
      out.push({ ChangedEntitlement: entitlement(book, req.koboBase) });
      marks.push([book.id, stamp]);
    }
  }
  const removals = [];
  for (const [itemId] of synced) {
    if (out.length + removals.length >= KOBO_PAGE) break;
    if (!present.has(itemId)) removals.push(itemId);
  }
  for (const itemId of removals) {
    const row = await db.get('SELECT * FROM items WHERE id = ?', [itemId]);
    const stub = row || { id: itemId, title: '', created_at: null, updated_at: null };
    out.push({ ChangedEntitlement: { BookEntitlement: entitlement(stub, req.koboBase, { removed: true }).BookEntitlement } });
  }

  await db.run('BEGIN TRANSACTION');
  try {
    for (const [itemId, stamp] of marks) {
      await db.run('INSERT INTO kobo_synced (token, item_id, synced_at) VALUES (?, ?, ?) ON CONFLICT(token, item_id) DO UPDATE SET synced_at = excluded.synced_at', [req.kobo.token, itemId, stamp]);
    }
    for (const itemId of removals) await db.run('DELETE FROM kobo_synced WHERE token = ? AND item_id = ?', [req.kobo.token, itemId]);
    await db.run('COMMIT');
  } catch (err) {
    await db.run('ROLLBACK');
    throw err;
  }

  const more = out.length >= KOBO_PAGE;
  res.setHeader('x-kobo-synctoken', Buffer.from(JSON.stringify({ v: 1, at: Date.now() })).toString('base64'));
  if (more) res.setHeader('x-kobo-sync', 'continue');
  res.json(out);
}));

async function deviceBook(db, req) {
  const id = fromKoboId(req.params.bookId);
  if (!id) return null;
  const books = await deviceBooks(db, req);
  return books.find((b) => b.id === id) || null;
}

device.get('/v1/library/:bookId/metadata', handle(async (req, res) => {
  const db = await getDb();
  const book = await deviceBook(db, req);
  if (!book) return sendError(req, res, 'P002', { message: 'Book not found' });
  res.json([bookMetadata(book, req.koboBase)]);
}));

device.get('/v1/library/:bookId/state', handle(async (req, res) => {
  const db = await getDb();
  const book = await deviceBook(db, req);
  if (!book) return sendError(req, res, 'P002', { message: 'Book not found' });
  res.json([readingState(book)]);
}));

// The Kobo reports where it is in a book (percent through, finished or not).
device.put('/v1/library/:bookId/state', handle(async (req, res) => {
  const db = await getDb();
  const book = await deviceBook(db, req);
  if (!book) return sendError(req, res, 'P002', { message: 'Book not found' });
  const state = Array.isArray(req.body?.ReadingStates) ? req.body.ReadingStates[0] : null;
  if (!state) return sendError(req, res, 'P001', { message: 'ReadingStates is required' });
  const status = state.StatusInfo?.Status;
  let percent = Number(state.CurrentBookmark?.ProgressPercent);
  const finished = status === 'Finished' ? 1 : 0;
  if (!Number.isFinite(percent)) percent = finished ? 100 : (Number(book.progress_percent) || 0);
  percent = Math.min(Math.max(finished ? 100 : percent, 0), 100);
  if (status === 'ReadyToRead') percent = 0;
  const page = book.total_pages > 0 ? Math.round((percent / 100) * book.total_pages) : 0;

  const snap = await snapshotProgress(db, req.user.id, book.id);
  // The Kobo's place is its own (KoboSpan): the web reader's exact place is cleared so it
  // opens at the percentage.
  await db.run(`
    INSERT INTO user_progress (user_id, item_id, current_page, total_pages, progress_percent, is_finished, cfi, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id, item_id) DO UPDATE SET
      current_page = excluded.current_page, total_pages = excluded.total_pages,
      progress_percent = excluded.progress_percent, is_finished = excluded.is_finished,
      cfi = CASE WHEN ABS(COALESCE(user_progress.progress_percent, 0) - excluded.progress_percent) >= 1 THEN NULL ELSE user_progress.cfi END,
      is_skipped = 0, updated_at = CURRENT_TIMESTAMP
  `, [req.user.id, book.id, page, book.total_pages || 0, percent, finished]);
  await recordProgressChanges(db, snap, { source: 'player' });
  // The device already has this state, so it isn't sent back to it as a change.
  const after = await db.get('SELECT updated_at FROM user_progress WHERE user_id = ? AND item_id = ?', [req.user.id, book.id]);
  await db.run('UPDATE kobo_synced SET synced_at = ? WHERE token = ? AND item_id = ?', [`${book.updated_at || ''}|${after?.updated_at || ''}`, req.kobo.token, book.id]);

  const ok = { Result: 'Success' };
  res.json({ RequestResult: 'Success', UpdateResults: [{ EntitlementId: toKoboId(book.id), CurrentBookmarkResult: ok, StatisticsResult: ok, StatusInfoResult: ok }] });
}));

// Removing a book on the device: it's taken out of the device's list (or, without a list,
// just forgotten until the next full sync).
device.delete('/v1/library/:bookId', handle(async (req, res) => {
  const db = await getDb();
  const id = fromKoboId(req.params.bookId);
  if (id && req.kobo.collection_id) {
    await db.run("DELETE FROM collection_items WHERE collection_id = ? AND item_id = ? AND collection_id IN (SELECT id FROM collections WHERE user_id = ? AND COALESCE(type, 'collection') <> 'smart')", [req.kobo.collection_id, id, req.user.id]);
  }
  res.status(204).end();
}));

device.get('/v1/books/:bookId/file/epub', handle(async (req, res) => {
  const db = await getDb();
  const book = await deviceBook(db, req);
  if (!book) return sendError(req, res, 'P002', { message: 'Book not found' });
  const filePath = await requireLibraryFile(req, res, book.path);
  if (!filePath) return;
  let file = filePath;
  if (book.format !== 'epub') {
    try {
      file = await ensureEpub(book, filePath);
    } catch (err) {
      return sendError(req, res, err.plinthioCode || 'P314', { err });
    }
  }
  res.setHeader('Content-Type', 'application/epub+zip');
  res.setHeader('Content-Disposition', `attachment; filename="${toKoboId(book.id)}.epub"`);
  streamFile(res, file);
}));

// Covers: /<image id>/<width>/<height>/<greyscale>/image.jpg (and the "quality" variant).
async function sendCover(req, res) {
  const db = await getDb();
  const id = fromKoboId(req.params.imageId);
  const book = id ? (await deviceBooks(db, req)).find((b) => b.id === id) : null;
  if (!book?.cover_path) return res.status(404).end();
  const width = Number(req.params.width) || 360;
  const size = width > 720 ? 1280 : (width > 360 ? 720 : 360);
  const thumb = await getOrCreateThumbnail(book.id, book.cover_path, size).catch(() => null);
  if (!thumb || !fs.existsSync(thumb)) return res.status(404).end();
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  // The cache sweep can remove the file between the check and the open.
  fs.createReadStream(thumb).on('error', () => { if (!res.headersSent) res.status(404); res.end(); }).pipe(res);
}
device.get('/:imageId/:width/:height/:grey/image.jpg', handle(sendCover));
device.get('/:imageId/:width/:height/:quality/:grey/image.jpg', handle(sendCover));

// Signing the device in: the token in the path already did that, so these answer with
// placeholders the Kobo is happy with.
device.post('/v1/auth/device', (req, res) => {
  res.json({
    AccessToken: crypto.randomBytes(24).toString('base64'),
    RefreshToken: crypto.randomBytes(24).toString('base64'),
    TokenType: 'Bearer',
    TrackingId: crypto.randomUUID(),
    UserKey: req.body?.UserKey || crypto.randomUUID()
  });
});
device.post('/v1/auth/refresh', (req, res) => {
  res.json({ AccessToken: crypto.randomBytes(24).toString('base64'), RefreshToken: crypto.randomBytes(24).toString('base64'), TokenType: 'Bearer' });
});

// The addresses the Kobo uses for everything. Library ones point here; store ones too, and
// are answered empty below.
export function initializationResources(base) {
  const r = {
    library_sync: `${base}/v1/library/sync`,
    library_items: `${base}/v1/user/library`,
    library_book: `${base}/v1/user/library/books/{LibraryItemId}`,
    library_metadata: `${base}/v1/library/{Ids}/metadata`,
    library_prices: `${base}/v1/user/library/previews/prices`,
    library_search: `${base}/v1/library/search`,
    library_stack: `${base}/v1/user/library/stacks/{LibraryItemId}`,
    reading_state: `${base}/v1/library/{Ids}/state`,
    reading_services_host: base,
    image_host: base,
    image_url_template: `${base}/{ImageId}/{Width}/{Height}/false/image.jpg`,
    image_url_quality_template: `${base}/{ImageId}/{Width}/{Height}/{Quality}/{IsGreyscale}/image.jpg`,
    user_profile: `${base}/v1/user/profile`,
    user_loyalty_benefits: `${base}/v1/user/loyalty/benefits`,
    user_wishlist: `${base}/v1/user/wishlist`,
    user_recommendations: `${base}/v1/user/recommendations`,
    user_reviews: `${base}/v1/user/reviews`,
    tags: `${base}/v1/library/tags`,
    deals: `${base}/v1/deals`,
    get_tests_request: `${base}/v1/analytics/gettests`,
    post_analytics_event: `${base}/v1/analytics/event`,
    affiliaterequest: `${base}/v1/affiliate`,
    autocomplete: `${base}/v1/products/autocomplete`,
    book: `${base}/v1/products/books/{ProductId}`,
    content_access_book: `${base}/v1/products/books/{ProductId}/access`,
    customer_care_live_chat: 'https://v2.zopim.com/widget/livechat.html?key=Y6gwUmnu4OATxN3Tli4Av9bYN319BTdO',
    device_auth: `${base}/v1/auth/device`,
    device_refresh: `${base}/v1/auth/refresh`,
    get_download_keys: `${base}/v1/library/downloadkeys`,
    get_download_link: `${base}/v1/library/downloadlink`,
    product_prices: `${base}/v1/products/{ProductIds}/prices`,
    product_recommendations: `${base}/v1/products/{ProductId}/recommendations`,
    products: `${base}/v1/products`,
    rating: `${base}/v1/products/{ProductId}/rating/{Rating}`,
    related_items: `${base}/v1/products/{Id}/related`,
    store_home: 'www.kobo.com/{region}/{language}',
    store_host: 'www.kobo.com',
    kobo_sync_enabled: 'True',
    kobo_audiobooks_enabled: 'False',
    kobo_nativeborrow_enabled: 'False',
    kobo_onestorelibrary_enabled: 'False',
    kobo_redeem_enabled: 'False',
    kobo_shelfie_enabled: 'False',
    kobo_subscriptions_enabled: 'False',
    kobo_superpoints_enabled: 'False',
    kobo_wishlist_enabled: 'False'
  };
  return r;
}

device.get('/v1/initialization', (req, res) => {
  res.setHeader('x-kobo-apitoken', 'e30=');
  res.json({ Resources: initializationResources(req.koboBase) });
});

// Everything else the Kobo asks (store, analytics, profile): an empty, successful answer.
device.all('/{*rest}', (req, res) => {
  if (req.method === 'GET') return res.json([]);
  res.json({});
});
