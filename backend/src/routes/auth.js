import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import net from 'net';
import { getDb } from '../config/database.js';
import { config } from '../config/env.js';
import {
  authenticateToken, invalidateUserCache, requireSession, signMediaToken, signSessionToken,
  FailureLock, confirmLock, checkOwnPassword, sendConfirmProblem
} from '../middleware/auth.js';
import { scanLibrary } from '../services/scanner.js';
import { logger, oneLineError } from '../services/logger.js';
import { LIBRARY_TYPES, resolveLibraryPath, listMediaDirectories } from './libraries.js';
import { ALL_MEDIA_TYPES } from '../config/mediaTypes.js';
import { handle, serverError } from '../utils/http.js';
import { sendError } from '../errors.js';
import { normalizeUsername, USERNAME_RULE } from '../utils/username.js';
import { requestLocation, outsideAccessError, outsideAccessProblem, saveNetworkSettings, getNetworkSettings, refusedAwayWithoutTwoFactor, UNTRUSTED_PROXY_HINT } from '../services/network.js';
import { isPrivateHostName, tlsSettings } from '../services/tls.js';
import {
  newSecret, otpauthUri, verifyTotp, sealSecret, openSecret, newRecoveryCodes, useRecoveryCode,
  recoveryCodesLeft, createChallenge, takeChallengeAttempt, endChallenge
} from '../services/twoFactor.js';
import { getSetting, setSetting } from '../services/settings.js';
import { dropUser as dropPartyMember } from '../services/party.js';
import {
  startPairing, pairingForCode, approvePairing, denyPairing, pairingForDevice, endPairing,
  PAIRING_TTL_MS, POLL_INTERVAL_SECONDS
} from '../services/deviceLogin.js';
import {
  createSession, revokeSession, revokeUserSessions, listSessions, renameSession, cleanSessionName, getSession, presentSession,
  currentSessionId
} from '../services/sessions.js';

const router = express.Router();
const VALID_ROLES = ['admin', 'editor', 'viewer'];
// A throwaway hash at the same cost factor as real ones (see the unknown-user login path).
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

router.get('/setup-status', async (req, res) => {
  try {
    const db = await getDb();
    const countResult = await db.get('SELECT COUNT(*) as count FROM users');
    res.json({ isSetup: countResult.count > 0 });
  } catch (err) {
    // Unauthenticated routes: the raw error stays in the server log.
    console.error('[auth] setup-status failed:', oneLineError(err));
    res.status(500).json({ error: 'Could not read server setup status' });
  }
});

// First-run folder picker: unauthenticated but only before setup, when the server could be
// claimed anyway. Setup is home-network (or Tailscale) only, so an exposed fresh server
// can't be taken over.

// Stops another site's page, opened on the home network, from claiming the server. Trusts
// Sec-Fetch-Site when present (unforgeable), else Origin must match the request address.
function crossSiteRequest(req) {
  const site = req.headers['sec-fetch-site'];
  if (site) return site !== 'same-origin' && site !== 'none';
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host !== req.headers.host;
  } catch {
    return true;
  }
}

// DNS rebinding defence: before setup, only answer under names an outsider can't point here
// (IP, localhost, bare machine name, .local/.lan/.home/.home.arpa/.internal, Tailscale, or
// TLS_HOSTNAMES).
function hostWithoutPort(raw) {
  const host = String(raw || '').trim().toLowerCase();
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']') === -1 ? undefined : host.indexOf(']'));
  return host.replace(/:\d+$/, '');
}

function isSetupHost(raw) {
  const name = hostWithoutPort(raw);
  if (!name) return false;
  if (net.isIP(name)) return true;
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(name)) return false;
  return !name.includes('.') || isPrivateHostName(name) || name.endsWith('.ts.net') || tlsSettings.extraNames.includes(name);
}

// Why first-run setup can't be done by this request: { code, message }, or null when it can.
async function setupRefusal(req) {
  if (crossSiteRequest(req)) return { code: 'P003', message: 'Set Plinthio up from its own page' };
  // Both the name the browser asked for and, behind a trusted proxy, the one it forwarded.
  if (!isSetupHost(req.headers.host) || !isSetupHost(req.hostname)) {
    return {
      code: 'P003',
      message: 'For first-time setup, open Plinthio by its IP address (for example http://192.168.1.20:8088) instead of a domain name'
    };
  }
  const loc = await requestLocation(req);
  if (loc.where === 'outside') {
    return { code: 'P109', message: loc.untrustedProxy ? `Set Plinthio up from your home network. ${UNTRUSTED_PROXY_HINT}` : 'Set Plinthio up from your home network' };
  }
  return null;
}

router.get('/setup/browse', async (req, res) => {
  try {
    const refusal = await setupRefusal(req);
    if (refusal) return sendError(req, res, refusal.code, { message: refusal.message });
    const db = await getDb();
    const countResult = await db.get('SELECT COUNT(*) as count FROM users');
    if (countResult.count > 0) {
      return res.status(403).json({ error: 'Server is already set up' });
    }
    res.json(listMediaDirectories(req.query.dir));
  } catch (err) {
    // A folder that can't be read (disconnected drive → EIO) gets its library code (P201).
    serverError(req, res, err, 'Could not list folders');
  }
});

