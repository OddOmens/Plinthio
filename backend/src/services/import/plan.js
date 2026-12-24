// A bundle → a plan: each title matched to the library, and each highlight placed in its
// EPUB. Reads the library and the books' files, writes nothing.

import { loadLibrary, matcher, choose } from './model.js';
import { openEpub, placeHighlight } from './epubLocate.js';
import { MAX_HIGHLIGHTS_PER_ITEM } from './reconcile.js';
import { logger, oneLine } from '../logger.js';

const MAX_LISTED = 200;
// Placing reads the whole book's text, so the event loop gets a turn every so often.
const YIELD_EVERY = 50;
const yieldTurn = () => new Promise((resolve) => setImmediate(resolve));

export async function buildPlan(db, user, bundle) {
  const find = matcher(await loadLibrary(db, user));
  const books = new Map();
  const titles = bundle.titles.map((t) => {
    const hits = find(t);
    const { item, ambiguous } = choose(hits, t.mediaType);
    const entry = {
      key: t.key,
      title: t.title,
      author: t.author,
      isbn: t.isbn,
      mediaType: item?.media_type || t.mediaType || 'book',
      itemId: item?.id || null,
      ambiguous: !!ambiguous,
      status: t.status,
      finishes: t.finishes,
      progress: t.progress,
      rating: t.rating,
      libraries: t.libraries,
      highlights: []
    };
    if (t.highlights.length) {
      // Highlights belong to the EPUB, whichever edition the rest of the title matched.
      const epubs = hits.filter((h) => h.format === 'epub');
      let reason = null;
      if (epubs.length === 1) {
        entry.highlightItemId = epubs[0].id;
        if (!books.has(epubs[0].id)) books.set(epubs[0].id, { item: epubs[0], highlights: [] });
      } else reason = epubs.length > 1 ? 'ambiguous' : (hits.length ? 'notEpub' : 'noMatch');
      for (const h of t.highlights) {
        const out = { text: h.text, note: h.note, color: h.color, chapter: h.chapter, createdAt: h.createdAt, cfi: null, progress: null, reason };
        entry.highlights.push(out);
        if (!reason) books.get(epubs[0].id).highlights.push({ out, from: h });
      }
    }
    return entry;
  });

  // One book open at a time; each can be large. No book takes more highlights than it may
  // hold, so the ones past that aren't placed at all.
  for (const { item, highlights } of books.values()) {
    let book = null;
    try {
      book = openEpub(item.path);
    } catch (err) {
      logger.warn('import', `Could not open "${oneLine(item.title)}" to place highlights: ${oneLine(err.message)}`);
    }
    for (const [i, { out, from }] of highlights.entries()) {
      if (i >= MAX_HIGHLIGHTS_PER_ITEM) { out.reason = 'limit'; continue; }
      if (i && i % YIELD_EVERY === 0) await yieldTurn();
      const placed = book ? placeHighlight(book, from) : { reason: 'unreadable' };
      if (placed.cfi) {
        out.cfi = placed.cfi;
        out.progress = placed.progress;
      } else out.reason = placed.reason;
    }
    await yieldTurn();
  }

  return { libraries: bundle.libraries, warnings: bundle.warnings, titles };
}

// What the person sees before confirming, besides the counts: titles not on the server and
// highlights that couldn't be placed (the first few hundred of each).
export function planLists(plan) {
  const unmatched = plan.titles
    .filter((t) => !t.itemId && !t.highlightItemId)
    .slice(0, MAX_LISTED)
    .map((t) => ({ title: t.title, author: t.author, reason: t.ambiguous ? 'ambiguous' : 'noMatch' }));
  const unplaced = [];
  for (const t of plan.titles) {
    for (const h of t.highlights) {
      // A book that isn't here is already in the titles list.
      if (!h.cfi && h.reason !== 'noMatch' && unplaced.length < MAX_LISTED) unplaced.push({ title: t.title, text: String(h.text || '').slice(0, 200), reason: h.reason });
    }
  }
  return { unmatched, unplaced };
}
