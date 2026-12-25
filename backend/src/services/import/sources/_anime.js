// What the anime and manga trackers have in common: one list entry per anime season (or cour)
// and one per manga or novel, a status in the tracker's words, a score and the days it was
// started and finished. myanimelist.js and anilist.js turn their own shapes into these
// arguments; this file turns them into the bundle's videos and titles.

import { cleanText, isoDate, starsFrom } from '../model.js';

// MyAnimeList's words (Kitsu's MAL-style files use them too), AniList's statuses, and the
// numbers older MAL files used → 'current' | 'completed' | 'dropped' | 'planned'. On hold is
// still under way, and a rewatch or reread was completed before.
const STATUS = {
  watching: 'current', reading: 'current', current: 'current', 1: 'current',
  onhold: 'current', paused: 'current', 3: 'current',
  completed: 'completed', repeating: 'completed', 2: 'completed',
  dropped: 'dropped', 4: 'dropped',
  plantowatch: 'planned', plantoread: 'planned', planning: 'planned', 6: 'planned'
};
export const trackerStatus = (v) => STATUS[String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')] || null;
const VIDEO_STATUS = { current: 'watching', completed: 'watched', dropped: 'dropped', planned: 'want' };
const BOOK_STATUS = { current: 'reading', completed: 'read', planned: 'want' };

// Kinds of anime entry: a film is one sitting, the rest are counted in episodes.
const FILM = new Set(['movie']);
// Only a series' own seasons are numbered on the server; an OVA or a special stays as it is.
const SEASONAL = new Set(['tv', 'tvshort', 'ona']);
const kindOf = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');

const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
// "Attack on Titan Season 2", "Kaguya-sama 2nd Season", "Dr. Stone: Second Season",
// "進撃の巨人 Season2". A part or cour after it ("Season 3 Part 2") starts partway through a
// season, so that title is left whole rather than marked from the season's first episode.
const SEASON_AT_END = [
  /^(.+?)[\s:–-]*\(?\bseason\s*(\d{1,2})\)?$/i,
  /^(.+?)[\s:–-]*\(?\b(\d{1,2})(?:st|nd|rd|th)\s+season\)?$/i,
  /^(.+?)[\s:–-]*\(?\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\)?$/i
];

export function seasonOf(title) {
  const text = String(title || '').trim();
  for (const pattern of SEASON_AT_END) {
    const m = pattern.exec(text);
    if (!m) continue;
    const season = ORDINALS[m[2].toLowerCase()] || Number(m[2]);
    if (season >= 1) return { base: m[1].trim(), season };
  }
  return null;
}

const uniqueTitles = (titles) => {
  const seen = new Set();
  return titles.map((t) => cleanText(t, 500)).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
};

// One anime list entry → a bundle video.
//   { key, ids: { mal, anilist }, titles: [preferred first], year, kind, episodes (the
//     entry's length), watched (episodes seen), status, score, scale, finished, libraries }
// A later season names its number in its title, so it's matched as that season of the show
// (by the title without the number, and without its own year, which is the show's later one).
// A completed entry counts its episodes, so a first season's finish doesn't mark the seasons
// after it.
export function animeVideo(e) {
  const status = VIDEO_STATUS[trackerStatus(e.status)] || null;
  const titles = uniqueTitles(e.titles);
  if (!titles.length && !e.ids?.mal && !e.ids?.anilist) return null;
  const kind = kindOf(e.kind);
  const video = {
    key: e.key,
    type: 'anime',
    ids: e.ids,
    title: titles[0] || null,
    altTitles: titles.slice(1),
    year: e.year || null,
    status,
    rating: starsFrom(e.score, e.scale),
    // MyAnimeList writes 0000-00-00 for a day it doesn't have, which isn't one.
    watches: status === 'watched' && isoDate(e.finished) ? [isoDate(e.finished)] : [],
    libraries: e.libraries || []
  };
  if (FILM.has(kind)) return video;

  const length = e.episodes > 0 ? e.episodes : null;
  const seen = e.watched > 0 ? Math.min(e.watched, length || e.watched) : 0;
  const count = status === 'watched' ? (length || seen || null) : seen;
  if (count) video.episodesWatched = count;

  const marked = SEASONAL.has(kind) || !kind ? titles.map(seasonOf) : [];
  const numbered = marked.find(Boolean);
  if (numbered) {
    video.season = numbered.season;
    if (numbered.season > 1) video.year = null;
    const names = uniqueTitles(titles.map((t, i) => (marked[i] ? marked[i].base : t)));
    video.title = names[0];
    video.altTitles = names.slice(1);
  }
  return video;
}

// "Overlord (Light Novel)" is the series Overlord.
const NOVEL_SUFFIX = /\s*\((?:light\s+)?novels?\)\s*$/i;

// One manga or novel list entry → a bundle title for the whole series, read up to a volume.
//   { key, title, novel, volumes (the series' count), volumesRead, status, score, scale,
//     libraries }
// A completed series with no volume count of its own counts the series' volumes.
export function mangaTitle(e) {
  const title = cleanText(String(e.title || '').replace(NOVEL_SUFFIX, ''), 500);
  if (!title) return null;
  const status = trackerStatus(e.status);
  let read = e.volumesRead > 0 ? e.volumesRead : 0;
  if (!read && status === 'completed' && e.volumes > 0) read = e.volumes;
  return {
    key: e.key,
    title,
    series: title,
    mediaType: e.novel ? 'book' : 'manga',
    status: BOOK_STATUS[status] || null,
    volumesRead: read,
    rating: starsFrom(e.score, e.scale),
    libraries: e.libraries || []
  };
}

// Chapters read, but no volume: a chapter can't be placed in a volume, so nothing is marked.
export const chaptersOnly = (title, chaptersRead) => !title.volumesRead && title.status !== 'want' && chaptersRead > 0;
