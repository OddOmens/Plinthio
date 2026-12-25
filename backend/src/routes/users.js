import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import sharp from 'sharp';
import { getDb } from '../config/database.js';
import { config } from '../config/env.js';
import {
  authenticateToken, requireAdmin, requireSession, invalidateUserCache, checkOwnPassword, sendConfirmProblem
} from '../middleware/auth.js';
import { sendError } from '../errors.js';
import { handle, serverError } from '../utils/http.js';
import { normalizeUsername, USERNAME_RULE } from '../utils/username.js';
import { AGE_RATINGS, LIBRARY_ID_PATTERN, MAX_HIDDEN_LIBRARIES } from '../services/visibility.js';
import { loadFolderAccess, saveFolderAccess, pickerTitles, AccessError } from '../services/folderAccess.js';
import { requestLocation, getNetworkSettings, refusedAwayWithoutTwoFactor } from '../services/network.js';
import { logger, oneLineError } from '../services/logger.js';
import { dropUser as dropPartyMember } from '../services/party.js';
import { listSessions, getSession, revokeSession, revokeUserSessions, presentSession, currentSessionId } from '../services/sessions.js';
import { normalizeNavigationPref, NavigationError } from '../services/navigation.js';
import { LAYOUT_MODES, PAGE_WIDTHS, CARD_STYLES } from '../config/appearance.js';

const router = express.Router();
const VALID_ROLES = ['admin', 'editor', 'viewer'];

// Limits on the preferences an account stores (PATCH /preferences).
const MAX_PREFERENCE_BYTES = 64 * 1024;
const MAX_PREFERENCE_KEYS = 500;
const MAX_PREFERENCE_DEPTH = 8;

const STATS_MODULE_ID = /^[a-z][a-zA-Z0-9-]{0,39}$/;
const idList = (v) => Array.isArray(v) && v.length <= 60 && v.every((id) => typeof id === 'string' && STATS_MODULE_ID.test(id));
function validStatsLayout(value) {
  if (value === null) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([board, layout]) => ['me', 'admin'].includes(board)
    && layout && typeof layout === 'object' && !Array.isArray(layout)
    && Object.keys(layout).every((k) => ['hidden', 'order'].includes(k))
    && (layout.hidden === undefined || idList(layout.hidden))
    && (layout.order === undefined || idList(layout.order)));
}

// Look settings a person can choose (null clears one, so the server's default applies). The
// layout, page width and card style exist only in the web app, so they must be one it knows.
// Accent and pause screen are also written by the TV and phone apps, which may offer an id
// this server doesn't have yet; any id is kept and the web falls back to the default.
const APPEARANCE_PREFS = {
  layoutMode: LAYOUT_MODES,
  pageWidth: PAGE_WIDTHS,
  shelfCardStyle: CARD_STYLES,
  accentTheme: null,
  pauseScreen: null
};
const APPEARANCE_ID = /^[a-z][a-z0-9-]{0,39}$/;

function appearanceProblem(patch) {
  for (const [key, allowed] of Object.entries(APPEARANCE_PREFS)) {
    if (!(key in patch) || patch[key] === null) continue;
    const value = patch[key];
    if (allowed ? !allowed.includes(value) : typeof value !== 'string' || !APPEARANCE_ID.test(value)) {
      return allowed ? `${key} must be one of ${allowed.join(', ')}` : `${key} must be a theme id`;
    }
  }
  return null;
}

function tooDeep(value, levels) {
  if (!value || typeof value !== 'object') return false;
  if (levels <= 0) return true;
  return Object.values(value).some((v) => tooDeep(v, levels - 1));
}

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype)) {
      return cb(new Error('Only image files can be used as an avatar'));
    }
    cb(null, true);
  }
});