// First-run setup. One at a time, or two concurrent requests could both create an admin
// while bcrypt runs.
let setupInFlight = false;

router.post('/setup', async (req, res) => {
  const { username, password, theme = 'dark', serverName, enabledMediaTypes, libraries = [], extraUsers = [], access = {} } = req.body;

  const refusal = await setupRefusal(req);
  if (refusal) {
    return sendError(req, res, refusal.code, { message: refusal.message });
  }
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Admin username and password (min 8 chars) are required' });
  }
  const adminName = normalizeUsername(username);
  if (!adminName) {
    return res.status(400).json({ error: USERNAME_RULE });
  }
  if (setupInFlight) {
    return res.status(409).json({ error: 'Setup is already in progress' });
  }

  setupInFlight = true;
  let inTransaction = false;
  let db;
  try {
    db = await getDb();
    const countResult = await db.get('SELECT COUNT(*) as count FROM users');

    if (countResult.count > 0) {
      return res.status(400).json({ error: 'Server is already set up. Please log in.' });
    }

    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);
    const mediaTypes = Array.isArray(enabledMediaTypes) && enabledMediaTypes.length > 0
      ? enabledMediaTypes.filter((t) => ALL_MEDIA_TYPES.includes(t))
      : ALL_MEDIA_TYPES;

    // The wizard already covered onboarding for the admin; other accounts get it on first login.
    const adminPrefs = JSON.stringify({
      theme: theme === 'light' ? 'light' : 'dark',
      enabledMediaTypes: mediaTypes.length > 0 ? mediaTypes : ALL_MEDIA_TYPES,
      defaultView: 'all',
      onboardingComplete: true
    });

    // Validate and hash extra accounts before writing, skipping duplicate names, so setup
    // can't fail halfway.
    const takenNames = new Set([adminName]);
    const extraRows = [];
    for (const u of Array.isArray(extraUsers) ? extraUsers : []) {
      const name = normalizeUsername(u?.username);
      if (!name || takenNames.has(name) || typeof u.password !== 'string' || u.password.length < 8) continue;
      takenNames.add(name);
      extraRows.push({
        id: crypto.randomUUID(),
        username: name,
        hash: await bcrypt.hash(u.password, 10),
        role: VALID_ROLES.includes(u.role) ? u.role : 'viewer'
      });
    }

    const libraryRows = [];
    for (const lib of Array.isArray(libraries) ? libraries : []) {
      if (!lib || typeof lib.name !== 'string' || !lib.name.trim() || typeof lib.path !== 'string' || !lib.path) continue;
      if (!LIBRARY_TYPES.includes(lib.type)) continue;
      // Same host-path mapping as Admin "Add Library" (/media/you/Drive/Books → /media/Books).
      libraryRows.push({ id: crypto.randomUUID(), name: lib.name.trim(), path: resolveLibraryPath(lib.path), type: lib.type });
    }

    await db.run('BEGIN IMMEDIATE');
    inTransaction = true;

    await db.run(
      'INSERT INTO users (id, username, password_hash, role, preferences) VALUES (?, ?, ?, ?, ?)',
      [userId, adminName, passwordHash, 'admin', adminPrefs]
    );

    if (typeof serverName === 'string' && serverName.trim()) {
      await setSetting(db, 'server_name', serverName.trim());
    }

    for (const lib of libraryRows) {
      await db.run('INSERT INTO libraries (id, name, path, type) VALUES (?, ?, ?, ?)', [lib.id, lib.name, lib.path, lib.type]);
    }

    // A new server is home-only unless the wizard's Access step opened it up.
    await saveNetworkSettings(db, {
      remoteAccess: access.remoteAccess === true,
      tailscaleIsHome: access.tailscaleIsHome !== false,
      require2faOutside: access.require2faOutside === true
    });

    const userPrefs = JSON.stringify({ theme: 'dark', enabledMediaTypes: mediaTypes.length > 0 ? mediaTypes : ALL_MEDIA_TYPES, defaultView: 'all' });
    for (const u of extraRows) {
      await db.run(
        'INSERT INTO users (id, username, password_hash, role, preferences) VALUES (?, ?, ?, ?, ?)',
        [u.id, u.username, u.hash, u.role, userPrefs]
      );
    }

    await db.run('COMMIT');
    inTransaction = false;

    // First scans run in the background so setup returns immediately.
    for (const lib of libraryRows) {
      scanLibrary(lib.id).catch((err) =>
        logger.error('scan', `Initial scan failed for "${lib.name}": ${err.message}`, { libraryId: lib.id })
      );
    }

    const sid = await createSession(db, req, { userId, via: 'setup', where: (await requestLocation(req)).where });
    const token = signSessionToken({ id: userId, username: adminName, role: 'admin', token_version: 0 }, sid);

    res.json({
      message: 'Server initialized successfully',
      token,
      mediaToken: signMediaToken({ id: userId, token_version: 0 }, sid),
      user: { id: userId, username: adminName, role: 'admin', avatar: null, expires_at: null, preferences: JSON.parse(adminPrefs) }
    });
  } catch (err) {
    if (inTransaction) {
      await db.run('ROLLBACK').catch(() => {});
    }
    console.error('[auth] setup failed:', oneLineError(err));
    res.status(500).json({ error: 'Server setup failed. Check the server logs for details.' });
  } finally {
    setupInFlight = false;
  }
});

