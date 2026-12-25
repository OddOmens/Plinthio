// Kavita, read over its API with the person's own key (an Auth Key on 0.8.9 and later, the
// API key before): every chapter they read or started, each series' rating, the want-to-read
// list, and their own reading lists and collections as libraries. Needs Kavita 0.7.8 or
// later, whose listings take the filters used here.

import path from 'path';
import { remoteError } from './_remote.js';
import { PlinthioError } from '../../../errors.js';
import { cleanText, mediaTypeForFormat, starsFrom, toNumber } from '../model.js';
import { signedIn, utcTime, listOf, allPages, eachAtOnce, readingTitle } from './_kavita-komga.js';

const PAGE = 250;
const MAX_LISTED = 100000;
// Every series, sorted by name: Kavita's filter with no conditions.
const EVERYTHING = { id: 0, name: null, statements: [], combination: 1, limitTo: 0, sortOptions: { sortField: 1, isAscending: true } };
// Kavita marks loose chapters, specials and volume files with ±100000 (with 0 before 0.8).
const NO_NUMBER = 100000;
const SENTINEL = /^(?:-?100000|0)$/;
// MangaFormat: images and archives are comics, EPUB and PDF books; 2 is unknown.
const FORMATS = { 0: 'manga', 1: 'manga', 3: 'book', 4: 'book' };
const EPUB = 3;

const seriesFields = (s) => ({
  id: s.id,
  name: s.name,
  localizedName: s.localizedName,
  seriesName: s.seriesName,
  format: s.format,
  seriesFormat: s.seriesFormat,
  pagesRead: s.pagesRead,
  hasUserRated: s.hasUserRated,
  userRating: s.userRating
});

const numberOf = (v) => {
  const n = toNumber(v);
  return n !== null && n > 0 && n < NO_NUMBER ? n : null;
};

// Where a chapter stands in its series, so its first one can carry the series' rating and
// want-to-read: numbered volumes, then loose chapters, then specials.
function order(volume, chapter) {
  const v = numberOf(volume.minNumber ?? volume.number);
  const c = numberOf(chapter.minNumber ?? chapter.number) ?? toNumber(chapter.sortOrder) ?? 0;
  if (chapter.isSpecial) return [2, 0, c];
  return v !== null ? [0, v, c] : [1, 0, c];
}
const before = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// One chapter (a file) as an import title; count is how many the series has.
function chapterTitle(series, volume, chapter, count) {
  const file = chapter.files?.[0];
  const ext = path.extname(String(file?.filePath || '')).slice(1).toLowerCase();
  const format = file?.format ?? chapter.format ?? series.format;
  const volumeNumber = numberOf(volume.minNumber ?? volume.number);
  const chapterNumber = chapter.isSpecial ? null : numberOf(chapter.minNumber ?? chapter.number);
  const ownFile = volume.chapters.length === 1;
  // A volume that is one file is that volume; chapters in their own files are numbered
  // as chapters, which is how a folder of them is usually named.
  const number = volumeNumber !== null && (ownFile || chapterNumber === null) ? volumeNumber : chapterNumber;
  const range = cleanText(chapter.range);
  const label = [
    volumeNumber !== null ? `Vol. ${volumeNumber}` : null,
    chapterNumber !== null && !(volumeNumber !== null && ownFile) ? `Ch. ${chapterNumber}` : null
  ].filter(Boolean).join(' ') || (range && !SENTINEL.test(range) ? range : null);
  const writers = (Array.isArray(chapter.writers) ? chapter.writers : []).map((p) => cleanText(p?.name, 200)).filter(Boolean);
  const pages = toNumber(chapter.pages) || 0;
  const pagesRead = toNumber(chapter.pagesRead) || 0;
  const lastRead = utcTime(chapter.lastReadingProgressUtc || chapter.lastReadingProgress);
  return {
    key: `kavita:${chapter.id}`,
    title: cleanText(chapter.titleName) || (count === 1 || !label ? series.name : `${series.name} ${label}`),
    author: writers.length ? writers.join(', ') : null,
    isbn: cleanText(chapter.isbn, 20),
    mediaType: FORMATS[format] || mediaTypeForFormat(ext),
    series: series.name,
    volume: number,
    path: cleanText(file?.filePath, 2000),
    koreaderMd5: file?.koreaderHash || null,
    pages,
    pagesRead,
    completed: pages > 0 && pagesRead >= pages,
    // Kavita keeps no finish date: the last page was read when the chapter was last read.
    readAt: lastRead,
    updatedAt: lastRead,
    pageless: format === EPUB || ext === 'epub'
  };
}

