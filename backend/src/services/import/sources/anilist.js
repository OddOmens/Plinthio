// AniList, by username: its public GraphQL API (graphql.anilist.co, no key) hands out anyone's
// public anime and manga lists. Each entry has its AniList and MyAnimeList ids, every title
// the work goes by, status, progress, score and the days it was started and finished. Custom
// lists become libraries. A private profile answers like one that doesn't exist.

import { remoteError } from './_remote.js';
import { animeVideo, mangaTitle, chaptersOnly } from './_anime.js';
import { toNumber } from '../model.js';

const API = 'https://graphql.anilist.co';
// AniList's largest chunk; a long list takes a few.
const PER_CHUNK = 500;
const MAX_CHUNKS = 40;
// Letters, digits and the few marks AniList allows in a name.
const USERNAME = /^[A-Za-z0-9_-]{2,40}$/;

// Scores come out on a 100-point scale whatever the person's own (5 stars, 10 points, smileys);
// completed entries come as one list, not split by format.
const QUERY = `query ($userName: String, $type: MediaType, $chunk: Int, $perChunk: Int) {
  MediaListCollection(userName: $userName, type: $type, chunk: $chunk, perChunk: $perChunk, forceSingleCompletedList: true) {
    hasNextChunk
    lists {
      name
      isCustomList
      entries {
        status
        score(format: POINT_100)
        progress
        progressVolumes
        completedAt { year month day }
        media { id idMal format episodes volumes seasonYear title { english romaji native } synonyms }
      }
    }
  }
}`;

const fuzzyDay = (d) => (d?.year && d.month && d.day
  ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
  : null);
const idOf = (v) => (toNumber(v) > 0 ? String(v) : null);

async function listOf(ctx, type) {
  const lists = [];
  for (let chunk = 1; chunk <= MAX_CHUNKS; chunk++) {
    const answer = await ctx.public.json(API, {
      method: 'POST',
      json: { query: QUERY, variables: { userName: ctx.username, type, chunk, perChunk: PER_CHUNK } },
      allow: [404]
    });
    // A name that isn't there, and a private profile, both answer 404.
    if (!answer || answer.errors?.some((e) => e?.status === 404)) throw remoteError('P519', `AniList has no public ${type.toLowerCase()} list for that name`);
    const collection = answer.data?.MediaListCollection;
    if (answer.errors?.length || !collection || !Array.isArray(collection.lists)) throw remoteError('P516', `AniList answered the ${type.toLowerCase()} list without one`);
    lists.push(...collection.lists);
    if (!collection.hasNextChunk) return lists;
  }
  throw remoteError('P512', `AniList's ${type.toLowerCase()} list ran past ${MAX_CHUNKS * PER_CHUNK} entries`);
}

// Each entry once, with the custom lists it's on. A custom list holds entries that are on a
// status list too.
function entriesOf(lists, libraries, username) {
  const entries = new Map();
  for (const list of lists) {
    let libraryKey = null;
    if (list.isCustomList && list.name) {
      libraryKey = `anilist:list:${String(list.name).toLowerCase()}`;
      if (!libraries.has(libraryKey)) libraries.set(libraryKey, { key: libraryKey, name: String(list.name).slice(0, 200), file: username });
    }
    for (const entry of list.entries || []) {
      const id = idOf(entry?.media?.id);
      if (!id) continue;
      if (!entries.has(id)) entries.set(id, { ...entry, libraries: [] });
      const kept = entries.get(id);
      if (!list.isCustomList) Object.assign(kept, entry, { libraries: kept.libraries });
      if (libraryKey && !kept.libraries.includes(libraryKey)) kept.libraries.push(libraryKey);
    }
  }
  return [...entries.values()];
}

const titlesOf = (media) => [media.title?.english, media.title?.romaji, media.title?.native, ...(media.synonyms || [])];

async function fetchRemote(ctx) {
  const username = String(ctx.username || '').trim();
  if (!USERNAME.test(username)) throw remoteError('P519', 'Not an AniList username');
  ctx = { ...ctx, username };
  const libraries = new Map();
  const anime = entriesOf(await listOf(ctx, 'ANIME'), libraries, username);
  const manga = entriesOf(await listOf(ctx, 'MANGA'), libraries, username);
  if (anime.length + manga.length > ctx.maxRows) throw remoteError('P512', 'More list entries than one import takes');

  const videos = anime.map((e) => animeVideo({
    key: `anilist:${e.media.id}`,
    ids: { anilist: idOf(e.media.id), mal: idOf(e.media.idMal) },
    titles: titlesOf(e.media),
    year: toNumber(e.media.seasonYear),
    kind: e.media.format,
    episodes: toNumber(e.media.episodes),
    watched: toNumber(e.progress),
    status: e.status,
    score: toNumber(e.score),
    scale: 100,
    finished: fuzzyDay(e.completedAt),
    libraries: e.libraries
  })).filter(Boolean);

  let chapters = 0;
  const titles = [];
  for (const e of manga) {
    const title = mangaTitle({
      key: `anilist:${e.media.id}`,
      title: e.media.title?.english || e.media.title?.romaji || e.media.title?.native,
      novel: e.media.format === 'NOVEL',
      volumes: toNumber(e.media.volumes),
      volumesRead: toNumber(e.progressVolumes),
      status: e.status,
      score: toNumber(e.score),
      scale: 100,
      libraries: e.libraries
    });
    if (!title) continue;
    if (chaptersOnly(title, toNumber(e.progress))) chapters++;
    titles.push(title);
  }

  return {
    titles,
    videos,
    libraries: [...libraries.values()],
    warnings: chapters ? [{ code: 'chaptersOnly', file: username }] : []
  };
}

export default {
  id: 'anilist',
  group: 'trackers',
  ns: 'importTrackers',
  input: 'username',
  fetchRemote
};