// The session a successful sign-in gets, as the login, two-factor and sign-in code routes all
// return it. `via` is how they signed in, `name` what a code sign-in's device called itself,
// and `extra` anything a route adds to the answer.
async function issueSession(req, res, db, user, where, { via, name = null, extra = {} }) {
  const sid = await createSession(db, req, { userId: user.id, via, name, where });
  const token = signSessionToken(user, sid);
  const ip = req.ip;
  await db.run(
    'UPDATE users SET last_login_at = CURRENT_TIMESTAMP, last_login_ip = ?, last_login_network = ? WHERE id = ?',
    [ip, where, user.id]
  );
  await recordLoginAttempt(db, { userId: user.id, username: user.username, success: true, ip, userAgent: req.headers['user-agent'] || null, network: where });
  logger.info('auth', `"${user.username}" signed in${where === 'home' ? '' : ` (${where === 'tailscale' ? 'Tailscale' : 'outside the home network'})`}`, { ip });

  let preferences = { enabledMediaTypes: ALL_MEDIA_TYPES, defaultView: 'all' };
  if (user.preferences) {
    try { preferences = JSON.parse(user.preferences); } catch (e) {}
  }
  res.json({
    ...extra,
    token,
    mediaToken: signMediaToken(user, sid),
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      avatar: user.avatar || null,
      expires_at: user.expires_at || null,
      // As /auth/me reports it, so Kids Mode screens are right from the first sign-in.
      kids_mode: user.kids_mode ? 1 : 0,
      preferences
    }
  });
}

// Login checks, in order:
//   1. home-only server refuses outside sign-ins before the password (P109)
//   2. password (P107) and expiry (P103)
//   3. home-only account from outside
//   4. two-factor: a challenge for /login/2fa, or refusal from outside without 2FA where required
// From outside, 3, 4's refusal and expiry answer like a wrong password, so they don't confirm
// a correct guess. That answer still says what else it might be (AWAY_SIGN_IN_MESSAGE), and
// the real reason goes to the log and the sign-in history, where admins and the account's
// owner can see it.
//
// Per-account limit on wrong passwords from outside, on top of the per-address one. Home
// sign-ins are never held back, so outsiders can't lock the household out.
const OUTSIDE_FAILS_PER_ACCOUNT = 10;
const OUTSIDE_FAIL_WINDOW_MS = 15 * 60 * 1000;
const outsideFails = new Map();

function outsideFailKey(username) {
  return username.trim().toLowerCase().slice(0, 64);
}

function outsideLocked(username) {
  const entry = outsideFails.get(outsideFailKey(username));
  if (!entry) return false;
  if (Date.now() - entry.since > OUTSIDE_FAIL_WINDOW_MS) {
    outsideFails.delete(outsideFailKey(username));
    return false;
  }
  return entry.count >= OUTSIDE_FAILS_PER_ACCOUNT;
}

function noteOutsideFail(username) {
  const key = outsideFailKey(username);
  const now = Date.now();
  const entry = outsideFails.get(key);
  if (entry && now - entry.since <= OUTSIDE_FAIL_WINDOW_MS) {
    entry.count += 1;
    return;
  }
  if (outsideFails.size >= 10000) {
    for (const [k, e] of outsideFails) if (now - e.since > OUTSIDE_FAIL_WINDOW_MS) outsideFails.delete(k);
    if (outsideFails.size >= 10000) outsideFails.delete(outsideFails.keys().next().value);
  }
  outsideFails.set(key, { count: 1, since: now });
}

// Every refused sign-in from outside gets exactly this, wrong password included, so it gives
// nothing away. It keeps P107 and its status for the apps, which show the text as it comes.
export const AWAY_SIGN_IN_MESSAGE = 'Wrong username or password. Away from home, an account may also need two-factor or be limited to the home network; ask the server\'s admin.';

// Wrong 2FA codes per account (each correct password starts a fresh challenge, and addresses
// are cheap). Home and away counted separately, so an outsider can't lock out the owner.
const codeLock = new FailureLock();
const codeLockKey = (userId, away) => `${userId}:${away ? 'away' : 'home'}`;

// An unknown username is often a mistyped password, so only its first two characters and
// length are logged.
export function maskUnknownUsername(raw) {
  const name = String(raw || '').trim();
  const length = [...name].length;
  return `${[...name].slice(0, 2).join('')}… (${length} character${length === 1 ? '' : 's'}, no such account)`;
}

