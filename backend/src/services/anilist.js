import { fetchJson } from './providerHttp.js';
import { htmlToText } from './bookMetadata.js';

// AniList (free, no key; https://docs.anilist.co). Rate-limited to ~90 requests a minute,
// so answers are cached and a batch match asks once per series.
const CACHE_MS = 30 * 60 * 1000;

const QUERY = `query ($search: String, $type: MediaType) {
  Page(perPage: 10) {
    media(search: $search, type: $type, isAdult: false, sort: SEARCH_MATCH) {
      id
      idMal
      status
      title { romaji english native }
      description(asHtml: false)
      startDate { year month day }
      coverImage { extraLarge large }
      genres
      tags { name rank isMediaSpoiler isGeneralSpoiler }
      staff(perPage: 8, sort: RELEVANCE) { edges { role node { name { full } } } }
    }
  }
}`;

// Same wording as MangaDex results, so status reads the same whichever source filled it.
const STATUS = {
  FINISHED: 'Completed',
  RELEASING: 'Ongoing',
  NOT_YET_RELEASED: 'Upcoming',
  CANCELLED: 'Cancelled',
  HIATUS: 'Hiatus'
};

function date({ year, month, day } = {}) {
  if (!year) return null;
  if (!month) return String(year);
  return [year, month, day].filter(Boolean).map((n, i) => (i ? String(n).padStart(2, '0') : n)).join('-');
}

// Staff whose role matches, in AniList's order of relevance, without repeats.
function staffNames(media, role) {
  const names = (media.staff?.edges || []).filter((e) => role.test(e.role || '')).map((e) => e.node?.name?.full);
  return [...new Set(names.filter(Boolean))].join(', ') || null;
}

function anilistResult(media, type) {
  const english = media.title?.english;
  const romaji = media.title?.romaji;
  const title = english || romaji || media.title?.native || 'Untitled';
  return {
    source: 'anilist',
    externalId: String(media.id),
    malId: media.idMal ? String(media.idMal) : null,
    title,
    subtitle: english && romaji && romaji !== english ? romaji : (media.title?.native || null),
    // Manga credit "Story", "Art" or "Story & Art"; anime credit a director.
    author: type === 'MANGA' ? staffNames(media, /story|original creator/i) : staffNames(media, /^director$/i),
    artists: type === 'MANGA' ? staffNames(media, /\bart\b/i) : null,
    series: title,
    releaseDate: date(media.startDate),
    // AniList blurbs end with "(Source: …)" credits; the first paragraphs are the blurb.
    overview: htmlToText(String(media.description || '').replace(/\(Source:[^)]*\)\s*$/i, '')),
    genres: media.genres || [],
    themes: (media.tags || [])
      .filter((t) => !t.isMediaSpoiler && !t.isGeneralSpoiler && t.rank >= 60)
      .slice(0, 6)
      .map((t) => t.name),
    publisher: null,
    status: STATUS[media.status] || null,
    coverUrl: media.coverImage?.extraLarge || media.coverImage?.large || null
  };
}

/** `type` is 'MANGA' or 'ANIME'. Adult titles are left out. */
export async function searchAniList(query, type) {
  const data = await fetchJson('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { search: query, type } }),
    cacheMs: CACHE_MS
  });
  return (data.data?.Page?.media || []).map((media) => anilistResult(media, type));
}

const ID = /^\d{1,10}$/;

// Keeps the AniList and MyAnimeList ids of a picked or matched AniList result, so imports
// from either list find the title exactly. They belong to a whole show or manga series, so
// every episode or volume of it gets them, as with a TMDB id (services/credits.js).
export async function rememberAniListIds(db, item, anilistId, malId = null) {
  const anilist = ID.test(String(anilistId || '')) ? String(anilistId) : null;
  if (!anilist) return;
  const mal = ID.test(String(malId || '')) ? String(malId) : null;
  const series = item.media_type !== 'movie' && item.series;
  if (series) {
    await db.run('UPDATE items SET anilist_id = ?, mal_id = COALESCE(?, mal_id) WHERE media_type = ? AND library_id = ? AND series = ?',
      [anilist, mal, item.media_type, item.library_id, item.series]);
  } else {
    await db.run('UPDATE items SET anilist_id = ?, mal_id = COALESCE(?, mal_id) WHERE id = ?', [anilist, mal, item.id]);
  }
}
