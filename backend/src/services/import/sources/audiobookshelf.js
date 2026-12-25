// Audiobookshelf: listening progress (where each book or podcast episode stopped, and which
// are finished, with the day), audio bookmarks, ebook progress, collections and playlists.
// From the server itself, signed in with an API key or as the person, or from a backup file
// (or its database), which also works once that server is gone.

import { remoteError } from './_remote.js';
import { itemFromApi, itemFromSession, progressFromApi, buildBundle, readBackup, pickAccount, backupPieces, MAX_BACKUP_BYTES } from './_audiobookshelf.js';

// Items asked for in one request: a podcast's answer holds all its episodes.
const BATCH = 50;
const SESSIONS_PER_PAGE = 100;
const MAX_SESSION_PAGES = 50;

// Keys since 2.26 and older accounts' API tokens are both sent as a bearer token; a password
// sign-in hands one back for this import, with a refresh token on 2.26 and later.
async function signIn(ctx) {
  if (ctx.apiKey) return { token: ctx.apiKey, session: false };
  const answer = await ctx.server.json('/login', {
    method: 'POST',
    json: { username: ctx.username || '', password: ctx.password || '' },
    // Without it, 2.26 and later keep the new tokens in a cookie, out of reach here.
    headers: { 'x-return-tokens': 'true' }
  });
  const token = answer?.user?.accessToken || answer?.user?.token;
  if (!token) throw remoteError('P516', 'POST /login answered without a token');
  const refreshToken = typeof answer.user.refreshToken === 'string' ? answer.user.refreshToken : null;
  return { token, refreshToken, session: true };
}

async function fetchRemote(ctx) {
  const { token, refreshToken, session } = await signIn(ctx);
  const headers = { authorization: `Bearer ${token}` };
  try {
    return await read(ctx.server, headers);
  } finally {
    // The session this import signed in for isn't left behind on the other server.
    if (session) {
      await ctx.server.request('/logout', { method: 'POST', headers: { ...headers, ...(refreshToken ? { 'x-refresh-token': refreshToken } : {}) } }).catch(() => {});
    }
  }
}

async function read(server, headers) {
  const get = (path, options = {}) => server.json(path, { headers, ...options });

  const me = await get('/api/me');
  if (!me || typeof me !== 'object' || !Array.isArray(me.mediaProgress)) throw remoteError('P516', 'GET /api/me answered without mediaProgress');
  const progress = me.mediaProgress.filter((p) => p?.libraryItemId).map(progressFromApi);
  const bookmarks = (Array.isArray(me.bookmarks) ? me.bookmarks : []).filter((b) => b?.libraryItemId)
    .map((b) => ({ itemId: String(b.libraryItemId), time: b.time, title: b.title, createdAt: b.createdAt }));

  // Lists come with their items; a guest account may not see them at all.
  const items = new Map();
  const keep = (raw) => {
    const item = itemFromApi(raw);
    if (item) items.set(String(raw.id), item);
  };
  const lists = [];
  const collections = await get('/api/collections', { allow: [403, 404] });
  for (const c of (Array.isArray(collections) ? collections : collections?.collections) || []) {
    if (!c?.id) continue;
    const books = Array.isArray(c.books) ? c.books : [];
    books.forEach(keep);
    lists.push({ key: `abs:collection:${c.id}`, name: c.name, refs: books.filter((b) => b?.id).map((b) => ({ itemId: String(b.id), episodeId: null })) });
  }
  const playlists = await get('/api/playlists', { allow: [403, 404] });
  for (const p of (Array.isArray(playlists) ? playlists : playlists?.playlists) || []) {
    if (!p?.id) continue;
    const entries = (Array.isArray(p.items) ? p.items : []).filter((e) => e?.libraryItemId);
    for (const e of entries) if (e.libraryItem) keep(e.libraryItem);
    lists.push({ key: `abs:playlist:${p.id}`, name: p.name, refs: entries.map((e) => ({ itemId: String(e.libraryItemId), episodeId: e.episodeId ? String(e.episodeId) : null })) });
  }

  // The items progress and bookmarks point at, a batch at a time; servers too old for that
  // are asked one item at a time.
  const wanted = [...new Set([...progress, ...bookmarks].map((p) => p.itemId))].filter((id) => !items.has(id));
  for (let i = 0; i < wanted.length; i += BATCH) {
    const ids = wanted.slice(i, i + BATCH);
    const batch = await get('/api/items/batch/get', { method: 'POST', json: { libraryItemIds: ids }, allow: [404] });
    if (batch) {
      (Array.isArray(batch.libraryItems) ? batch.libraryItems : []).forEach(keep);
      continue;
    }
    for (const id of ids) keep(await get(`/api/items/${encodeURIComponent(id)}`, { allow: [404] }));
  }

  // Progress on a book since removed there: its listening sessions still say what it was.
  const gone = new Set(progress.map((p) => p.itemId).filter((id) => !items.has(id)));
  for (let page = 0; gone.size && page < MAX_SESSION_PAGES; page++) {
    const answer = await get('/api/me/listening-sessions', { query: { itemsPerPage: SESSIONS_PER_PAGE, page }, allow: [404] });
    const sessions = Array.isArray(answer?.sessions) ? answer.sessions : [];
    for (const s of sessions) {
      const id = String(s?.libraryItemId || '');
      const item = gone.has(id) && itemFromSession(s);
      if (!item) continue;
      items.set(id, item);
      gone.delete(id);
    }
    if (sessions.length < SESSIONS_PER_PAGE) break;
  }

  return buildBundle({ items, progress, bookmarks, lists }, server.host);
}

export default {
  id: 'audiobookshelf',
  group: 'servers',
  ns: 'importServers',
  input: ['server', 'files'],
  auth: ['apiKey', 'password'],
  accept: ['.audiobookshelf', '.zip', '.sqlite'],
  maxFileBytes: MAX_BACKUP_BYTES,
  fetchRemote,
  readFile: (name, buffer, { maxRows }) => readBackup(name, buffer, { maxRows }),
  // `username` is this person's name here, to find their account among the backup's.
  toBundle(files, { username } = {}) {
    const bundle = { titles: [], libraries: [], warnings: [] };
    for (const file of files) {
      const account = pickAccount(file, username);
      if (!account) {
        bundle.warnings.push({ code: 'whichAccount', file: file.name });
        continue;
      }
      const part = buildBundle(backupPieces(file, account), file.name);
      bundle.titles.push(...part.titles);
      bundle.libraries.push(...part.libraries.filter((l) => !bundle.libraries.some((b) => b.key === l.key)));
      bundle.warnings.push(...part.warnings);
    }
    return bundle;
  }
};
