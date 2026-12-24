// What audiobookshelf.js shares between its two ways in: an Audiobookshelf server's API and
// its backup file. Both are turned into the same pieces (library items, listening progress,
// bookmarks and lists) and then into one bundle here, so they import alike.
//
// An item: { kind: 'book' | 'podcast', title, author, isbn, series, volume, audioPath,
//   ebookPath, hasAudio, episodes: Map(episodeId → { title, path }) }
// Progress: { itemId, episodeId, currentTime, progress (0–1), ebookProgress (0–1),
//   isFinished, finishedAt, updatedAt }
// A bookmark: { itemId, time, title, createdAt }
// A list: { key, name, refs: [{ itemId, episodeId }] }

import { cleanText, isoDate, toNumber } from '../model.js';
import { fileError, unzip, isZip, isSqlite, withSqlite } from './_files.js';

// The API gives times in milliseconds, the database as "2024-05-01 12:00:00.000 +00:00".
export function absTime(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  const at = Number.isFinite(n) ? n : Date.parse(String(v).replace(' ', 'T').replace(/ ([+-]\d{2}:\d{2})$/, '$1'));
  return Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null;
}

const names = (list) => cleanText((Array.isArray(list) ? list : []).map((a) => a?.name).filter(Boolean), 300);

// One series number, as the matcher compares it: "1" or "2.5", not "1-3" or "Prequel".
function seriesOf(name, sequence) {
  const volume = /^\d+(\.\d+)?$/.test(String(sequence ?? '').trim()) ? Number(sequence) : null;
  return volume === null ? { series: null, volume: null } : { series: cleanText(name), volume };
}

// A library item as the API sends it (expanded or not).
export function itemFromApi(raw) {
  const media = raw?.media;
  const meta = media?.metadata;
  if (!raw?.id || !meta) return null;
  if (raw.mediaType === 'podcast') {
    const episodes = new Map();
    for (const e of Array.isArray(media.episodes) ? media.episodes : []) {
      if (e?.id) episodes.set(String(e.id), { title: cleanText(e.title), path: cleanText(e.audioFile?.metadata?.path, 2000) });
    }
    return { kind: 'podcast', title: cleanText(meta.title), author: cleanText(meta.author, 300), episodes };
  }
  const audio = (Array.isArray(media.audioFiles) ? media.audioFiles : []).slice().sort((a, b) => (a?.index ?? 0) - (b?.index ?? 0));
  const series = Array.isArray(meta.series) ? meta.series[0] : null;
  return {
    kind: 'book',
    title: cleanText(meta.title),
    author: names(meta.authors) || cleanText(meta.authorName, 300),
    isbn: cleanText(meta.isbn, 40),
    ...seriesOf(series?.name, series?.sequence),
    audioPath: cleanText(audio[0]?.metadata?.path, 2000),
    ebookPath: cleanText(media.ebookFile?.metadata?.path, 2000),
    hasAudio: audio.length > 0 || toNumber(media.numAudioFiles) > 0 || toNumber(media.duration) > 0,
    episodes: new Map()
  };
}

// A listening session's copy of a book's details: all that's left of an item since removed
// from that server, and still enough to find it here.
export function itemFromSession(s) {
  const meta = s?.mediaMetadata || {};
  const title = cleanText(meta.title) || cleanText(s?.displayTitle);
  if (!title || s?.mediaType === 'podcast') return null;
  return {
    kind: 'book',
    title,
    author: names(meta.authors) || cleanText(meta.authorName, 300) || cleanText(s.displayAuthor, 300),
    isbn: cleanText(meta.isbn, 40),
    series: null,
    volume: null,
    audioPath: null,
    ebookPath: null,
    hasAudio: true,
    episodes: new Map()
  };
}

export function progressFromApi(p) {
  return {
    itemId: String(p.libraryItemId || ''),
    episodeId: p.episodeId ? String(p.episodeId) : null,
    currentTime: toNumber(p.currentTime) || 0,
    progress: toNumber(p.progress) || 0,
    ebookProgress: toNumber(p.ebookProgress) || 0,
    isFinished: !!p.isFinished,
    finishedAt: absTime(p.finishedAt),
    updatedAt: absTime(p.lastUpdate)
  };
}

