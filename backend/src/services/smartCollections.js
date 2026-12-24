// Smart lists: saved rules that pick titles from the library and update themselves.
//
//   { match: 'all' | 'any',
//     conditions: [{ field, op, value }],
//     sort: 'title' | 'added' | 'release' | 'recent' | 'rating' | 'duration' | 'random',
//     limit: 1–500,
//     perSeries: true }   // one card per series (its first volume still to read)
//
// Rules are checked here once (validateRules), stored as JSON, and turned into SQL
// (rulesToSql) each time the list is opened, so a new arrival or a finished book moves
// in or out by itself. Values always go in as bind parameters.

import { ALL_MEDIA_TYPES } from '../config/mediaTypes.js';
import { accessSql } from './visibility.js';

const TEXT_OPS = ['is', 'isNot', 'contains', 'notContains'];
const NUMBER_OPS = ['gte', 'lte'];

// field → the operators it takes and how its value is checked.
export const SMART_FIELDS = {
  mediaType: { ops: ['is', 'isNot'], value: 'mediaType' },
  library: { ops: ['is', 'isNot'], value: 'text' },
  title: { ops: TEXT_OPS, value: 'text' },
  author: { ops: TEXT_OPS, value: 'text' },
  narrator: { ops: ['contains', 'notContains'], value: 'text' },
  series: { ops: [...TEXT_OPS, 'isSet', 'isNotSet'], value: 'text' },
  genre: { ops: ['contains', 'notContains'], value: 'text' },
  publisher: { ops: TEXT_OPS, value: 'text' },
  language: { ops: ['is', 'isNot'], value: 'text' },
  format: { ops: ['is', 'isNot'], value: 'text' },
  progress: { ops: ['is', 'isNot'], value: 'progress' },
  rating: { ops: [...NUMBER_OPS, 'isSet', 'isNotSet'], value: 'rating' },
  durationHours: { ops: NUMBER_OPS, value: 'number' },
  pages: { ops: NUMBER_OPS, value: 'number' },
  releaseYear: { ops: NUMBER_OPS, value: 'year' },
  addedWithinDays: { ops: ['lte', 'gte'], value: 'days' },
  readWithinDays: { ops: ['lte'], value: 'days' },
  companion: { ops: ['isSet', 'isNotSet'], value: 'none' },
  inList: { ops: ['is', 'isNot'], value: 'text' }
};

export const SMART_SORTS = ['title', 'added', 'release', 'recent', 'rating', 'duration', 'random'];
export const PROGRESS_STATES = ['unread', 'in_progress', 'finished', 'skipped'];
export const MAX_CONDITIONS = 20;
export const MAX_LIMIT = 500;
// What a Kobo may receive from one smart list.
const DEVICE_LIMIT = 20000;

const NO_VALUE_OPS = new Set(['isSet', 'isNotSet']);

export class RulesError extends Error {}

// Returns clean rules or throws RulesError with a message for the person editing them.
export function validateRules(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RulesError('Rules must be an object');
  const match = input.match === 'any' ? 'any' : 'all';
  if (input.match !== undefined && !['all', 'any'].includes(input.match)) throw new RulesError('match must be all or any');
  const raw = Array.isArray(input.conditions) ? input.conditions : [];
  if (input.conditions !== undefined && !Array.isArray(input.conditions)) throw new RulesError('conditions must be a list');
  if (raw.length > MAX_CONDITIONS) throw new RulesError(`A smart library can have at most ${MAX_CONDITIONS} rules`);

  const conditions = raw.map((c, i) => {
    const where = `Rule ${i + 1}`;
    if (!c || typeof c !== 'object') throw new RulesError(`${where} is not valid`);
    const spec = Object.hasOwn(SMART_FIELDS, c.field) ? SMART_FIELDS[c.field] : null;
    if (!spec) throw new RulesError(`${where}: unknown field "${String(c.field).slice(0, 40)}"`);
    if (!spec.ops.includes(c.op)) throw new RulesError(`${where}: ${c.field} can't use "${String(c.op).slice(0, 20)}"`);
    if (NO_VALUE_OPS.has(c.op) || spec.value === 'none') return { field: c.field, op: c.op };
    return { field: c.field, op: c.op, value: checkValue(spec.value, c.value, where) };
  });

  const sort = input.sort === undefined ? 'title' : input.sort;
  if (!SMART_SORTS.includes(sort)) throw new RulesError(`sort must be one of: ${SMART_SORTS.join(', ')}`);
  let limit = null;
  if (input.limit !== undefined && input.limit !== null && input.limit !== '') {
    limit = Number(input.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new RulesError(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
  }
  return { match, conditions, sort, limit, perSeries: input.perSeries === true };
}

function checkValue(kind, value, where) {
  switch (kind) {
    case 'mediaType':
      if (!ALL_MEDIA_TYPES.includes(value)) throw new RulesError(`${where}: unknown media type`);
      return value;
    case 'progress':
      if (!PROGRESS_STATES.includes(value)) throw new RulesError(`${where}: progress must be one of ${PROGRESS_STATES.join(', ')}`);
      return value;
    case 'text': {
      const text = typeof value === 'string' ? value.trim() : '';
      if (!text) throw new RulesError(`${where} needs a value`);
      if (text.length > 200) throw new RulesError(`${where}: value is too long`);
      return text;
    }
    case 'rating': {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0.5 || n > 5) throw new RulesError(`${where}: rating must be from 0.5 to 5`);
      return n;
    }
    case 'year': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1000 || n > 3000) throw new RulesError(`${where}: year must be a four-digit year`);
      return n;
    }
    case 'days': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 36500) throw new RulesError(`${where}: days must be a whole number from 1`);
      return n;
    }
    default: {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 1e6) throw new RulesError(`${where} needs a number`);
      return n;
    }
  }
}

