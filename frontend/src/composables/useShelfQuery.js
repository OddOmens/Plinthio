import { SHELF_MODES } from '../utils/shelfModes';

// The shelf's search, sort, filters, grouping and the library or collection it's narrowed to
// live in the URL, so Back from a title and a shared link both land on the same shelf.
// Defaults are left out to keep a plain shelf at a bare "/".
export const SORTS = ['title', 'added', 'recent', 'release'];
export const STATUSES = ['unread', 'in_progress', 'finished', 'skipped'];
export const ADDED_WITHIN = ['7', '30', '90'];
const QUERY_KEYS = ['q', 'search', 'sort', 'dir', 'status', 'genre', 'added', 'group', 'library', 'collection'];

// Titles read A to Z; every other sort starts with the newest.
export function defaultDir(sort) {
  return sort === 'title' ? 'asc' : 'desc';
}

const one = (value) => (Array.isArray(value) ? value[0] : value);
const pickFrom = (allowed, value, fallback) => (allowed.includes(value) ? value : fallback);
// Library and collection ids are opaque to the shelf; anything else in the link is ignored.
const anId = (value) => {
  const id = String(value ?? '').trim();
  return id.length <= 100 ? id : '';
};

// Other pages hand a search over as ?search=; the shelf writes it back as ?q=.
export function readShelfQuery(query) {
  const sort = pickFrom(SORTS, one(query.sort), 'title');
  return {
    q: String(one(query.q) ?? one(query.search) ?? ''),
    sort,
    dir: pickFrom(['asc', 'desc'], one(query.dir), defaultDir(sort)),
    status: pickFrom(STATUSES, one(query.status), ''),
    genre: String(one(query.genre) ?? ''),
    added: pickFrom(ADDED_WITHIN, String(one(query.added) ?? ''), ''),
    group: pickFrom(SHELF_MODES, one(query.group), 'series'),
    library: anId(one(query.library)),
    collection: anId(one(query.collection))
  };
}

export function shelfQueryFor(state) {
  const query = {};
  if (state.q) query.q = state.q;
  if (state.sort !== 'title') query.sort = state.sort;
  if (state.dir !== defaultDir(state.sort)) query.dir = state.dir;
  if (state.status) query.status = state.status;
  if (state.genre) query.genre = state.genre;
  if (state.added) query.added = state.added;
  if (state.group !== 'series') query.group = state.group;
  if (state.library) query.library = state.library;
  if (state.collection) query.collection = state.collection;
  return query;
}

// The route's query with the shelf's own keys replaced, keeping anything else (?type=).
export function mergeShelfQuery(routeQuery, shelfQuery) {
  const query = { ...routeQuery };
  for (const key of QUERY_KEYS) delete query[key];
  return { ...query, ...shelfQuery };
}

export function sameQuery(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (String(a[key] ?? '') !== String(b[key] ?? '')) return false;
  }
  return true;
}