// ── The bundle ────────────────────────────────────────────────────────────────────────

const refKey = (itemId, episodeId) => (episodeId ? `${itemId}:${episodeId}` : String(itemId));

// → { titles, libraries, warnings }. `source` names the server or file in the preview.
// What can't be tied to an item is left out, with one warning saying so.
export function buildBundle({ items, progress, bookmarks, lists }, source) {
  const titles = new Map();
  let missing = 0;

  // The audio (or the only) side of a book, the ebook side of one that has both, or one
  // podcast episode.
  const titleFor = (itemId, episodeId, side = 'main') => {
    const item = items.get(String(itemId));
    if (!item || (episodeId && !item.episodes.has(episodeId)) || (!episodeId && item.kind === 'podcast')) return null;
    const key = `abs:${refKey(itemId, episodeId)}${side === 'ebook' ? ':ebook' : ''}`;
    if (!titles.has(key)) {
      const episode = episodeId ? item.episodes.get(episodeId) : null;
      const audio = !episode && side === 'main' && item.hasAudio;
      titles.set(key, episode
        ? { key, title: episode.title, author: item.author, mediaType: 'podcast', path: episode.path, libraries: [], bookmarks: [], finishes: [] }
        : {
          key,
          title: item.title,
          author: item.author,
          isbn: item.isbn,
          series: item.series,
          volume: item.volume,
          mediaType: audio ? 'audiobook' : 'book',
          path: audio ? item.audioPath : item.ebookPath,
          libraries: [],
          bookmarks: [],
          finishes: []
        });
    }
    return titles.get(key);
  };

  for (const p of progress) {
    const item = items.get(p.itemId);
    const t = titleFor(p.itemId, p.episodeId);
    if (!t) { missing++; continue; }
    if (t.mediaType === 'book') {
      // A book with no audio is read in the app's ebook reader, which keeps its own share.
      const percent = Math.max(p.ebookProgress, p.progress) * 100;
      t.status = p.isFinished ? 'read' : percent > 0 ? 'reading' : null;
      if (!p.isFinished && percent > 0) t.progress = { percent, updatedAt: p.updatedAt };
    } else {
      t.status = p.isFinished ? 'read' : p.currentTime > 0 || p.progress > 0 ? 'reading' : null;
      if (!p.isFinished && (p.currentTime > 0 || p.progress > 0)) {
        t.progress = { seconds: p.currentTime || null, percent: p.progress > 0 ? p.progress * 100 : null, updatedAt: p.updatedAt };
      }
    }
    if (p.isFinished && p.finishedAt) t.finishes.push(isoDate(p.finishedAt));
    // The ebook of a book that also has audio has its own place in the reader.
    if (t.mediaType === 'audiobook' && item.ebookPath && p.ebookProgress > 0 && p.ebookProgress < 1) {
      titleFor(p.itemId, null, 'ebook').progress = { percent: p.ebookProgress * 100, updatedAt: p.updatedAt };
    }
  }

  // Bookmarks are a place in the audio.
  for (const b of bookmarks) {
    const t = titleFor(b.itemId, null);
    const seconds = toNumber(b.time);
    if (!t || t.mediaType !== 'audiobook' || seconds === null || seconds < 0) continue;
    t.bookmarks.push({ seconds, title: cleanText(b.title, 300), createdAt: absTime(b.createdAt) });
  }

  const libraries = [];
  for (const list of lists) {
    const members = list.refs.map((r) => titleFor(r.itemId, r.episodeId)).filter(Boolean);
    if (!members.length) continue;
    libraries.push({ key: list.key, name: cleanText(list.name, 200), file: source });
    for (const t of members) if (!t.libraries.includes(list.key)) t.libraries.push(list.key);
  }

  return {
    titles: [...titles.values()],
    libraries,
    warnings: missing ? [{ code: 'notFound', file: source }] : []
  };
}

// ── The backup file ───────────────────────────────────────────────────────────────────

const DATABASE = 'absdatabase.sqlite';
const MB = 1024 * 1024;
export const MAX_BACKUP_BYTES = 128 * MB;
const NEEDED = ['users', 'mediaProgresses', 'libraryItems'];