// Before authenticateToken so <img> can load it; ids are unguessable UUIDs. Still obeys the
// away-from-home switch.
router.get('/:id/avatar', async (req, res) => {
  const { id } = req.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid user id' });
  }
  try {
    const loc = await requestLocation(req);
    if (loc.away && !loc.settings.remoteAccess) return sendError(req, res, 'P109');
  } catch (err) {
    return res.status(500).json({ error: 'Failed to read avatar' });
  }

  const filename = `${id}.webp`;
  const filePath = path.join(config.avatarsDir, filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Avatar not found' });
  }

  try {
    const stat = fs.statSync(filePath);
    const etag = `"${id}-${stat.mtimeMs}-${stat.size}"`;

    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('ETag', etag);

    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read avatar' });
  }
});

router.use(authenticateToken);

router.post('/avatar', (req, res, next) => {
  avatarUpload.single('avatar')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Avatar image must be smaller than 5MB' });
      }
      return res.status(400).json({ error: err.message });
    } else if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No avatar image file provided' });
  }

  const userId = req.user.id;
  try {
    const filename = `${userId}.webp`;
    const fullPath = path.join(config.avatarsDir, filename);

    // Auto-orient, square crop to 256x256, WebP
    await sharp(req.file.buffer)
      .rotate()
      .resize(256, 256, { fit: 'cover', position: 'center' })
      .webp({ quality: 85 })
      .toFile(fullPath);

    const avatarUrl = `/api/users/${userId}/avatar?v=${Date.now()}`;
    const db = await getDb();
    await db.run(
      'UPDATE users SET avatar = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [avatarUrl, userId]
    );
    invalidateUserCache(userId);

    const updatedUser = await db.get('SELECT id, username, role, avatar, preferences FROM users WHERE id = ?', [userId]);
    if (updatedUser) {
      updatedUser.preferences = updatedUser.preferences ? JSON.parse(updatedUser.preferences) : {};
    }

    res.json({
      message: 'Avatar uploaded successfully',
      avatar: avatarUrl,
      user: updatedUser
    });
  } catch (err) {
    console.error('Avatar upload failed:', oneLineError(err));
    res.status(500).json({ error: 'Failed to process and save avatar image' });
  }
});

router.delete('/avatar', async (req, res) => {
  const userId = req.user.id;
  try {
    const filename = `${userId}.webp`;
    const fullPath = path.join(config.avatarsDir, filename);
    if (fs.existsSync(fullPath)) {
      try { fs.unlinkSync(fullPath); } catch (e) { /* ignore */ }
    }

    const db = await getDb();
    await db.run(
      'UPDATE users SET avatar = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [userId]
    );
    invalidateUserCache(userId);

    const updatedUser = await db.get('SELECT id, username, role, avatar, preferences FROM users WHERE id = ?', [userId]);
    if (updatedUser) {
      updatedUser.preferences = updatedUser.preferences ? JSON.parse(updatedUser.preferences) : {};
    }

    res.json({
      message: 'Avatar removed successfully',
      user: updatedUser
    });
  } catch (err) {
    console.error('Avatar deletion failed:', oneLineError(err));
    serverError(req, res, err);
  }
});