// Sign-in only from our own page, apps (no Origin) or origins named in CORS_ORIGIN, so with
// CORS_ORIGIN=* other sites can't guess passwords from inside the home network. Without
// Sec-Fetch-Site, Origin vs Host is only compared when CORS is `*` (a Host-rewriting proxy
// would trip it).
function crossSiteSignIn(req) {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  const allowed = config.corsOrigin;
  if (origin && allowed && allowed !== '*' && [].concat(allowed).includes(origin)) return false;
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'cross-site';
  return allowed === '*' && crossSiteRequest(req);
}

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const ip = req.ip;
  const userAgent = req.headers['user-agent'] || null;

  if (crossSiteSignIn(req)) {
    return sendError(req, res, 'P003', { message: 'Sign in from Plinthio\'s own page' });
  }
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  try {
    const db = await getDb();
    const loc = await requestLocation(req);
    const user = await db.get('SELECT * FROM users WHERE username = ?', [username.trim()]);
    // What the logs and the sign-in history call whoever this is.
    const shown = user ? user.username : maskUnknownUsername(username);

    if (loc.away && !loc.settings.remoteAccess) {
      logger.warn('auth', `Refused an outside sign-in for "${shown}": the server is home-only${loc.untrustedProxy ? ' (the request came through a reverse proxy that TRUST_PROXY does not cover, so it counts as outside)' : ''}`, { ip });
      return sendError(req, res, 'P109', loc.untrustedProxy
        ? { message: `This server can only be used from its home network. ${UNTRUSTED_PROXY_HINT}` }
        : {});
    }

    if (loc.away && outsideLocked(username)) {
      logger.warn('auth', `Held back an outside sign-in for "${shown}": too many wrong passwords`, { ip });
      return sendError(req, res, 'P108');
    }

    // Recorded with the real reason, logged, and counted against the account from outside.
    const fail = async (logLine, code = 'P107', reason = code) => {
      if (loc.away) noteOutsideFail(username);
      await recordLoginAttempt(db, { userId: user?.id || null, username: shown, success: false, ip, userAgent, network: loc.where, reason });
      logger.warn('auth', logLine, { ip });
      if (loc.away) return sendError(req, res, 'P107', { message: AWAY_SIGN_IN_MESSAGE, extra: { away: true } });
      return sendError(req, res, code);
    };

    if (!user) {
      // Same bcrypt time as a real account, so timing doesn't reveal which usernames exist.
      await bcrypt.compare(password, DUMMY_HASH);
      return fail(`Failed sign-in attempt for unknown username "${shown}"`, 'P107', 'unknown_user');
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      return fail(`Failed sign-in attempt for "${user.username}" (wrong password)`);
    }

    if (user.expires_at && new Date(user.expires_at).getTime() <= Date.now()) {
      return fail(`Failed sign-in attempt for expired account "${user.username}"`, 'P103');
    }

    const blocked = await outsideAccessError(req, user);
    if (blocked) {
      return fail(`Refused an outside sign-in for home-only account "${user.username}" (the password was right; they were told only that sign-in failed)`, blocked);
    }

    if (user.totp_enabled_at) {
      const challenge = createChallenge(user, { where: loc.where });
      return res.json({ twoFactorRequired: true, challenge });
    }
    if (loc.away && loc.settings.require2faOutside) {
      return fail(`Refused an outside sign-in for "${user.username}": two-factor is required away from home and isn't set up (the password was right; they were told only that sign-in failed)`, 'P112');
    }

    await issueSession(req, res, db, user, loc.where, { via: 'password' });
  } catch (err) {
    console.error('[auth] login failed:', oneLineError(err));
    res.status(500).json({ error: 'Login failed. Check the server logs for details.' });
  }
});

// Second step: the /login challenge plus an authenticator or backup code. Five tries per
// challenge (then P113), plus codeLock.
router.post('/login/2fa', async (req, res) => {
  const { challenge, code, recoveryCode } = req.body || {};
  const ip = req.ip;
  const userAgent = req.headers['user-agent'] || null;
  if (crossSiteSignIn(req)) {
    return sendError(req, res, 'P003', { message: 'Sign in from Plinthio\'s own page' });
  }
  const pending = takeChallengeAttempt(challenge);
  if (!pending) return sendError(req, res, 'P113');

  try {
    const db = await getDb();
    const user = await db.get('SELECT * FROM users WHERE id = ?', [pending.userId]);
    // The account changed under the challenge: start over.
    if (!user || (user.token_version || 0) !== pending.tokenVersion || !user.totp_enabled_at ||
        (user.expires_at && new Date(user.expires_at).getTime() <= Date.now())) {
      endChallenge(challenge);
      return sendError(req, res, 'P113');
    }
    const blocked = await outsideAccessError(req, user);
    if (blocked) {
      endChallenge(challenge);
      return sendError(req, res, blocked);
    }

    const loc = await requestLocation(req);
    const lockKey = codeLockKey(user.id, loc.away);
    if (codeLock.heldFor(lockKey)) {
      endChallenge(challenge);
      logger.warn('auth', `Held back a two-factor code for "${user.username}": too many wrong codes`, { ip });
      return sendError(req, res, 'P108');
    }

    let ok = false;
    if (recoveryCode) {
      const updated = useRecoveryCode(user.totp_recovery, recoveryCode);
      if (updated) {
        await db.run('UPDATE users SET totp_recovery = ? WHERE id = ?', [updated, user.id]);
        logger.warn('auth', `"${user.username}" signed in with a backup code (${recoveryCodesLeft(updated)} left)`, { ip });
        ok = true;
      }
    } else {
      const secret = openSecret(user.totp_secret);
      const step = secret ? verifyTotp(secret, code, { lastStep: user.totp_last_step }) : null;
      if (step !== null) {
        // Only if no other request used this step meanwhile: each code works once.
        const claimed = await db.run(
          'UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)',
          [step, user.id, step]
        );
        ok = claimed.changes === 1;
      }
    }

    if (!ok) {
      // They have the password, so outside wrong codes also count toward the outside lock.
      const result = codeLock.fail(lockKey);
      if (loc.away) noteOutsideFail(user.username);
      await recordLoginAttempt(db, { userId: user.id, username: user.username, success: false, ip, userAgent, network: pending.where, reason: 'P111' });
      logger.warn('auth', result.held
        ? `${result.count} wrong two-factor codes for "${user.username}" ${loc.away ? 'from outside' : 'at home'}: whoever is trying has the password. Code entry ${loc.away ? 'from outside' : 'at home'} is held for ${result.minutes} minutes`
        : `Wrong two-factor code for "${user.username}"`, { ip });
      return sendError(req, res, 'P111');
    }

    codeLock.succeed(lockKey);
    endChallenge(challenge);
    await issueSession(req, res, db, user, loc.where, { via: 'two-factor' });
  } catch (err) {
    console.error('[auth] two-factor sign-in failed:', oneLineError(err));
    res.status(500).json({ error: 'Sign-in failed. Check the server logs for details.' });
  }
});

