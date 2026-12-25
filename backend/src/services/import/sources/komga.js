// Komga, read over its API with an API key (Komga 1.20 and later) or the account's email and
// password: every book read or started, with its page and read date, and the read lists and
// collections this person can see as libraries. Komga keeps no ratings or want-to-read list.
// Needs Komga 1.19 or later, which lists books by search conditions.

import path from 'path';
import { remoteError } from './_remote.js';
import { PlinthioError } from '../../../errors.js';
import { cleanText, mediaTypeForFormat, toNumber } from '../model.js';
import { signedIn, utcTime, allPages, readingTitle } from './_kavita-komga.js';

const PAGE = 500;
// Search conditions per request: a large collection is asked about in parts.
const CONDITIONS = 100;
const PROFILES = { DIVINA: 'manga', EPUB: 'book', PDF: 'book' };
const STARTED = { anyOf: ['READ', 'IN_PROGRESS'].map((value) => ({ readStatus: { operator: 'is', value } })) };

function bookTitle(book) {
  const meta = book.metadata || {};
  const progress = book.readProgress || null;
  const authors = Array.isArray(meta.authors) ? meta.authors : [];
  const writers = authors.filter((a) => a?.role === 'writer');
  const ext = path.extname(String(book.url || '')).slice(1).toLowerCase();
  const pages = toNumber(book.media?.pagesCount) || 0;
  return readingTitle({
    key: `komga:${book.id}`,
    title: cleanText(meta.title) || cleanText(book.name),
    author: cleanText((writers.length ? writers : authors.slice(0, 1)).map((a) => a?.name).filter(Boolean), 300),
    isbn: cleanText(meta.isbn, 20),
    mediaType: PROFILES[book.media?.mediaProfile] || mediaTypeForFormat(ext),
    series: book.oneshot ? null : cleanText(book.seriesTitle),
    volume: book.oneshot ? null : toNumber(meta.numberSort),
    path: cleanText(book.url, 2000),
    pages,
    pagesRead: toNumber(progress?.page) || 0,
    completed: !!progress?.completed,
    readAt: utcTime(progress?.readDate),
    updatedAt: utcTime(progress?.lastModified),
    pageless: book.media?.mediaProfile === 'EPUB' || ext === 'epub'
  });
}

// Basic sign-in on every request would start a session, and log a sign-in, each time. Asked
// with an empty X-Auth-Token, Komga hands back its session there, and the rest of the import
// uses that. → { headers, session }
async function signIn(server, { apiKey, username, password }) {
  if (apiKey) return { headers: { 'x-api-key': apiKey }, session: null };
  if (!username || !password) throw remoteError('P515', 'Komga needs an API key, or an email and password');
  const basic = { authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` };
  const res = await server.request('/api/v2/users/me', { headers: { ...basic, accept: 'application/json', 'x-auth-token': '' } });
  const session = res.status === 200 ? String(res.headers['x-auth-token'] || '') : '';
  return session ? { headers: { 'x-auth-token': session }, session } : { headers: basic, session: null };
}

async function read(server, komga, maxRows) {
  const me = await komga.json('/api/v2/users/me');
  if (typeof me?.id !== 'string' || !Array.isArray(me.roles)) throw remoteError('P516', 'GET /api/v2/users/me answered without a user');

  const pageOf = (answer, where) => {
    if (!answer || !Array.isArray(answer.content)) throw remoteError('P516', `${where} did not answer with a page`);
    return { items: answer.content, last: answer.last !== false };
  };
  const paged = (where, pick) => allPages(async (page) => pageOf(await komga.json(where, { query: { page, size: PAGE } }), where), { size: PAGE, maxItems: maxRows, pick });

  const books = new Map();
  const keep = (list) => {
    for (const b of list) if (typeof b.id === 'string' && !books.has(b.id)) books.set(b.id, b);
    if (books.size > maxRows) throw new PlinthioError('P512');
  };
  // Each book is kept as its title as it arrives, not as Komga's whole record.
  const booksWhere = (condition) => allPages(async (page) => {
    const answer = await komga.json('/api/v1/books/list', { method: 'POST', query: { page, size: PAGE }, json: { condition }, allow: [404, 405] });
    if (!answer) throw remoteError('P516', 'POST /api/v1/books/list is missing: Komga is older than 1.19');
    return pageOf(answer, 'POST /api/v1/books/list');
  }, { size: PAGE, maxItems: maxRows, pick: (b) => ({ id: b.id, seriesId: b.seriesId, title: bookTitle(b) }) });
  keep(await booksWhere(STARTED));

  // A read list names books, a collection whole series.
  const libraries = [];
  const inLists = new Map();
  const listsToRead = new Set();
  const idsOf = (v) => (Array.isArray(v) ? v : []);
  for (const list of await paged('/api/v1/readlists', (l) => ({ id: l.id, name: l.name, bookIds: idsOf(l.bookIds) }))) {
    const key = `komga-readlist:${list.id}`;
    libraries.push({ key, name: cleanText(list.name, 200), file: server.host });
    for (const id of list.bookIds) {
      if (!inLists.has(id)) inLists.set(id, []);
      inLists.get(id).push(key);
      if (!books.has(id)) listsToRead.add(list.id);
    }
  }
  const inCollections = new Map();
  for (const c of await paged('/api/v1/collections', (c) => ({ id: c.id, name: c.name, seriesIds: idsOf(c.seriesIds) }))) {
    const key = `komga-collection:${c.id}`;
    libraries.push({ key, name: cleanText(c.name, 200), file: server.host });
    for (const id of c.seriesIds) {
      if (!inCollections.has(id)) inCollections.set(id, []);
      inCollections.get(id).push(key);
    }
  }
  // The books not met yet, asked for together.
  const conditions = [
    ...[...listsToRead].map((value) => ({ readListId: { operator: 'is', value } })),
    ...[...inCollections.keys()].map((value) => ({ seriesId: { operator: 'is', value } }))
  ];
  for (let i = 0; i < conditions.length; i += CONDITIONS) keep(await booksWhere({ anyOf: conditions.slice(i, i + CONDITIONS) }));

  const titles = [...books.values()].map((book) => {
    const t = book.title;
    t.libraries = [...new Set([...(inLists.get(book.id) || []), ...(inCollections.get(book.seriesId) || [])])];
    return t;
  });
  return { titles, videos: [], libraries, warnings: [] };
}

export default {
  id: 'komga',
  group: 'servers',
  ns: 'importServers',
  input: 'server',
  auth: ['apiKey', 'password'],

  async fetchRemote({ server, apiKey, username, password, maxRows }) {
    const { headers, session } = await signIn(server, { apiKey, username, password });
    try {
      return await read(server, signedIn(server, headers), maxRows);
    } finally {
      if (session) await server.request('/api/logout', { method: 'POST', headers }).catch(() => {});
    }
  }
};