// Case-insensitive text comparisons. `col` is always one of ours, never input.
function textSql(col, op, value, params) {
  const v = String(value).toLowerCase();
  switch (op) {
    case 'is': params.push(v); return `LOWER(COALESCE(${col}, '')) = ?`;
    case 'isNot': params.push(v); return `LOWER(COALESCE(${col}, '')) <> ?`;
    case 'contains': params.push(`%${escapeLike(v)}%`); return `LOWER(COALESCE(${col}, '')) LIKE ? ESCAPE '\\'`;
    case 'notContains': params.push(`%${escapeLike(v)}%`); return `LOWER(COALESCE(${col}, '')) NOT LIKE ? ESCAPE '\\'`;
    case 'isSet': return `COALESCE(${col}, '') <> ''`;
    case 'isNotSet': return `COALESCE(${col}, '') = ''`;
    default: throw new RulesError('Unknown operator');
  }
}

const escapeLike = (s) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

const PROGRESS_SQL = {
  unread: '(p.item_id IS NULL OR (COALESCE(p.progress_percent, 0) = 0 AND COALESCE(p.is_finished, 0) = 0 AND COALESCE(p.is_skipped, 0) = 0))',
  in_progress: '(COALESCE(p.is_finished, 0) = 0 AND COALESCE(p.progress_percent, 0) > 0 AND COALESCE(p.is_skipped, 0) = 0)',
  finished: '(COALESCE(p.is_finished, 0) = 1)',
  skipped: '(COALESCE(p.is_finished, 0) = 0 AND COALESCE(p.is_skipped, 0) = 1)'
};

function conditionSql(c, params, userId) {
  const num = (col) => {
    params.push(c.value);
    return `${col} ${c.op === 'gte' ? '>=' : '<='} ?`;
  };
  switch (c.field) {
    case 'mediaType': params.push(c.value); return `i.media_type ${c.op === 'is' ? '=' : '<>'} ?`;
    case 'library': params.push(c.value); return `i.library_id ${c.op === 'is' ? '=' : '<>'} ?`;
    case 'title': return textSql('i.title', c.op, c.value, params);
    case 'author': return textSql('i.author', c.op, c.value, params);
    case 'narrator': return textSql('i.artists', c.op, c.value, params);
    case 'series': return textSql('i.series', c.op, c.value, params);
    case 'publisher': return textSql('i.publisher', c.op, c.value, params);
    case 'language': return textSql('i.language', c.op, c.value, params);
    case 'format': return textSql('i.format', c.op, c.value, params);
    case 'genre': {
      // Genres and themes are comma lists; "Drama" must not match "Melodrama".
      const v = `%, ${escapeLike(String(c.value).toLowerCase())},%`;
      params.push(v, v);
      const hay = (col) => `(', ' || LOWER(COALESCE(${col}, '')) || ',')`;
      const any = `(${hay('i.genres')} LIKE ? ESCAPE '\\' OR ${hay('i.themes')} LIKE ? ESCAPE '\\')`;
      return c.op === 'contains' ? any : `NOT ${any}`;
    }
    case 'progress': return c.op === 'is' ? PROGRESS_SQL[c.value] : `NOT ${PROGRESS_SQL[c.value]}`;
    case 'rating':
      if (c.op === 'isSet') return 'r.rating IS NOT NULL';
      if (c.op === 'isNotSet') return 'r.rating IS NULL';
      return `(r.rating IS NOT NULL AND ${num('r.rating')})`;
    case 'durationHours':
      params.push(c.value * 3600);
      return `(COALESCE(i.duration, 0) > 0 AND i.duration ${c.op === 'gte' ? '>=' : '<='} ?)`;
    case 'pages': return `(COALESCE(i.total_pages, 0) > 0 AND ${num('i.total_pages')})`;
    case 'releaseYear':
      params.push(c.value);
      return `(LENGTH(COALESCE(i.release_date, '')) >= 4 AND CAST(SUBSTR(i.release_date, 1, 4) AS INTEGER) ${c.op === 'gte' ? '>=' : '<='} ?)`;
    case 'addedWithinDays':
      params.push(`-${c.value} days`);
      return `i.created_at ${c.op === 'lte' ? '>=' : '<'} datetime('now', ?)`;
    case 'readWithinDays':
      params.push(`-${c.value} days`);
      return `(p.updated_at IS NOT NULL AND p.updated_at >= datetime('now', ?))`;
    case 'companion': {
      const has = `EXISTS (SELECT 1 FROM item_companions ic WHERE ic.source <> 'unlinked' AND (ic.book_id = i.id OR ic.audio_id = i.id))`;
      return c.op === 'isSet' ? has : `NOT ${has}`;
    }
    case 'inList': {
      params.push(c.value, userId);
      const has = `EXISTS (SELECT 1 FROM collection_items ci JOIN collections lc ON lc.id = ci.collection_id
        WHERE ci.item_id = i.id AND lc.id = ? AND lc.user_id = ?)`;
      return c.op === 'is' ? has : `NOT ${has}`;
    }
    default: throw new RulesError(`Unknown field ${c.field}`);
  }
}