// ─── Sign in with a code ─────────────────────────────────────────────────────────────────
// For TVs and other devices that are awkward to type on (services/deviceLogin.js):
//   1. the device starts a pairing and shows its code
//   2. someone signed in elsewhere looks the code up, then approves or refuses it
//   3. the device, asking every few seconds with its own secret, is given a session
// The session is an ordinary one, so every rule a sign-in is held to still applies to it.

// The web app's page for entering a code. A device shows this after the server's address.
const DEVICE_VERIFY_PATH = '/link';

router.post('/device/start', handle(async (req, res) => {
  if (crossSiteSignIn(req)) {
    return sendError(req, res, 'P003', { message: 'Sign in from Plinthio\'s own page' });
  }
  // A home-only server refuses outside sign-ins before anything else, as /login does.
  const loc = await requestLocation(req);
  if (loc.away && !loc.settings.remoteAccess) {
    return sendError(req, res, 'P109', loc.untrustedProxy
      ? { message: `This server can only be used from its home network. ${UNTRUSTED_PROXY_HINT}` }
      : {});
  }
  const { pairing, problem } = startPairing({ deviceName: req.body?.deviceName, address: loc.ip, where: loc.where });
  if (problem) {
    logger.warn('auth', problem === 'address'
      ? 'Refused a new sign-in code: too many from this address are still waiting'
      : 'Refused a new sign-in code: too many are still waiting', { ip: req.ip });
    return sendError(req, res, problem === 'address' ? 'P005' : 'P006');
  }
  res.json({
    code: pairing.code,
    deviceToken: pairing.deviceToken,
    expiresIn: Math.round(PAIRING_TTL_MS / 1000),
    interval: POLL_INTERVAL_SECONDS,
    verifyPath: DEVICE_VERIFY_PATH
  });
}));

// The device asks whether its code has been answered. Approved, it gets its session here, once.
router.post('/device/poll', handle(async (req, res) => {
  if (crossSiteSignIn(req)) {
    return sendError(req, res, 'P003', { message: 'Sign in from Plinthio\'s own page' });
  }
  const pairing = pairingForDevice(req.body?.deviceToken);
  if (!pairing) return sendError(req, res, 'P114');
  if (pairing.status === 'pending') return res.json({ status: 'pending' });

  // Answered: ended before anything is awaited, so two requests at once can't both be served.
  endPairing(pairing);
  if (pairing.status === 'denied') return res.json({ status: 'denied' });

  const db = await getDb();
  const user = await db.get('SELECT * FROM users WHERE id = ?', [pairing.userId]);
  // The account was removed, or signed out everywhere, after it approved: start over.
  if (!user || (user.token_version || 0) !== pairing.tokenVersion) return sendError(req, res, 'P114');
  if (user.expires_at && new Date(user.expires_at).getTime() <= Date.now()) return sendError(req, res, 'P103');
  // Judged where the device is, not where it was approved from: a home-only account can't put
  // a TV outside the home on, and neither can one without two-factor where that is required.
  const blocked = await outsideAccessProblem(req, user, { session: true });
  if (blocked) {
    logger.warn('auth', `Refused the sign-in code "${user.username}" approved: the device is outside the home network (${blocked.code})`, { ip: req.ip });
    return sendError(req, res, blocked.code, blocked.message ? { message: blocked.message } : {});
  }
  const loc = await requestLocation(req);
  await issueSession(req, res, db, user, loc.where, { via: 'code', name: pairing.deviceName, extra: { status: 'approved' } });
}));

