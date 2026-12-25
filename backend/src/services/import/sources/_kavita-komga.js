// What the Kavita and Komga sources share. Both are comic and book servers that list in pages
// and keep a reader's place as pages read, which Plinthio takes as a page for comics and PDFs
// and as a share of the book for an EPUB (whose "pages" are the server's own division).

import { PlinthioError } from '../../../errors.js';
import { remoteError, MAX_REQUESTS } from './_remote.js';
import { isoDate, isoTime } from '../model.js';

// _remote.js ends an import at MAX_REQUESTS. Lists and collections are extras, so asking
// about them stops a little before that and the import keeps what it has.
export const REQUEST_BUDGET = MAX_REQUESTS - 100;

// The person's server with their sign-in on every request, counting what has been asked.
export function signedIn(server, headers) {
  let used = 0;
  return {
    json(path, options = {}) {
      used++;
      return server.json(path, { ...options, headers: { ...headers, ...options.headers } });
    },
    get spare() {
      return REQUEST_BUDGET - used;
    }
  };
}

// Both servers write some UTC times without a zone, and Kavita writes 0001-01-01 for never.
export function utcTime(value) {
  const s = String(value || '').trim();
  if (!s) return null;
  const zoned = /T\d/.test(s) && !/(?:z|[+-]\d{2}:?\d{2})$/i.test(s) ? `${s}Z` : s;
  const time = isoTime(zoned);
  return time && time >= '1971' ? time : null;
}

export function listOf(answer, where) {
  if (!Array.isArray(answer)) throw remoteError('P516', `${where} did not answer with a list`);
  return answer;
}

// Every entry of a listing, page by page: fetchPage(n) → { items, last }. A short page ends
// it, and so does a page with nothing new, which is what a server that ignores the page
// number answers. pick(item) is what's kept of each entry as its page arrives, so a large
// listing isn't held whole.
export async function allPages(fetchPage, { size, first = 0, maxItems, idOf = (it) => it?.id, pick = (it) => it }) {
  const out = [];
  const seen = new Set();
  for (let n = first; ; n++) {
    const { items, last } = await fetchPage(n);
    let fresh = 0;
    for (const it of items) {
      const id = idOf(it);
      if (id === undefined || id === null || seen.has(id)) continue;
      seen.add(id);
      out.push(pick(it));
      fresh++;
    }
    if (out.length > maxItems) throw new PlinthioError('P512');
    if (last || items.length < size || !fresh) return out;
  }
}

// fn over each entry, a few at a time: one server answering one request after another
// is what makes a large import slow.
export async function eachAtOnce(entries, fn, limit = 4) {
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < entries.length) {
      const entry = entries[next++];
      try {
        await fn(entry);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, entries.length) }, worker));
}

// One book, comic or volume as an import title. Read to the end is finished, on the day it
// was last read; started is in progress at that page.
export function readingTitle({ pages, pagesRead, completed, readAt, updatedAt, pageless, ...title }) {
  const out = { ...title, libraries: [] };
  if (completed) {
    const day = isoDate(readAt);
    out.status = 'read';
    out.finishes = day ? [day] : [];
  } else if (pagesRead > 0) {
    out.status = 'reading';
    out.progress = {
      percent: pages > 0 ? Math.min(100, (pagesRead / pages) * 100) : null,
      page: pageless ? null : pagesRead,
      updatedAt
    };
  }
  return out;
}