const ORDER_BY = {
  title: 'i.title COLLATE NOCASE ASC, i.volume ASC, i.id ASC',
  added: 'i.created_at DESC, i.id ASC',
  release: "CASE WHEN i.release_date IS NULL OR i.release_date = '' THEN 1 ELSE 0 END, i.release_date DESC, i.id ASC",
  recent: 'CASE WHEN p.updated_at IS NULL THEN 1 ELSE 0 END, p.updated_at DESC, i.id ASC',
  rating: 'CASE WHEN r.rating IS NULL THEN 1 ELSE 0 END, r.rating DESC, i.title COLLATE NOCASE ASC, i.id ASC',
  duration: 'i.duration ASC, i.id ASC',
  random: 'RANDOM()'
};

// The titles a smart list holds right now, for `user`. Rows carry the same fields as the
// shelf's (GET /items), ready for shapeItems.
// deviceScope (a Kobo): only books, with no overall cap beyond the list's own limit.
export async function evaluateRules(db, rules, user, { limit: capLimit, deviceScope = false } = {}) {
  const params = [user.id, user.id, user.id];
  const where = [];
  for (const c of rules.conditions) where.push(conditionSql(c, params, user.id));
  const joiner = rules.match === 'any' ? ' OR ' : ' AND ';
  const filter = where.length ? ` AND (${where.join(joiner)})` : '';

  const ceiling = deviceScope ? DEVICE_LIMIT : MAX_LIMIT;
  const limit = Math.min(rules.limit || ceiling, capLimit || ceiling);
  // perSeries picks after the query, so fetch generously and trim.
  const fetchLimit = rules.perSeries ? Math.min(limit * 40, Math.max(5000, limit)) : limit;
  const rows = await db.all(`
    SELECT
      i.id, i.library_id, i.title, i.author, i.series, i.volume, i.path, i.cover_path,
      i.media_type, i.duration, i.total_pages, i.file_size, i.format, i.created_at, i.updated_at,
      i.release_date,
      p.current_time, p.current_page, p.progress_percent, p.is_finished,
      p.cfi as current_page_cfi, p.updated_at as progress_updated_at,
      COALESCE(p.is_skipped, 0) as is_skipped,
      r.rating as user_rating
    FROM items i
    LEFT JOIN user_progress p ON i.id = p.item_id AND p.user_id = ?
    LEFT JOIN user_ratings r ON i.id = r.item_id AND r.user_id = ?
    WHERE NOT EXISTS (
      SELECT 1 FROM item_visibility v WHERE v.item_id = i.id AND (v.user_id = ? OR v.user_id IS NULL)
    )${accessSql(user, 'i')}
    AND i.extra_type IS NULL${deviceScope ? " AND i.media_type = 'book'" : ''}${filter}
    ORDER BY ${ORDER_BY[rules.sort] || ORDER_BY.title}
    LIMIT ?
  `, [...params, fetchLimit]);

  if (!rules.perSeries) return rows;
  return onePerSeries(rows).slice(0, limit);
}

// Keeps the list's order but shows each series once: by its first volume not yet finished
// (or its first volume, when every one is). Titles outside a series pass through.
export function onePerSeries(rows) {
  const best = new Map();
  const order = [];
  for (const row of rows) {
    if (!row.series) {
      order.push(row);
      continue;
    }
    const key = `${row.library_id}\u0000${row.series.toLowerCase()}`;
    const current = best.get(key);
    if (!current) {
      const slot = { row };
      best.set(key, slot);
      order.push(slot);
    } else if (better(row, current.row)) {
      current.row = row;
    }
  }
  return order.map((entry) => (entry.row && !entry.id ? entry.row : entry));
}

function better(a, b) {
  const doneA = a.is_finished ? 1 : 0;
  const doneB = b.is_finished ? 1 : 0;
  if (doneA !== doneB) return doneA < doneB;
  return (a.volume ?? Infinity) < (b.volume ?? Infinity);
}

export function parseStoredRules(text) {
  try {
    return validateRules(JSON.parse(text || '{}'));
  } catch (e) {
    return null;
  }
}
