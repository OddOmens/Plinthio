import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { getDb } from '../config/database.js';
import { classifyAddress, normalizeIp, requestLocation } from './network.js';
import { oneLineError } from './logger.js';

// ─── Signed-in devices ───────────────────────────────────────────────────────
// Each sign-in is a row in user_sessions, and its tokens carry the row's id as `sid`. Signing
// a device out marks the row revoked, which ends its tokens at once. Tokens from before this
// carry no sid and keep working; they get a row the next time they are renewed (see
// legacySessionId).

export const SESSION_VIAS = ['password', 'two-factor', 'code', 'setup'];
export const MAX_SESSION_NAME_LENGTH = 40;

// Activity is written at most this often per session, so a busy player doesn't write on
// every request.
export const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
// A live session is remembered this long, so each request doesn't read its row.
const LIVE_CACHE_MS = 60 * 1000;
const MAX_TRACKED = 10000;
const DAY_MS = 24 * 60 * 60 * 1000;

// How long a token signed with `expiresIn` lasts, read off one so the setting is understood
// exactly as jsonwebtoken understands it.
function lifetimeMs(expiresIn, fallback) {
  try {
    const { iat, exp } = jwt.decode(jwt.sign({}, 'lifetime', { expiresIn }));
    if (exp > iat) return (exp - iat) * 1000;
  } catch { /* fall through */ }
  return fallback;
}

// The longest a session's tokens can outlive its last use: media tokens too, in case
// MEDIA_TOKEN_EXPIRES_IN is set longer than a session token lasts.
function tokenLifetimeMs() {
  return Math.max(lifetimeMs(config.jwtExpiresIn, 7 * DAY_MS), lifetimeMs(config.mediaTokenExpiresIn, DAY_MS));
}

export function newSessionId() {
  return crypto.randomBytes(16).toString('hex');
}

// A session token from before devices were listed gets the session whose id comes from the
// token itself. Renewing the same old token twice (two tabs, or an app that lost the new one)
// then lands on one device, and signing that device out ends the old token as well.
export function legacySessionId(token) {
  return crypto.createHmac('sha256', config.jwtSecret).update(`legacy-session:${token}`).digest('hex').slice(0, 32);
}

// The caller's own session: its token's sid, or the one its old token was given.
export function currentSessionId(req) {
  return req.sessionId || req.legacySessionId || null;
}

// The name someone gives a device: one short line, or null to clear it.
export function cleanSessionName(raw) {
  if (raw === null || raw === undefined) return { name: null };
  if (typeof raw !== 'string') return { problem: 'A device name must be text' };
  const name = raw.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return { name: null };
  if ([...name].length > MAX_SESSION_NAME_LENGTH) return { problem: `A device name can be at most ${MAX_SESSION_NAME_LENGTH} characters` };
  return { name };
}

// ─── What a user agent is ────────────────────────────────────────────────────
// Only for showing people their devices, so a rough answer is fine. The apps send:
//   Apple app (iPhone, iPad, Mac, Apple TV): URLSession's default, "Plinthio/1 CFNetwork/… Darwin/…"
//   Google TV app: OkHttp's default, "okhttp/5.x"
//   desktop app: a web view, so a browser's user agent (on a Mac without "Safari/")
function platformOf(ua) {
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Tizen|SMART-TV/i.test(ua)) return 'Samsung TV';
  if (/Web0S|webOS/.test(ua)) return 'LG TV';
  if (/CrKey/.test(ua)) return 'Chromecast';
  if (/Android/.test(ua)) return /Android TV|AFT|BRAVIA|GoogleTV/i.test(ua) ? 'Android TV' : 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Linux|X11/.test(ua)) return 'Linux';
  return null;
}