// Merges into stored preferences: callers send only the keys their screen owns.
router.patch('/preferences', handle(async (req, res) => {
  const userId = req.user.id;
  const patch = req.body;

  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return res.status(400).json({ error: 'Preferences must be an object' });
  }
  // These two feed the visibility filter (services/visibility.js), so they're held to a shape.
  if ('hiddenLibraries' in patch && !(Array.isArray(patch.hiddenLibraries)
      && patch.hiddenLibraries.length <= MAX_HIDDEN_LIBRARIES
      && patch.hiddenLibraries.every((id) => typeof id === 'string' && LIBRARY_ID_PATTERN.test(id)))) {
    return res.status(400).json({ error: 'hiddenLibraries must be a list of library ids' });
  }
  if ('hideKids' in patch && typeof patch.hideKids !== 'boolean') {
    return res.status(400).json({ error: 'hideKids must be true or false' });
  }
  // Whether this account appears in Recap comparisons (routes/stats.js).
  if ('shareStats' in patch && typeof patch.shareStats !== 'boolean') {
    return res.status(400).json({ error: 'shareStats must be true or false' });
  }
  // Which Stats modules are hidden and their order, per board (frontend components/stats/StatsBoard.vue).
  if ('statsLayout' in patch && !validStatsLayout(patch.statsLayout)) {
    return res.status(400).json({ error: 'statsLayout must map me / admin to lists of module ids' });
  }
  const appearanceError = appearanceProblem(patch);
  if (appearanceError) return res.status(400).json({ error: appearanceError });
  // The side bar and top bar layout (services/navigation.js): old section ids are mapped onto
  // the current ones and unknown ones dropped.
  if ('navigation' in patch) {
    try {
      patch.navigation = normalizeNavigationPref(patch.navigation);
    } catch (err) {
      if (err instanceof NavigationError) return res.status(400).json({ error: err.message });
      throw err;
    }
  }
  if (tooDeep(patch, MAX_PREFERENCE_DEPTH)) {
    return res.status(400).json({ error: 'Preferences are nested too deeply' });
  }

  const db = await getDb();
  const row = await db.get('SELECT preferences FROM users WHERE id = ?', [userId]);

  let stored = {};
  try {
    const parsed = row?.preferences ? JSON.parse(row.preferences) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed;
  } catch (e) {
    // Malformed stored JSON: start clean.
  }

  const preferences = { ...stored, ...patch };
  // Any key is accepted, so the total size is capped (it loads with every request).
  const serialized = JSON.stringify(preferences);
  if (Object.keys(preferences).length > MAX_PREFERENCE_KEYS || Buffer.byteLength(serialized) > MAX_PREFERENCE_BYTES) {
    return res.status(400).json({ error: 'Too many preferences are stored for this account to add more' });
  }

  await db.run(
    'UPDATE users SET preferences = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [serialized, userId]
  );
  // authenticateToken caches the user row for a minute.
  invalidateUserCache(userId);

  res.json({ message: 'Preferences updated', preferences });
}));

// Session only, so a leaked API key can't guess or change the password. API keys survive
// unless { revokeApiKeys: true }; the reply's `apiKeys` count lets the app offer that.
router.patch('/password', requireSession, handle(async (req, res) => {
  const userId = req.user.id;
  const { currentPassword, newPassword, revokeApiKeys } = req.body;

  if (!currentPassword) {
    return res.status(400).json({ error: 'Current password is required' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' });
  }

  const db = await getDb();
  const problem = await checkOwnPassword(db, req, currentPassword, 'changing their password');
  if (problem) return sendConfirmProblem(req, res, problem, 'Current password incorrect');

  const newHash = await bcrypt.hash(newPassword, 10);
  // Bump token_version to invalidate every earlier token now.
  await db.run(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [newHash, userId]
  );
  await revokeUserSessions(db, userId);
  let revoked = 0;
  if (revokeApiKeys === true) {
    revoked = (await db.run('DELETE FROM api_keys WHERE user_id = ?', [userId])).changes || 0;
  }
  const left = await db.get('SELECT COUNT(*) AS count FROM api_keys WHERE user_id = ?', [userId]);
  invalidateUserCache(userId);
  dropPartyMember(userId);
  logger.info('auth', `"${req.user.username}" changed their password${revoked ? ` and revoked ${revoked} API key${revoked === 1 ? '' : 's'}` : ''}`, { ip: req.ip });

  res.json({
    message: 'Password updated successfully. You will need to log in again.',
    apiKeys: left?.count || 0,
    apiKeysRevoked: revoked
  });
}));

// Admin only below.

export function parseExpiration(durationOrDate, fromDate = new Date()) {
  if (!durationOrDate || durationOrDate === 'forever') return null;

  const baseMs = fromDate instanceof Date && !isNaN(fromDate.getTime()) ? fromDate.getTime() : Date.now();
  const durations = {
    '1d': 1 * 24 * 60 * 60 * 1000,
    '3d': 3 * 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '14d': 14 * 24 * 60 * 60 * 1000,
    '1m': 30 * 24 * 60 * 60 * 1000,
    '3m': 90 * 24 * 60 * 60 * 1000,
    '6m': 180 * 24 * 60 * 60 * 1000,
    '1y': 365 * 24 * 60 * 60 * 1000
  };

  if (durations[durationOrDate]) {
    return new Date(baseMs + durations[durationOrDate]).toISOString();
  }

  const parsed = new Date(durationOrDate);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  return null;
}

router.get('/', requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  const users = await db.all(`SELECT id, username, role, avatar, preferences, expires_at, created_at, last_login_at,
      last_login_network, max_age_rating, allow_unrated, kids_mode, folder_access, remote_access, totp_enabled_at FROM users ORDER BY created_at ASC`);
  const network = await getNetworkSettings(db);
  const parsed = users.map(({ totp_enabled_at: totpOn, ...u }) => ({
    ...u,
    two_factor: !!totpOn,
    // Refused away from home until they set up two-factor (Admin → Network has the setting).
    refused_away_without_two_factor: refusedAwayWithoutTwoFactor(network, { ...u, totp_enabled_at: totpOn }),
    preferences: u.preferences ? JSON.parse(u.preferences) : {}
  }));
  res.json({ users: parsed });
}));

