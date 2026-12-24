// Fields a person set by hand (items.locked_fields, a JSON array of these names). Scans,
// matches and credit lookups leave a locked field as it is; a person saving it can still change
// it. 'cover' stands for the artwork (cover_path and the file behind it).
export const LOCKABLE_FIELDS = Object.freeze([
  'title', 'author', 'artists', 'series', 'volume', 'description', 'release_date', 'genres',
  'themes', 'publisher', 'status', 'age_rating', 'language', 'isbn', 'cover'
]);
const LOCKABLE = new Set(LOCKABLE_FIELDS);

// The editor's request names for the columns that are spelled differently.
const REQUEST_NAMES = { releaseDate: 'release_date', ageRating: 'age_rating', coverUrl: 'cover' };

// items.metadata_updated_at, to the millisecond so two saves in one second still differ.
export const METADATA_STAMP = "strftime('%Y-%m-%d %H:%M:%f', 'now')";

// The newest metadata_updated_at of a set of rows (a series), or null. A series editor sends it
// back as expectedUpdatedAt and a series P407 answers with it, so both must come from here.
export function newestMetadataStamp(rows) {
  return rows.reduce((max, row) => ((row.metadata_updated_at || '') > max ? row.metadata_updated_at : max), '') || null;
}

export function lockFieldName(name) {
  const field = REQUEST_NAMES[name] || name;
  return LOCKABLE.has(field) ? field : null;
}

export function parseLocks(value) {
  let list = value;
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value);
    } catch (e) {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return LOCKABLE_FIELDS.filter((field) => list.includes(field));
}

export function isLocked(item, field) {
  return parseLocks(item?.locked_fields).includes(field);
}

export function mergeLocks(current, { add = [], remove = [] } = {}) {
  const locks = new Set(parseLocks(current));
  for (const field of add) if (LOCKABLE.has(field)) locks.add(field);
  for (const field of remove) locks.delete(field);
  return LOCKABLE_FIELDS.filter((field) => locks.has(field));
}

// NULL rather than '[]', so rows nobody edited look like they always did.
export function serializeLocks(list) {
  return list.length ? JSON.stringify(list) : null;
}

/**
 * The `locks` object of an edit request ({ title: true, releaseDate: false }) as fields to
 * lock and unlock, or { error } when it isn't one.
 */
export function readLockRequest(locks) {
  if (locks === undefined || locks === null) return { add: [], remove: [] };
  if (typeof locks !== 'object' || Array.isArray(locks)) return { error: 'locks must be an object of field names set to true or false' };
  const add = [];
  const remove = [];
  for (const [name, value] of Object.entries(locks)) {
    const field = lockFieldName(name);
    if (!field) return { error: `${name} can't be locked. Lockable fields: ${LOCKABLE_FIELDS.join(', ')}` };
    if (typeof value !== 'boolean') return { error: `locks.${name} must be true or false` };
    (value ? add : remove).push(field);
  }
  return { add, remove };
}

// SQL that's true when `field` is locked on the row being read or updated. The names are
// quoted in the JSON, so one can't match inside another.
export function lockedSql(field) {
  if (!LOCKABLE.has(field)) throw new Error(`Not a lockable field: ${field}`);
  return `instr(COALESCE(locked_fields, ''), '"${field}"') > 0`;
}

// `column = value` unless the field is locked, for automatic writers.
export function unlessLocked(field, value, column = field) {
  return `${column} = CASE WHEN ${lockedSql(field)} THEN ${column} ELSE ${value} END`;
}

// Adds `field` to the row's locks, in SQL, for writes that cover many rows at once.
export function addLockSql(field) {
  return `locked_fields = CASE WHEN ${lockedSql(field)} THEN locked_fields
    ELSE json_insert(COALESCE(locked_fields, '[]'), '$[#]', '${field}') END`;
}

// Art a person uploaded or locked is never replaced automatically.
export function coverProtected(item) {
  return item?.cover_source === 'upload' || isLocked(item, 'cover');
}
// COALESCE keeps it true or false, never NULL, so NOT of it works in a WHERE.
export const COVER_PROTECTED_SQL = `(COALESCE(cover_source, '') = 'upload' OR ${lockedSql('cover')})`;

// Read fresh, for writers that decide after a slow download.
export async function coverProtectedNow(db, itemId) {
  return coverProtected(await db.get('SELECT cover_source, locked_fields FROM items WHERE id = ?', [itemId]));
}