const jsonList = (text) => {
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

// The database from a backup (.audiobookshelf, a ZIP that also holds every cover), or the
// database file itself, taken from the server's config folder.
function databaseOf(name, buffer) {
  if (isSqlite(buffer)) return buffer;
  if (!isZip(buffer)) throw fileError('P511', name);
  const [entry] = unzip(buffer, { want: (n) => n === DATABASE, file: name, maxEntries: 200000, maxEntryBytes: MAX_BACKUP_BYTES, maxTotalBytes: MAX_BACKUP_BYTES });
  if (!entry) throw fileError('P511', name);
  return entry.data;
}

// Backups since version 2.3 hold the whole server in SQLite: every account's progress, so
// the rows say whose they are and the bundle takes one account's (pickAccount).
export async function readBackup(name, buffer, { maxRows }) {
  return withSqlite(databaseOf(name, buffer), async (db) => {
    const tables = await db.tables();
    if (!NEEDED.every((t) => tables.has(t))) throw fileError('P511', name);
    const has = async (table, column) => tables.has(table) && (await db.columns(table)).has(column.toLowerCase());

    const progress = await db.all(`SELECT userId, mediaItemId, mediaItemType, duration, currentTime, isFinished,
      ${await has('mediaProgresses', 'ebookProgress') ? 'ebookProgress' : '0 AS ebookProgress'}, finishedAt, updatedAt
      FROM mediaProgresses LIMIT ?`, [maxRows + 1]);
    if (progress.length > maxRows) throw fileError('P512', name);

    const users = (await db.all(`SELECT id, username${await has('users', 'bookmarks') ? ', bookmarks' : ''} FROM users`))
      .map((u) => ({ id: String(u.id), username: String(u.username || ''), bookmarks: jsonList(u.bookmarks) }));

    // Which library item each book and podcast belongs to.
    const owner = new Map((await db.all('SELECT id, mediaId FROM libraryItems')).map((r) => [String(r.mediaId), String(r.id)]));
    const items = new Map();
    if (tables.has('books')) {
      const authors = new Map();
      if (tables.has('bookAuthors') && tables.has('authors')) {
        for (const r of await db.all('SELECT ba.bookId, a.name FROM bookAuthors ba JOIN authors a ON a.id = ba.authorId ORDER BY ba.rowid')) {
          if (!authors.has(r.bookId)) authors.set(r.bookId, []);
          authors.get(r.bookId).push({ name: r.name });
        }
      }
      const series = new Map();
      if (tables.has('bookSeries') && tables.has('series')) {
        for (const r of await db.all('SELECT bs.bookId, bs.sequence, s.name FROM bookSeries bs JOIN series s ON s.id = bs.seriesId')) {
          if (!series.has(r.bookId)) series.set(r.bookId, r);
        }
      }
      // Only the first file's path: a book's audio file list can be long.
      for (const b of await db.all(`SELECT id, title, isbn, json_array_length(audioFiles) AS audioCount,
        json_extract(audioFiles, '$[0].metadata.path') AS audioPath, json_extract(ebookFile, '$.metadata.path') AS ebookPath FROM books`)) {
        const itemId = owner.get(String(b.id));
        if (!itemId) continue;
        const s = series.get(b.id);
        items.set(itemId, {
          kind: 'book',
          title: cleanText(b.title),
          author: names(authors.get(b.id)),
          isbn: cleanText(b.isbn, 40),
          ...seriesOf(s?.name, s?.sequence),
          audioPath: cleanText(b.audioPath, 2000),
          ebookPath: cleanText(b.ebookPath, 2000),
          hasAudio: b.audioCount > 0,
          episodes: new Map()
        });
      }
    }
    const episodeOwner = new Map();
    if (tables.has('podcasts') && tables.has('podcastEpisodes')) {
      for (const p of await db.all('SELECT id, title, author FROM podcasts')) {
        const itemId = owner.get(String(p.id));
        if (itemId) items.set(itemId, { kind: 'podcast', title: cleanText(p.title), author: cleanText(p.author, 300), episodes: new Map() });
      }
      for (const e of await db.all("SELECT id, podcastId, title, json_extract(audioFile, '$.metadata.path') AS path FROM podcastEpisodes")) {
        const itemId = owner.get(String(e.podcastId));
        if (!itemId || !items.has(itemId)) continue;
        items.get(itemId).episodes.set(String(e.id), { title: cleanText(e.title), path: cleanText(e.path, 2000) });
        episodeOwner.set(String(e.id), itemId);
      }
    }
    // A book or an episode, as progress and playlists name them, → its item.
    const refOf = (mediaItemId, type) => {
      const id = String(mediaItemId);
      if (type === 'podcastEpisode') return episodeOwner.has(id) ? { itemId: episodeOwner.get(id), episodeId: id } : null;
      return owner.has(id) ? { itemId: owner.get(id), episodeId: null } : null;
    };

    const rows = progress.map((p) => {
      const ref = refOf(p.mediaItemId, p.mediaItemType) || { itemId: `gone:${p.mediaItemId}`, episodeId: null };
      const duration = toNumber(p.duration) || 0;
      const currentTime = toNumber(p.currentTime) || 0;
      return {
        userId: String(p.userId),
        ...ref,
        currentTime,
        progress: duration > 0 ? Math.min(1, currentTime / duration) : 0,
        ebookProgress: toNumber(p.ebookProgress) || 0,
        isFinished: !!p.isFinished,
        finishedAt: absTime(p.finishedAt),
        updatedAt: absTime(p.updatedAt)
      };
    });

    const lists = [];
    const ordered = async (table) => (await has(table, 'order') ? ' ORDER BY "order"' : '');
    // A list's members by list, each as the item (and episode) it is.
    const grouped = (entries, ref) => {
      const out = new Map();
      for (const entry of entries) {
        const r = ref(entry);
        if (!r) continue;
        if (!out.has(entry.listId)) out.set(entry.listId, []);
        out.get(entry.listId).push(r);
      }
      return out;
    };
    if (tables.has('collections') && tables.has('collectionBooks')) {
      const members = grouped(await db.all(`SELECT collectionId AS listId, bookId FROM collectionBooks${await ordered('collectionBooks')}`), (m) => refOf(m.bookId, 'book'));
      for (const c of await db.all('SELECT id, name FROM collections')) {
        lists.push({ key: `abs:collection:${c.id}`, name: c.name, userId: null, refs: members.get(c.id) || [] });
      }
    }
    if (tables.has('playlists') && tables.has('playlistMediaItems')) {
      const members = grouped(await db.all(`SELECT playlistId AS listId, mediaItemId, mediaItemType FROM playlistMediaItems${await ordered('playlistMediaItems')}`), (m) => refOf(m.mediaItemId, m.mediaItemType));
      for (const p of await db.all('SELECT id, name, userId FROM playlists')) {
        lists.push({ key: `abs:playlist:${p.id}`, name: p.name, userId: String(p.userId), refs: members.get(p.id) || [] });
      }
    }
    return { kind: 'backup', rows, meta: { users, items, lists } };
  }, { file: name });
}

// A backup holds every account. The one whose name is this person's, else the only one
// with anything to bring; with several and no name to go by, none, rather than a guess that
// could hand someone another person's history.
export function pickAccount({ rows, meta }, username) {
  const wanted = String(username || '').toLowerCase();
  const named = wanted && meta.users.find((u) => u.username.toLowerCase() === wanted);
  if (named) return named;
  const withProgress = new Set(rows.map((r) => r.userId));
  const active = meta.users.filter((u) => u.bookmarks.length || withProgress.has(u.id));
  return active.length === 1 ? active[0] : null;
}

// One account's part of a backup, in the pieces buildBundle takes.
export function backupPieces(file, account) {
  const { items, users, lists } = file.meta;
  return {
    items,
    progress: file.rows.filter((r) => r.userId === account.id),
    bookmarks: (users.find((u) => u.id === account.id)?.bookmarks || []).map((b) => ({ itemId: String(b.libraryItemId), time: b.time, title: b.title, createdAt: b.createdAt })),
    lists: lists.filter((l) => !l.userId || l.userId === account.id)
  };
}