// Wrong codes per account. A code only names a pairing, but each try is still a guess at
// someone else's TV.
const pairingCodeLock = new FailureLock();

// The pairing a signed-in person's code names, or null after sending why not.
function pairingToAnswer(req, res) {
  if (pairingCodeLock.heldFor(req.user.id)) {
    sendError(req, res, 'P108', { message: 'Too many wrong answers. Wait a while, then try again' });
    return null;
  }
  const pairing = pairingForCode(req.body?.code);
  if (pairing) return pairing;
  const result = pairingCodeLock.fail(req.user.id);
  if (result.held) {
    logger.warn('auth', `"${req.user.username}" entered ${result.count} wrong sign-in codes running: code entry for this account is held for ${result.minutes} minutes`, { ip: req.ip });
  }
  sendError(req, res, 'P114');
  return null;
}

// What a code would sign in, so the person can check it is their own device before approving.
// Session only, like approving: a key acts as its owner but can't become a session.
router.post('/device/lookup', authenticateToken, requireSession, (req, res) => {
  const pairing = pairingToAnswer(req, res);
  if (!pairing) return;
  res.json({
    deviceName: pairing.deviceName,
    where: pairing.where,
    expiresIn: Math.max(0, Math.round((pairing.expiresAt - Date.now()) / 1000))
  });
});

router.post('/device/approve', authenticateToken, requireSession, (req, res) => {
  const pairing = pairingToAnswer(req, res);
  if (!pairing) return;
  approvePairing(pairing, req.user);
  pairingCodeLock.succeed(req.user.id);
  logger.info('auth', `"${req.user.username}" approved a sign-in code for ${pairing.deviceName ? `"${pairing.deviceName}"` : 'a device'}${pairing.where === 'home' ? '' : ` (the device is ${pairing.where === 'tailscale' ? 'on Tailscale' : 'outside the home network'})`}`, { ip: req.ip });
  res.json({ approved: true, deviceName: pairing.deviceName });
});

router.post('/device/deny', authenticateToken, requireSession, (req, res) => {
  const pairing = pairingToAnswer(req, res);
  if (!pairing) return;
  denyPairing(pairing);
  logger.info('auth', `"${req.user.username}" refused a sign-in code for ${pairing.deviceName ? `"${pairing.deviceName}"` : 'a device'}`, { ip: req.ip });
  res.json({ denied: true });
});

// Whether this device is outside the home network, and whether that's allowed.
router.get('/access', handle(async (req, res) => {
  const loc = await requestLocation(req);
  res.json({
    where: loc.where,
    away: loc.away,
    allowed: !loc.away || loc.settings.remoteAccess,
    twoFactorRequired: loc.away && loc.settings.require2faOutside
  });
}));

async function recordLoginAttempt(db, { userId, username, success, ip, userAgent, network = null, reason = null }) {
  try {
    await db.run(
      'INSERT INTO login_history (user_id, username, success, ip_address, user_agent, network, reason) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userId, username, success ? 1 : 0, ip, userAgent, network, success ? null : reason]
    );
  } catch (err) {
    // Sign-in tracking must never break login
    console.error('[auth] failed to record login history:', oneLineError(err));
  }
}

router.get('/me', authenticateToken, (req, res) => {
  res.json({ user: req.user });
});

// Fresh token for a still-valid one; called on every load, which keeps token lifetimes short.
// The device keeps its session; a token from before devices were listed gets one here.
router.post('/refresh', authenticateToken, requireSession, handle(async (req, res) => {
  let sid = req.sessionId;
  if (!sid) {
    const db = await getDb();
    sid = await createSession(db, req, { id: req.legacySessionId, userId: req.user.id, where: (await requestLocation(req)).where });
  }
  const token = signSessionToken(req.user, sid);
  res.json({ token, mediaToken: signMediaToken(req.user, sid), user: req.user });
}));

// Fresh media token for a long-lived tab.
router.post('/media-token', authenticateToken, (req, res) => {
  if (req.isApiKey) {
    return res.status(400).json({ error: 'API keys authenticate media requests directly' });
  }
  res.json({ mediaToken: signMediaToken(req.user, req.sessionId) });
});

// Sign out everywhere: bumps token_version and deletes API keys too. Not allowed with a key,
// or a leaked one could sign its owner out repeatedly.
router.post('/sign-out-everywhere', authenticateToken, requireSession, handle(async (req, res) => {
  const db = await getDb();
  await db.run(
    'UPDATE users SET token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [req.user.id]
  );
  const keys = await db.run('DELETE FROM api_keys WHERE user_id = ?', [req.user.id]);
  await revokeUserSessions(db, req.user.id);
  invalidateUserCache(req.user.id);
  dropPartyMember(req.user.id);
  logger.info('auth', `"${req.user.username}" signed out all sessions${keys.changes ? ` and revoked ${keys.changes} API key${keys.changes === 1 ? '' : 's'}` : ''}`, { ip: req.ip });
  res.json({ message: 'All sessions signed out. Please sign in again.', apiKeysRevoked: keys.changes || 0 });
}));

// ─── Your devices ────────────────────────────────────────────────────────────────────────
// Every sign-in still live, so a person can see where they're signed in and sign one out.
// Session only: an API key could otherwise sign its owner out of everything, one by one.