export default {
  id: 'kavita',
  group: 'servers',
  ns: 'importServers',
  input: 'server',
  auth: ['apiKey'],

  async fetchRemote({ server, apiKey, maxRows }) {
    if (!apiKey) throw remoteError('P515', 'Kavita signs in with a key, not a password');
    const user = await server.json('/api/Plugin/authenticate', { method: 'POST', query: { apiKey, pluginName: 'Plinthio' } });
    if (typeof user?.token !== 'string' || !user.token) throw remoteError('P516', 'POST /api/Plugin/authenticate answered without a token');
    const kavita = signedIn(server, { authorization: `Bearer ${user.token}` });
    const host = server.host;

    // Listings keep only what's read of each series as their pages arrive.
    const paged = (where, options, pick = seriesFields) => allPages(async (n) => ({
      items: listOf(await kavita.json(where, { ...options, query: { ...options.query, PageNumber: n, PageSize: PAGE } }), where)
    }), { size: PAGE, first: 1, maxItems: MAX_LISTED, pick });

    // What each series is to this person: started, rated, wanted, or in a list.
    const series = new Map();
    const seriesOf = (s) => {
      const id = toNumber(s?.id);
      if (id === null) return null;
      if (!series.has(id)) {
        series.set(id, { id, name: cleanText(s.name) || cleanText(s.localizedName) || cleanText(s.seriesName), format: s.format ?? s.seriesFormat, rating: null, want: false, started: false, libraries: [] });
      }
      return series.get(id);
    };
    for (const s of await paged('/api/Series/all-v2', { method: 'POST', json: EVERYTHING })) {
      const entry = seriesOf(s);
      if (!entry) continue;
      entry.started = s.pagesRead > 0;
      if (s.hasUserRated !== false) entry.rating = starsFrom(s.userRating, 5);
    }
    for (const s of await paged('/api/want-to-read/v2', { method: 'POST', json: EVERYTHING })) {
      const entry = seriesOf(s);
      if (entry) entry.want = true;
    }

    const libraries = [];
    let cut = false;
    // A reading list names chapters; a collection names whole series.
    const inLists = new Map();
    for (const list of await paged('/api/ReadingList/lists', { method: 'POST', query: { includePromoted: false } }, (l) => ({ id: l.id, title: l.title }))) {
      if (kavita.spare < 1) { cut = true; break; }
      const key = `kavita-list:${list.id}`;
      libraries.push({ key, name: cleanText(list.title, 200), file: host });
      for (const item of listOf(await kavita.json('/api/ReadingList/items', { query: { readingListId: list.id } }), 'GET /api/ReadingList/items')) {
        const entry = seriesOf({ id: item.seriesId, seriesName: item.seriesName, seriesFormat: item.seriesFormat });
        if (!entry || toNumber(item.chapterId) === null) continue;
        entry.listed = true;
        if (!inLists.has(item.chapterId)) inLists.set(item.chapterId, []);
        inLists.get(item.chapterId).push(key);
      }
    }
    for (const collection of listOf(await kavita.json('/api/Collection', { query: { ownedOnly: true } }), 'GET /api/Collection')) {
      if (kavita.spare < 1) { cut = true; break; }
      const key = `kavita-collection:${collection.id}`;
      libraries.push({ key, name: cleanText(collection.title, 200), file: host });
      for (const s of await paged('/api/Series/series-by-collection', { query: { collectionId: collection.id } })) seriesOf(s)?.libraries.push(key);
    }

    // Series read or rated come first, so a cut leaves out list members rather than reading.
    const all = [...series.values()];
    const own = all.filter((s) => s.started || s.rating || s.want);
    const listed = all.filter((s) => !own.includes(s) && (s.listed || s.libraries.length));
    const titles = [];
    await eachAtOnce([...own, ...listed], async (s) => {
      if (kavita.spare < 1) { cut = true; return; }
      const volumes = listOf(await kavita.json('/api/Series/volumes', { query: { seriesId: s.id } }), 'GET /api/Series/volumes');
      const chapters = volumes.flatMap((v) => (Array.isArray(v?.chapters) ? v.chapters : []).map((c) => ({ v, c })));
      if (!s.name || !chapters.length) return;
      chapters.sort((a, b) => before(order(a.v, a.c), order(b.v, b.c)));
      for (const [i, { v, c }] of chapters.entries()) {
        const fromLists = inLists.get(c.id) || [];
        const first = i === 0 && (s.rating || s.want);
        if (!(c.pagesRead > 0) && !fromLists.length && !s.libraries.length && !first) continue;
        const t = readingTitle(chapterTitle(s, v, c, chapters.length));
        t.libraries = [...new Set([...s.libraries, ...fromLists])];
        if (i === 0) {
          t.rating = s.rating;
          if (s.want && !t.status) t.status = 'want';
        }
        titles.push(t);
        if (titles.length > maxRows) throw new PlinthioError('P512');
      }
    });
    return { titles, videos: [], libraries, warnings: cut ? [{ code: 'tooMany', file: host }] : [] };
  }
};