router.post('/', requireAdmin, async (req, res) => {
  const { username, password, role = 'viewer', preferences = {}, expires_at, duration } = req.body;

  if (!username || !password || password.length < 8) {
    return res.status(400).json({ error: 'Username and password (min 8 characters) are required' });
  }

  if (!normalizeUsername(username)) {
    return res.status(400).json({ error: USERNAME_RULE });
  }
  const safeRole = VALID_ROLES.includes(role) ? role : 'viewer';
  const calculatedExpiry = parseExpiration(expires_at !== undefined ? expires_at : duration);

  try {
    const db = await getDb();
    const existing = await db.get('SELECT id FROM users WHERE username = ?', [username.trim()]);
    if (existing) {
      return res.status(400).json({ error: 'Username already taken' });
    }

    const id = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);

    await db.run(
      'INSERT INTO users (id, username, password_hash, role, expires_at, preferences) VALUES (?, ?, ?, ?, ?, ?)',
      [id, username.trim(), passwordHash, safeRole, calculatedExpiry, JSON.stringify(preferences)]
    );

    res.json({
      message: 'User created successfully',
      user: { id, username: username.trim(), role: safeRole, expires_at: calculatedExpiry, preferences }
    });
  } catch (err) {
    serverError(req, res, err);
  }
});

