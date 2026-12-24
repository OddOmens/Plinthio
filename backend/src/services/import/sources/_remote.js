// Talking to another server, or a public service, for an import. Every server source goes
// through here, so one set of rules holds:
//   - addresses on the local network (and this machine) are for admins, unless an admin has
//     approved the host under Admin → Features; link-local and cloud metadata addresses never
//     (services/safeFetch.js checks the address as it connects, so DNS tricks don't help)
//   - redirects are followed only on the same host
//   - every request has a time limit and a size limit, and an import a request limit and a
//     limit on all it receives (sources keep only what they use of each page, as it arrives)
//   - keys and passwords are sent with the requests and kept nowhere: not in errors, not in logs
//   - failures become P514–P517 and P519–P520, whose messages say nothing about the network;
//     what actually happened goes to admins only (sendError's detail)

import net from 'net';
import { openUpstream, readBody, UpstreamError, addressBlock } from '../../safeFetch.js';
import { getSetting, setSetting } from '../../settings.js';
import { PlinthioError } from '../../../errors.js';
import { parseJson } from './_files.js';

const SETTING = 'import_allowed_servers';
const MAX_APPROVED = 50;
const USER_AGENT = 'Plinthio-Import/1.0';
const TIMEOUT_MS = 20000;
const DEADLINE_MS = 60000;
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_BYTES_CEILING = 64 * 1024 * 1024;
const MAX_REDIRECTS = 3;
export const MAX_REQUESTS = 2000;
const MAX_IMPORT_BYTES = 512 * 1024 * 1024;
// Objects and arrays in one answer: far more than a page of any listing has, and a bound on
// what an answer of empty ones parses to.
const MAX_JSON_CONTAINERS = 2000000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

// The cause is for admins; the code's own message is what everyone sees.
export function remoteError(code, cause) {
  return new PlinthioError(code, undefined, { cause: cause instanceof Error ? cause : new Error(String(cause)) });
}

const bareHost = (host) => String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '');