router.get('/sessions', authenticateToken, requireSession, handle(async (req, res) => {
  const db = await getDb();
  res.json({ sessions: await listSessions(db, req.user.id, currentSessionId(req)), currentIsLegacy: !req.sessionId });
}));

router.post('/sessions/sign-out-others', authenticateToken, requireSession, handle(async (req, res) => {
  const db = await getDb();
  const count = await revokeUserSessions(db, req.user.id, { keepSid: currentSessionId(req) });
  if (count) logger.info('auth', `"${req.user.username}" signed out ${count} other device${count === 1 ? '' : 's'}`, { ip: req.ip });
  res.json({ count });
}));

router.patch('/sessions/:id', authenticateToken, requireSession, handle(async (req, res) => {
  const { name, problem } = cleanSessionName(req.body?.name);
  if (problem) return sendError(req, res, 'P001', { message: problem });
  const db = await getDb();
  const session = await renameSession(db, req.user.id, req.params.id, name, currentSessionId(req));
  if (!session) return sendError(req, res, 'P002', { message: 'No such device' });
  res.json({ session });
}));

// Signing out this device is allowed too; the app then signs out as it would on a 401.
router.delete('/sessions/:id', authenticateToken, requireSession, handle(async (req, res) => {
  const db = await getDb();
  const row = await getSession(db, req.user.id, req.params.id);
  if (!row || !(await revokeSession(db, req.user.id, row.id))) return sendError(req, res, 'P002', { message: 'No such device' });
  const shown = presentSession(row);
  logger.info('auth', `"${req.user.username}" signed out ${row.id === currentSessionId(req) ? 'this device' : `a device (${shown.name ? `"${shown.name}", ` : ''}${shown.description})`}`, { ip: req.ip });
  res.json({ ok: true });
}));

// ─── Two-factor setup ────────────────────────────────────────────────────────────────────
// Session only: an API key mustn't change how the account signs in.
function sessionOnly(req, res, next) {
  if (req.isApiKey) return res.status(403).json({ error: 'Sign in with your password to change two-factor' });
  next();
}

// neededAway: the server asks for two-factor away from home and this account may be used
// there, so without it the account only signs in at home (onboarding says so).
async function twoFactorStatus(db, userId) {
  const row = await db.get('SELECT totp_enabled_at, totp_recovery, remote_access FROM users WHERE id = ?', [userId]);
  const settings = await getNetworkSettings(db);
  return {
    enabled: !!row?.totp_enabled_at,
    enabledAt: row?.totp_enabled_at || null,
    recoveryCodesLeft: row?.totp_enabled_at ? recoveryCodesLeft(row.totp_recovery) : 0,
    neededAway: refusedAwayWithoutTwoFactor(settings, row ? { remote_access: row.remote_access } : null)
  };
}

router.get('/2fa', authenticateToken, sessionOnly, handle(async (req, res) => {
  res.json(await twoFactorStatus(await getDb(), req.user.id));
}));