function browserOf(ua) {
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
  if (/Chrome\/|CriOS\/|Chromium\//.test(ua)) return 'Chrome';
  if (/Version\/[\d.]+.*Safari\//.test(ua)) return 'Safari';
  return null;
}

export function describeUserAgent(raw) {
  const ua = typeof raw === 'string' ? raw.trim() : '';
  if (!ua) return { client: 'other', description: 'Unknown device' };

  if (/Plinthio-Desktop\//.test(ua)) {
    const platform = platformOf(ua);
    return { client: 'desktop-app', description: platform ? `Plinthio for ${platform}` : 'Plinthio for desktop' };
  }
  if (/Plinthio[- ]?Server/i.test(ua)) return { client: 'server-app', description: 'Plinthio Server app' };
  if (/Plinthio-?(Android)?TV\//i.test(ua) || /^okhttp\//i.test(ua)) return { client: 'tv-app', description: 'Plinthio for Google TV' };
  if (/Plinthio-Android\//.test(ua) || /^Dalvik\//.test(ua)) return { client: 'android-app', description: 'Plinthio for Android' };
  if (/^Plinthio(-iOS)?\/\S+\s+CFNetwork\//.test(ua) || /^Plinthio(-iOS)?\/\S+.*Darwin\//.test(ua)) {
    return { client: 'ios-app', description: 'Plinthio for Apple devices' };
  }

  const platform = platformOf(ua);
  const browser = browserOf(ua);
  if (/^Mozilla\//.test(ua) && platform) {
    if (!browser && /AppleWebKit/.test(ua)) {
      // A web view without a browser's name: on a Mac that is the desktop app, on an iPhone
      // or iPad the web app opened from the Home Screen.
      if (platform === 'Mac') return { client: 'desktop-app', description: 'Plinthio for Mac' };
      if (platform === 'iPhone' || platform === 'iPad') return { client: 'browser', description: `Home Screen app on ${platform}` };
    }
    return { client: 'browser', description: browser ? `${browser} on ${platform}` : `Browser on ${platform}` };
  }
  if (browser) return { client: 'browser', description: browser };

  // Anything else (a script, curl): its first product name.
  const product = ua.split(/[\s/;(]/)[0].slice(0, 40);
  return { client: 'other', description: product || 'Unknown device' };
}

// ─── Which sessions are live ─────────────────────────────────────────────────
// Only live answers are remembered, and every way a session ends goes through this file and
// forgets it, so a signed-out device is refused on its very next request. `epoch` moves on
// each sign-out, so a check that read the row before one can't remember a stale answer.
const live = new Map();
let epoch = 0;

function forgetLive(predicate) {
  epoch += 1;
  for (const [sid, entry] of live) if (predicate(sid, entry)) live.delete(sid);
}

// Whether session `sid` exists, belongs to `userId` and hasn't been signed out. With
// `legacy` (an id from legacySessionId) a missing row is fine too: that old token simply
// hasn't been renewed yet.
export async function sessionIsLive(sid, userId, { legacy = false } = {}, now = Date.now()) {
  if (typeof sid !== 'string' || !sid) return false;
  const cached = live.get(sid);
  if (cached && cached.until > now) return cached.userId === userId;
  const startedAt = epoch;
  const db = await getDb();
  const row = await db.get('SELECT user_id, revoked_at FROM user_sessions WHERE id = ?', [sid]);
  const ok = row ? row.user_id === userId && !row.revoked_at : legacy;
  if (ok && startedAt === epoch) {
    if (live.size >= MAX_TRACKED) live.clear();
    live.set(sid, { userId, until: now + LIVE_CACHE_MS });
  }
  return ok;
}

// ─── Last activity ───────────────────────────────────────────────────────────
const lastTouched = new Map();

// Whether it's time to write this session's activity again; notes it as written if so.
export function shouldTouch(sid, now = Date.now()) {
  const last = lastTouched.get(sid);
  if (last !== undefined && now - last < TOUCH_INTERVAL_MS) return false;
  if (lastTouched.size >= MAX_TRACKED) {
    for (const [k, t] of lastTouched) if (now - t >= TOUCH_INTERVAL_MS) lastTouched.delete(k);
    if (lastTouched.size >= MAX_TRACKED) lastTouched.clear();
  }
  lastTouched.set(sid, now);
  return true;
}

// Records that a session was just used, from where. Never fails the request.
export function touchSession(req, sid) {
  if (!shouldTouch(sid)) return;
  Promise.all([getDb(), requestLocation(req)])
    .then(([db, loc]) => db.run(
      'UPDATE user_sessions SET last_seen_at = CURRENT_TIMESTAMP, ip = ?, network = ? WHERE id = ? AND revoked_at IS NULL',
      [loc.ip, loc.where, sid]
    ))
    .catch((err) => console.error('[auth] could not note session activity:', oneLineError(err)));
}

// ─── Starting and ending sessions ────────────────────────────────────────────

// A new session for `userId`, signed in by this request. `where` is home/tailscale/outside.
// `id` is only given for an old token's session, which may already exist.
export async function createSession(db, req, { userId, via = null, name = null, where = null, id = newSessionId() }) {
  const userAgent = typeof req.headers?.['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 512) : null;
  const { client } = describeUserAgent(userAgent);
  await db.run(
    `INSERT OR IGNORE INTO user_sessions (id, user_id, name, user_agent, client, ip, network, via)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, cleanSessionName(name).name || null, userAgent, client, normalizeIp(req.ip) || null, where || classifyAddress(req.ip), SESSION_VIAS.includes(via) ? via : null]
  );
  lastTouched.set(id, Date.now());
  return id;
}

// Signs one session out. True when it was the user's and still live.
export async function revokeSession(db, userId, sid) {
  const result = await db.run(
    'UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    [sid, userId]
  );
  forgetLive((id) => id === sid);
  return result.changes > 0;
}

// Signs out every session of the user's except `keepSid` (none kept when it's null). Returns how many.
export async function revokeUserSessions(db, userId, { keepSid = null } = {}) {
  const result = await db.run(
    'UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL AND id IS NOT ?',
    [userId, keepSid]
  );
  forgetLive((id, entry) => entry.userId === userId && id !== keepSid);
  return result.changes || 0;
}

// Drops sessions nobody can still be using: idle past a token's lifetime plus a day, or
// signed out more than a day ago. A signed-out session made for an old token (via NULL) is
// kept until that token has expired, or the old token would work again once it was gone.
// `userId` limits it to one account.
export async function pruneSessions(db, { userId = null } = {}) {
  db = db || await getDb();
  const idle = `-${Math.round((tokenLifetimeMs() + DAY_MS) / 1000)} seconds`;
  const result = await db.run(
    `DELETE FROM user_sessions
     WHERE (last_seen_at < datetime('now', ?)
        OR (revoked_at < datetime('now', '-1 day') AND (via IS NOT NULL OR created_at < datetime('now', ?))))
       AND (? IS NULL OR user_id = ?)`,
    [idle, idle, userId, userId]
  );
  return result.changes || 0;
}

// ─── Listing ─────────────────────────────────────────────────────────────────

function present(row, currentSid) {
  const { client, description } = describeUserAgent(row.user_agent);
  return {
    id: row.id,
    name: row.name || null,
    description,
    client: row.user_agent ? client : (row.client || client),
    network: row.network || null,
    ip: row.ip || null,
    via: row.via || null,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    current: !!currentSid && row.id === currentSid
  };
}

// The user's live sessions, most recently used first. `currentSid` is marked current.
export async function listSessions(db, userId, currentSid = null) {
  await pruneSessions(db, { userId });
  const rows = await db.all(
    `SELECT id, name, user_agent, client, ip, network, via, created_at, last_seen_at
     FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL
     ORDER BY last_seen_at DESC, created_at DESC`,
    [userId]
  );
  return rows.map((row) => present(row, currentSid));
}

export async function getSession(db, userId, sid) {
  const row = await db.get(
    `SELECT id, name, user_agent, client, ip, network, via, created_at, last_seen_at
     FROM user_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
    [sid, userId]
  );
  return row || null;
}

export async function renameSession(db, userId, sid, name, currentSid = null) {
  const result = await db.run(
    'UPDATE user_sessions SET name = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    [name, sid, userId]
  );
  if (!result.changes) return null;
  return present(await getSession(db, userId, sid), currentSid);
}

export { present as presentSession };