router.patch('/:id', requireAdmin, handle(async (req, res) => {
  const { username, role, expires_at, duration, maxAgeRating, allowUnrated, kidsMode, remoteAccess } = req.body;

  const db = await getDb();
  const target = await db.get('SELECT id, role, expires_at, kids_mode, max_age_rating, folder_access FROM users WHERE id = ?', [req.params.id]);
  if (!target) {
    return res.status(404).json({ error: 'User not found' });
  }
  // And one an admin limits to some media folders or titles.
  if (target.folder_access && role === 'editor') {
    return res.status(400).json({ error: 'An account limited to some media folders or titles can\'t be an editor. Give it everything first' });
  }
  // Kids Mode accounts stay viewers (see canEditLibrary), checked on the resulting state.
  const willBeKids = kidsMode !== undefined ? !!kidsMode : !!target.kids_mode;
  const willBeRole = role !== undefined ? role : target.role;
  if (willBeKids && willBeRole === 'editor' && (kidsMode !== undefined || role !== undefined)) {
    return res.status(400).json({ error: 'A Kids Mode account can\'t be an editor. Make it a viewer, or turn Kids Mode off first' });
  }
  // Same for a content limit.
  const willBeLimited = maxAgeRating !== undefined ? !!maxAgeRating : !!target.max_age_rating;
  if (willBeLimited && willBeRole === 'editor' && (maxAgeRating !== undefined || role !== undefined)) {
    return res.status(400).json({ error: 'An account with a content limit can\'t be an editor. Make it a viewer, or remove the limit first' });
  }

  const updates = [];
  const params = [];

  if (username !== undefined) {
    const trimmed = normalizeUsername(username);
    if (!trimmed) {
      return res.status(400).json({ error: USERNAME_RULE });
    }
    const existing = await db.get('SELECT id FROM users WHERE username = ? AND id != ?', [trimmed, req.params.id]);
    if (existing) {
      return res.status(400).json({ error: 'Username already taken' });
    }
    updates.push('username = ?');
    params.push(trimmed);
  }

  if (role !== undefined) {
    if (req.user.id === req.params.id) {
      return res.status(400).json({ error: 'Cannot change your own role' });
    }
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ error: `Role must be one of: ${VALID_ROLES.join(', ')}` });
    }
    updates.push('role = ?');
    params.push(role);
  }

  if (expires_at !== undefined || duration !== undefined) {
    if (req.user.id === req.params.id && (expires_at || duration) && expires_at !== 'forever' && duration !== 'forever') {
      return res.status(400).json({ error: 'Cannot set an expiration date on your own account' });
    }
    const calculatedExpiry = expires_at !== undefined ? parseExpiration(expires_at) : parseExpiration(duration);
    updates.push('expires_at = ?');
    params.push(calculatedExpiry);
  }

  // null/'' clears the limit. Admins can't restrict themselves.
  if (maxAgeRating !== undefined) {
    if (req.user.id === req.params.id && maxAgeRating) {
      return res.status(400).json({ error: 'Cannot restrict your own account' });
    }
    if (maxAgeRating && !AGE_RATINGS.includes(maxAgeRating)) {
      return res.status(400).json({ error: `Age rating must be one of: ${AGE_RATINGS.join(', ')}` });
    }
    updates.push('max_age_rating = ?');
    params.push(maxAgeRating || null);
  }
  if (allowUnrated !== undefined) {
    updates.push('allow_unrated = ?');
    params.push(allowUnrated ? 1 : 0);
  }
  // Never on your own account or an admin's, which would lock them out.
  if (kidsMode !== undefined) {
    if (kidsMode && req.user.id === req.params.id) {
      return res.status(400).json({ error: 'Cannot put your own account in Kids Mode' });
    }
    if (kidsMode && (role || target.role) === 'admin') {
      return res.status(400).json({ error: 'An admin account can\'t be a kids account' });
    }
    updates.push('kids_mode = ?');
    params.push(kidsMode ? 1 : 0);
  }

  // Outside access for this account; can't be turned off for yourself from outside.
  if (remoteAccess !== undefined) {
    if (!remoteAccess && req.user.id === req.params.id && (await requestLocation(req)).away) {
      return res.status(400).json({ error: "You're away from home right now, so that would sign you out. Change it from your home network." });
    }
    updates.push('remote_access = ?');
    params.push(remoteAccess ? 1 : 0);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'Nothing to update' });
  }

  params.push(req.params.id);
  await db.run(`UPDATE users SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, params);
  invalidateUserCache(req.params.id);
  // Party streams check the account only on open, so narrowing changes end them (the app rejoins).
  if ([role, expires_at, duration, maxAgeRating, allowUnrated, kidsMode, remoteAccess].some((v) => v !== undefined)) {
    dropPartyMember(req.params.id);
  }

  const updated = await db.get(`SELECT id, username, role, avatar, preferences, expires_at, created_at, last_login_at,
      last_login_network, max_age_rating, allow_unrated, kids_mode, folder_access, remote_access, totp_enabled_at FROM users WHERE id = ?`, [req.params.id]);
  updated.two_factor = !!updated.totp_enabled_at;
  delete updated.totp_enabled_at;
  updated.preferences = updated.preferences ? JSON.parse(updated.preferences) : {};

  res.json({ message: 'User updated successfully', user: updated });
}));

// Session admins only (no API keys), never on your own account (that path asks for a code).
function someoneElse(req, res, next) {
  if (req.user.id === req.params.id) {
    return res.status(400).json({ error: 'Change your own password or two-factor in Settings' });
  }
  next();
}

// Turn off someone's 2FA (lost phone). Their sessions are signed out.
router.post('/:id/two-factor/reset', requireAdmin, requireSession, someoneElse, handle(async (req, res) => {
  const db = await getDb();
  const target = await db.get('SELECT id, username, totp_enabled_at FROM users WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (!target.totp_enabled_at) return res.status(400).json({ error: "Two-factor isn't on for that account" });
  await db.run(
    `UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_pending_at = NULL, totp_enabled_at = NULL, totp_last_step = NULL,
         totp_recovery = NULL, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [target.id]
  );
  await revokeUserSessions(db, target.id);
  invalidateUserCache(target.id);
  dropPartyMember(target.id);
  logger.warn('auth', `Two-factor for "${target.username}" was reset by admin ${req.user.username}`);
  res.json({ message: 'Two-factor turned off. They can sign in with their password and set it up again.' });
}));