// Step 1: a pending secret and its otpauth:// link. Needs the password, or someone at an
// unlocked browser could lock the owner out with their own phone.
router.post('/2fa/setup', authenticateToken, sessionOnly, handle(async (req, res) => {
  const db = await getDb();
  const row = await db.get('SELECT totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  if (row?.totp_enabled_at) return res.status(400).json({ error: 'Two-factor is already on. Turn it off first to set it up again.' });
  const problem = await checkOwnPassword(db, req, req.body?.password, 'turning on two-factor');
  if (problem) return sendConfirmProblem(req, res, problem);
  const secret = newSecret();
  await db.run('UPDATE users SET totp_pending = ?, totp_pending_at = ? WHERE id = ?',
    [sealSecret(secret), new Date().toISOString(), req.user.id]);
  const name = (await getSetting(db, 'server_name'))?.trim() || 'Plinthio';
  res.json({ secret, uri: otpauthUri(secret, { issuer: name, account: req.user.username }) });
}));

// Wrong codes in signed-in confirmations; only a right code clears it (unlike confirmLock).
const confirmCodeLock = new FailureLock();

function confirmHeld(userId) {
  return confirmLock.heldFor(userId) || confirmCodeLock.heldFor(userId);
}

function noteConfirmCodeFailure(req, did) {
  const result = confirmCodeLock.fail(req.user.id);
  logger.warn('auth', result.held
    ? `"${req.user.username}" ${did}, ${result.count} times running: two-factor confirmations for this account are held for ${result.minutes} minutes`
    : `"${req.user.username}" ${did}`, { ip: req.ip });
}

// How long a new secret waits to be confirmed.
const PENDING_SECRET_MS = 15 * 60 * 1000;

// Step 2: a valid code turns 2FA on and returns the backup codes once.
router.post('/2fa/enable', authenticateToken, sessionOnly, handle(async (req, res) => {
  const db = await getDb();
  const row = await db.get('SELECT totp_pending, totp_pending_at, totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  if (row?.totp_enabled_at) return res.status(400).json({ error: 'Two-factor is already on' });
  const secret = openSecret(row?.totp_pending);
  if (!secret) return res.status(400).json({ error: 'Start setting up two-factor first' });
  const startedAt = row.totp_pending_at ? new Date(row.totp_pending_at).getTime() : NaN;
  if (!(Date.now() - startedAt < PENDING_SECRET_MS)) {
    await db.run('UPDATE users SET totp_pending = NULL, totp_pending_at = NULL WHERE id = ?', [req.user.id]);
    return res.status(400).json({ error: 'Setting up two-factor took too long. Start again' });
  }
  // No await before a wrong code is counted, so parallel requests can't slip past the hold.
  if (confirmHeld(req.user.id)) return sendConfirmProblem(req, res, 'P108');
  const step = verifyTotp(secret, req.body?.code);
  if (step === null) {
    noteConfirmCodeFailure(req, 'gave a wrong code while turning on two-factor');
    return sendError(req, res, 'P111');
  }
  confirmCodeLock.succeed(req.user.id);
  const { codes, stored } = newRecoveryCodes();
  // Other sessions are signed out; this device gets a fresh token.
  await db.run(
    `UPDATE users SET totp_secret = ?, totp_pending = NULL, totp_pending_at = NULL, totp_enabled_at = CURRENT_TIMESTAMP,
         totp_last_step = ?, totp_recovery = ?, token_version = token_version + 1 WHERE id = ?`,
    [sealSecret(secret), step, stored, req.user.id]
  );
  await revokeUserSessions(db, req.user.id, { keepSid: req.sessionId });
  // The old token this device had dies with the version bump, so its new one needs a session.
  const sid = req.sessionId || await createSession(db, req, { userId: req.user.id, where: (await requestLocation(req)).where });
  invalidateUserCache(req.user.id);
  const user = { ...req.user, token_version: (req.user.token_version || 0) + 1 };
  const token = signSessionToken(user, sid);
  logger.info('auth', `"${req.user.username}" turned on two-factor sign-in`);
  res.json({ ...(await twoFactorStatus(db, req.user.id)), recoveryCodes: codes, token, mediaToken: signMediaToken(user, sid) });
}));

// Password plus a code, for turning 2FA off or new backup codes. Wrong answers are limited by
// checkOwnPassword and confirmCodeLock (P108).
async function confirmIdentity(db, req, { needCode, what }) {
  const { password, code, recoveryCode } = req.body || {};
  const problem = await checkOwnPassword(db, req, password, what);
  if (problem) return problem;
  // Read after the password check, so the code is judged against the current row.
  const user = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!needCode || !user.totp_enabled_at) return null;
  // No await before a wrong answer is counted (see /2fa/enable).
  if (confirmCodeLock.heldFor(req.user.id)) return 'P108';
  if (recoveryCode) {
    const updated = useRecoveryCode(user.totp_recovery, recoveryCode);
    if (!updated) {
      noteConfirmCodeFailure(req, `gave a wrong backup code while ${what}`);
      return 'P111';
    }
    confirmCodeLock.succeed(req.user.id);
    await db.run('UPDATE users SET totp_recovery = ? WHERE id = ?', [updated, user.id]);
    return null;
  }
  const secret = openSecret(user.totp_secret);
  const step = secret ? verifyTotp(secret, code, { lastStep: user.totp_last_step }) : null;
  if (step === null) {
    noteConfirmCodeFailure(req, `gave a wrong two-factor code while ${what}`);
    return 'P111';
  }
  confirmCodeLock.succeed(req.user.id);
  await db.run('UPDATE users SET totp_last_step = ? WHERE id = ?', [step, user.id]);
  return null;
}

router.post('/2fa/disable', authenticateToken, sessionOnly, handle(async (req, res) => {
  const db = await getDb();
  const problem = await confirmIdentity(db, req, { needCode: true, what: 'turning off two-factor' });
  if (problem) return sendConfirmProblem(req, res, problem);
  await db.run(
    'UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_pending_at = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_recovery = NULL WHERE id = ?',
    [req.user.id]
  );
  // The signed-in account is remembered for a minute, including whether it has two-factor.
  invalidateUserCache(req.user.id);
  logger.warn('auth', `"${req.user.username}" turned off two-factor sign-in`);
  res.json(await twoFactorStatus(db, req.user.id));
}));

router.post('/2fa/recovery-codes', authenticateToken, sessionOnly, handle(async (req, res) => {
  const db = await getDb();
  const row = await db.get('SELECT totp_enabled_at FROM users WHERE id = ?', [req.user.id]);
  if (!row?.totp_enabled_at) return res.status(400).json({ error: 'Two-factor is off' });
  const problem = await confirmIdentity(db, req, { needCode: true, what: 'making new backup codes' });
  if (problem) return sendConfirmProblem(req, res, problem);
  const { codes, stored } = newRecoveryCodes();
  await db.run('UPDATE users SET totp_recovery = ? WHERE id = ?', [stored, req.user.id]);
  logger.info('auth', `"${req.user.username}" made new two-factor backup codes`);
  res.json({ ...(await twoFactorStatus(db, req.user.id)), recoveryCodes: codes });
}));

export default router;
