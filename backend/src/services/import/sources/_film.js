// What the film trackers (Letterboxd, IMDb, Trakt) share: their exports split one title over
// several files (a diary, the ratings, a watchlist, lists), so each file adds what it knows
// to one entry per title.

import { fileError, isZip, parseJson, unzip, textOf } from './_files.js';

// Only a stronger status replaces a weaker one: a film both rated and on the watchlist was
// watched, and a watchlist doesn't undo that.
const STRENGTH = { want: 1, watching: 2, watched: 3 };

export function entryStore() {
  const entries = new Map();
  return {
    get(key, base) {
      if (!entries.has(key)) entries.set(key, { key, ...base, status: null, watches: [], libraries: [] });
      return entries.get(key);
    },
    values: () => [...entries.values()]
  };
}

export function setStatus(entry, status) {
  if ((STRENGTH[status] || 0) > (STRENGTH[entry.status] || 0)) entry.status = status;
}

export function addLibrary(entry, key) {
  if (!entry.libraries.includes(key)) entry.libraries.push(key);
}

// An upload's files: a ZIP's entries that `want` takes, or the upload itself. These exports
// are a few MB of text, so the archive limits are far below the general ones: what's unpacked
// is parsed whole.
export function filesIn(name, buffer, want, limits) {
  return isZip(buffer) ? unzip(buffer, { want, file: name, ...limits }) : [{ name, data: buffer }];
}

// A JSON file's value: P511 naming the upload it came in when it isn't JSON, P512 when it has
// more objects and arrays than maxContainers.
export function readJson(data, file, { maxContainers = Infinity } = {}) {
  try {
    return parseJson(textOf(data), { maxContainers });
  } catch (err) {
    throw fileError(err instanceof RangeError ? 'P512' : 'P511', file);
  }
}

// Counts rows against the import's budget (index.js), stopping as soon as it's passed; left()
// is what a file may still bring, to stop while parsing it.
export function rowBudget(maxRows, file) {
  let used = 0;
  return {
    count(n = 1) {
      used += n;
      if (used > maxRows) throw fileError('P512', file);
    },
    left: () => maxRows - used
  };
}

// A path's last part without its extension: "lists/best-of-2024.csv" is "best-of-2024".
export const baseName = (p) => String(p).split('/').pop().replace(/\.[^.]+$/, '');