router.post('/:id/extend', requireAdmin, handle(async (req, res) => {
  const { duration = '7d' } = req.body;
  const db = await getDb();
  const target = await db.get('SELECT id, expires_at FROM users WHERE id = ?', [req.params.id]);
  if (!target) {
    return res.status(404).json({ error: 'User not found' });
  }

  let baseTime = new Date();
  if (target.expires_at && new Date(target.expires_at).getTime() > Date.now()) {
    baseTime = new Date(target.expires_at);
  }

  const newExpiry = parseExpiration(duration, baseTime);
  await db.run('UPDATE users SET expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [newExpiry, req.params.id]);
  invalidateUserCache(req.params.id);

  const updated = await db.get('SELECT id, username, role, avatar, preferences, expires_at, created_at, last_login_at, max_age_rating, allow_unrated, kids_mode, folder_access FROM users WHERE id = ?', [req.params.id]);
  if (updated) {
    updated.preferences = updated.preferences ? JSON.parse(updated.preferences) : {};
  }

  res.json({
    message: newExpiry ? `Access extended until ${newExpiry}` : 'Access set to unlimited',
    user: updated
  });
}));

// No current-password check; bumps token_version to sign out existing sessions.
router.patch('/:id/password', requireAdmin, requireSession, someoneElse, handle(async (req, res) => {
  const { newPassword } = req.body;

  if (!newPassword || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' });
  }

  const db = await getDb();
  const target = await db.get('SELECT id FROM users WHERE id = ?', [req.params.id]);
  if (!target) {
    return res.status(404).json({ error: 'User not found' });
  }

  const newHash = await bcrypt.hash(newPassword, 10);
  await db.run(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [newHash, req.params.id]
  );
  await revokeUserSessions(db, req.params.id);
  invalidateUserCache(req.params.id);
  dropPartyMember(req.params.id);

  res.json({ message: 'Password reset successfully' });
}));

// Someone's signed-in devices, and signing one out (a lost phone, a TV they've given away).
// Session admins only, like the other routes that sign people out.
router.get('/:id/sessions', requireAdmin, requireSession, handle(async (req, res) => {
  const db = await getDb();
  const target = await db.get('SELECT id FROM users WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found' });
  const currentSid = target.id === req.user.id ? currentSessionId(req) : null;
  res.json({ sessions: await listSessions(db, target.id, currentSid), currentIsLegacy: target.id === req.user.id && !req.sessionId });
}));

router.delete('/:id/sessions/:sid', requireAdmin, requireSession, handle(async (req, res) => {
  const db = await getDb();
  const target = await db.get('SELECT id, username FROM users WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found' });
  const row = await getSession(db, target.id, req.params.sid);
  if (!row || !(await revokeSession(db, target.id, row.id))) return sendError(req, res, 'P002', { message: 'No such device' });
  const shown = presentSession(row);
  logger.info('auth', `Admin "${req.user.username}" signed out a device of "${target.username}" (${shown.name ? `"${shown.name}", ` : ''}${shown.description})`, { ip: req.ip });
  res.json({ ok: true });
}));