// What an admin types: a host, an IP, or a whole address that has one.
export function hostEntry(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  let host;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`).hostname;
  } catch {
    return null;
  }
  host = bareHost(host);
  return /^[a-z0-9.:_-]{1,253}$/.test(host) ? host : null;
}

export async function approvedHosts(db) {
  try {
    const list = JSON.parse((await getSetting(db, SETTING)) || '[]');
    return Array.isArray(list) ? list.map(bareHost).filter(Boolean) : [];
  } catch {
    return [];
  }
}

// → the list as saved, or null when an entry isn't a host.
export async function saveApprovedHosts(db, entries) {
  if (!Array.isArray(entries) || entries.length > MAX_APPROVED) return null;
  const hosts = [];
  for (const entry of entries) {
    if (!String(entry || '').trim()) continue;
    const host = hostEntry(entry);
    if (!host) return null;
    if (!hosts.includes(host)) hosts.push(host);
  }
  await setSetting(db, SETTING, JSON.stringify(hosts));
  return hosts;
}

// What an error may say about a request: never its query, which can hold a key.
const withoutQuery = (url) => new URL(url).pathname;

// One request, its redirects on the same host followed by hand. → { status, headers, body, url }
async function send(url, { allowPrivate, method, headers, body, timeoutMs, maxBytes }) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), DEADLINE_MS);
  try {
    let target = new URL(url);
    for (let hop = 0; ; hop++) {
      let res;
      try {
        ({ res } = await openUpstream(target.toString(), {
          allowPrivateHosts: allowPrivate ? [bareHost(target.hostname)] : [],
          method,
          body,
          headers: { 'user-agent': USER_AGENT, ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) },
          timeoutMs,
          followRedirects: false,
          signal: controller.signal
        }));
      } catch (err) {
        if (err instanceof UpstreamError && err.blocked) throw remoteError('P517', err);
        throw remoteError('P514', controller.signal.aborted ? new Error('The server took too long to answer') : err);
      }
      if (REDIRECTS.has(res.statusCode) && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, target);
        const sameHost = bareHost(next.hostname) === bareHost(target.hostname);
        if (!sameHost || body !== null || hop >= MAX_REDIRECTS || !['http:', 'https:'].includes(next.protocol)) {
          throw remoteError('P516', `${method} ${withoutQuery(target)} answered with a redirect to ${sameHost ? 'the same host' : 'another host'}`);
        }
        target = next;
        continue;
      }
      let data;
      try {
        data = await readBody(res, maxBytes);
      } catch (err) {
        throw remoteError(controller.signal.aborted ? 'P514' : 'P516', err);
      }
      return { status: res.statusCode, headers: res.headers, body: data, url: target.toString() };
    }
  } finally {
    clearTimeout(deadline);
  }
}

function client({ base, allowPrivate, defaultHeaders = {} }) {
  let origin = base;
  let requests = 0;
  let received = 0;

  async function request(pathOrUrl, { method = 'GET', headers = {}, query = null, json = undefined, body = null, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
    if (++requests > MAX_REQUESTS) throw remoteError('P516', `More than ${MAX_REQUESTS} requests in one import`);
    const url = origin ? new URL(String(pathOrUrl).replace(/^\/+/, ''), `${origin}/`) : new URL(String(pathOrUrl));
    if (base && new URL(base).hostname !== url.hostname) throw remoteError('P516', 'A request left the server it was meant for');
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const payload = json !== undefined ? JSON.stringify(json) : body;
    const res = await send(url.toString(), {
      allowPrivate,
      method,
      body: payload,
      headers: { ...defaultHeaders, ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      timeoutMs,
      maxBytes: Math.min(maxBytes, MAX_BYTES_CEILING)
    });
    received += res.body.length;
    if (received > MAX_IMPORT_BYTES) throw remoteError('P512', `More than ${MAX_IMPORT_BYTES / 1024 / 1024} MB received in one import`);
    // Moved for good to https (or another port) on the same host: later requests go there.
    const landed = new URL(res.url);
    if (origin && landed.pathname === url.pathname && landed.origin !== url.origin) origin = `${landed.origin}${new URL(origin).pathname}`.replace(/\/+$/, '');
    return res;
  }

  // The answer as JSON, or the error its status means. `allow` lists statuses the source
  // handles itself (a 404 for an endpoint older versions lack): those come back as null.
  async function json(pathOrUrl, { allow = [], ...options } = {}) {
    const res = await request(pathOrUrl, { ...options, headers: { accept: 'application/json', ...options.headers } });
    if (allow.includes(res.status)) return null;
    const where = `${options.method || 'GET'} ${withoutQuery(res.url)}`;
    if (res.status === 401 || res.status === 403) throw remoteError('P515', `${where} answered ${res.status}`);
    if (res.status === 429 || res.status === 503) throw remoteError('P520', `${where} answered ${res.status}`);
    if (res.status < 200 || res.status >= 300) throw remoteError('P516', `${where} answered ${res.status}`);
    try {
      return parseJson(res.body.toString('utf8'), { maxContainers: MAX_JSON_CONTAINERS });
    } catch (err) {
      if (err instanceof RangeError) throw remoteError('P512', `${where} answered with more than ${MAX_JSON_CONTAINERS} objects`);
      throw remoteError('P516', `${where} did not answer with JSON`);
    }
  }

  async function text(pathOrUrl, { allow = [], ...options } = {}) {
    const res = await request(pathOrUrl, options);
    if (allow.includes(res.status)) return null;
    const where = `${options.method || 'GET'} ${withoutQuery(res.url)}`;
    if (res.status === 401 || res.status === 403) throw remoteError('P515', `${where} answered ${res.status}`);
    if (res.status === 429 || res.status === 503) throw remoteError('P520', `${where} answered ${res.status}`);
    if (res.status < 200 || res.status >= 300) throw remoteError('P516', `${where} answered ${res.status}`);
    return res.body.toString('utf8');
  }

  return { request, json, text, get origin() { return origin; } };
}

// The person's server, as they typed its address: { origin, host, request, json, text }.
// Paths are taken relative to the address, so a server under /jellyfin keeps that prefix.
export async function openServer(db, user, rawUrl, { headers = {} } = {}) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    throw remoteError('P001', 'Not an address');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw remoteError('P001', 'Not an http or https address');
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  const host = bareHost(url.hostname);
  const allowPrivate = user.role === 'admin' || (await approvedHosts(db)).includes(host);
  // An address written as an IP is refused before anything connects; a name, as it resolves.
  if (net.isIP(host)) {
    const block = addressBlock(host, { allowPrivate });
    if (block) throw remoteError('P517', `${host} is ${block === 'never' ? 'never used' : 'a local address'}`);
  }
  const base = url.toString().replace(/\/+$/, '');
  return Object.assign(client({ base, allowPrivate, defaultHeaders: headers }), { host });
}

// A public service (AniList, MyAnimeList…): full URLs, public addresses only.
export function openPublic({ headers = {} } = {}) {
  return client({ base: null, allowPrivate: false, defaultHeaders: headers });
}
