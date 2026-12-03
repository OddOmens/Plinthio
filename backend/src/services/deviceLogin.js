import crypto from 'crypto';
import { CODE_ALPHABET } from './party.js';

// ─── Sign in with a code ─────────────────────────────────────────────────────
// For a TV or another device that is awkward to type on. The device asks for a pairing and
// shows its short code. Someone already signed in elsewhere enters the code and approves it,
// and the device, which has been asking with a secret of its own, is given an ordinary
// session. The code alone gets nothing: it only names the pairing to whoever approves it.
// In memory only: a pairing lasts ten minutes, so a restart ending them is acceptable.

export const PAIRING_TTL_MS = 10 * 60 * 1000;
// How often a waiting device should ask whether it has been approved.
export const POLL_INTERVAL_SECONDS = 3;
export const CODE_LENGTH = 8;
// Starting a pairing needs no sign-in, so both of these bound what a stranger can pile up.
export const MAX_PAIRINGS = 500;
export const MAX_PAIRINGS_PER_ADDRESS = 10;
const MAX_DEVICE_NAME_LENGTH = 40;

// Each pairing is in both maps while it waits; its code is forgotten once it is answered.
const byDeviceToken = new Map();
const byCode = new Map();

function forget(pairing) {
  byDeviceToken.delete(pairing.deviceToken);
  if (byCode.get(pairing.code) === pairing) byCode.delete(pairing.code);
}

function dropExpired(now) {
  for (const pairing of byDeviceToken.values()) {
    if (pairing.expiresAt <= now) forget(pairing);
  }
}

function newCode() {
  for (;;) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    if (!byCode.has(code)) return code;
  }
}

// What someone typed, as codes are stored: capitals, without the spaces or dash it is shown with.
export function normalizeCode(raw) {
  return typeof raw === 'string' ? raw.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
}

// The device names itself and anyone can start a pairing, so the name is kept short and plain.
function cleanDeviceName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  return name ? name.slice(0, MAX_DEVICE_NAME_LENGTH) : null;
}

// Starts a pairing for a device at `address`. `where` is home, tailscale or outside, kept so
// whoever approves can be told. Returns { pairing }, or { problem } when there are too many
// waiting: 'address' (from this address) or 'server' (in all).
export function startPairing({ deviceName, address, where }, now = Date.now()) {
  dropExpired(now);
  if (byDeviceToken.size >= MAX_PAIRINGS) return { problem: 'server' };
  let fromAddress = 0;
  for (const p of byDeviceToken.values()) if (p.address === address) fromAddress += 1;
  if (fromAddress >= MAX_PAIRINGS_PER_ADDRESS) return { problem: 'address' };

  const pairing = {
    code: newCode(),
    deviceToken: crypto.randomBytes(32).toString('hex'),
    deviceName: cleanDeviceName(deviceName),
    address,
    where,
    // pending → approved or denied. Either answer is final.
    status: 'pending',
    userId: null,
    tokenVersion: 0,
    expiresAt: now + PAIRING_TTL_MS
  };
  byDeviceToken.set(pairing.deviceToken, pairing);
  byCode.set(pairing.code, pairing);
  return { pairing };
}

// The pairing still waiting for an answer under this code, or null.
export function pairingForCode(rawCode, now = Date.now()) {
  const pairing = byCode.get(normalizeCode(rawCode));
  if (!pairing || pairing.status !== 'pending') return null;
  if (pairing.expiresAt <= now) {
    forget(pairing);
    return null;
  }
  return pairing;
}

// Each code is answered once: after this it no longer finds the pairing.
function answer(pairing, status) {
  pairing.status = status;
  byCode.delete(pairing.code);
}

// `user` is the signed-in account the device will become. The token version is kept so that
// signing out everywhere before the device collects its session cancels the approval too.
export function approvePairing(pairing, user) {
  pairing.userId = user.id;
  pairing.tokenVersion = user.token_version || 0;
  answer(pairing, 'approved');
}

export function denyPairing(pairing) {
  answer(pairing, 'denied');
}

// The pairing a device is waiting on, whatever its state, or null once it has expired.
export function pairingForDevice(deviceToken, now = Date.now()) {
  if (typeof deviceToken !== 'string') return null;
  const pairing = byDeviceToken.get(deviceToken);
  if (!pairing) return null;
  if (pairing.expiresAt <= now) {
    forget(pairing);
    return null;
  }
  return pairing;
}

// Ends a pairing for good: when the device has been given its answer.
export function endPairing(pairing) {
  forget(pairing);
}

export function pairingCount() {
  return byDeviceToken.size;
}