// Never your own role, so the server can't end up with no admin.
router.patch('/:id/role', requireAdmin, handle(async (req, res) => {
  const { role } = req.body;

  if (req.user.id === req.params.id) {
    return res.status(400).json({ error: 'Cannot change your own role' });
  }
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ error: `Role must be one of: ${VALID_ROLES.join(', ')}` });
  }

  const db = await getDb();
  const target = await db.get('SELECT id, kids_mode, max_age_rating, folder_access FROM users WHERE id = ?', [req.params.id]);
  if (!target) {
    return res.status(404).json({ error: 'User not found' });
  }
  // Same rule as PATCH /:id: a Kids Mode account stays a viewer.
  if (target.kids_mode && role !== 'viewer') {
    return res.status(400).json({ error: 'A Kids Mode account can only be a viewer. Turn Kids Mode off first' });
  }
  // Nor an account with a content limit.
  if (target.max_age_rating && role === 'editor') {
    return res.status(400).json({ error: 'An account with a content limit can\'t be an editor. Remove the limit first' });
  }
  // Nor one limited to some media folders or titles.
  if (target.folder_access && role === 'editor') {
    return res.status(400).json({ error: 'An account limited to some media folders or titles can\'t be an editor. Give it everything first' });
  }

  await db.run('UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [role, req.params.id]);
  invalidateUserCache(req.params.id);
  dropPartyMember(req.params.id);

  res.json({ message: 'Role updated successfully', role });
}));

// ─── What they can see ──────────────────────────────────────────────────────────────────
// An admin's limits on an account, per media folder (services/folderAccess.js). The account's
// own hides come on top and are its own business; it can't lift these.
router.get('/access/titles/:libraryId', requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  if (!LIBRARY_ID_PATTERN.test(req.params.libraryId) || !await db.get('SELECT 1 FROM libraries WHERE id = ?', [req.params.libraryId])) {
    return res.status(404).json({ error: 'Media folder not found' });
  }
  res.json(await pickerTitles(db, req.params.libraryId, {
    q: typeof req.query.q === 'string' ? req.query.q : '',
    series: typeof req.query.series === 'string' ? req.query.series : null
  }));
}));

router.get('/:id/access', requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  const target = await db.get('SELECT id, role FROM users WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found' });
  const libraries = await db.all(`
      SELECT l.id, l.name, l.type, COUNT(i.id) AS item_count
        FROM libraries l
        LEFT JOIN items i ON i.library_id = l.id AND i.missing_since IS NULL AND i.extra_type IS NULL
       GROUP BY l.id ORDER BY l.name COLLATE NOCASE`);
  res.json({ access: await loadFolderAccess(db, target.id), role: target.role, libraries });
}));

// { access: null } gives everything back; otherwise { access: { newFolders, folders: [...] } }.
router.put('/:id/access', requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  const target = await db.get('SELECT id, role FROM users WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found' });
  const access = req.body?.access ?? null;
  if (access !== null) {
    if (req.user.id === target.id) return res.status(400).json({ error: 'Cannot restrict your own account' });
    if (target.role === 'admin') return res.status(400).json({ error: 'An admin sees everything. Make the account a viewer first' });
    if (target.role === 'editor') return res.status(400).json({ error: 'An editor sees everything, since it edits the library. Make the account a viewer first' });
  }
  try {
    await saveFolderAccess(db, target.id, access);
  } catch (err) {
    if (err instanceof AccessError) return res.status(400).json({ error: err.message });
    throw err;
  }
  invalidateUserCache(target.id);
  // Party streams check the account only on open, so narrowing ends them (the app rejoins).
  dropPartyMember(target.id);
  res.json({ access: await loadFolderAccess(db, target.id) });
}));

router.delete('/:id', requireAdmin, handle(async (req, res) => {
  if (req.user.id === req.params.id) {
    return res.status(400).json({ error: 'Cannot delete your own account' });
  }

  const db = await getDb();
  await db.run('DELETE FROM users WHERE id = ?', [req.params.id]);
  invalidateUserCache(req.params.id);
  dropPartyMember(req.params.id);
  res.json({ message: 'User deleted successfully' });
}));

export default router;
