// What the media server sources share. Jellyfin and Emby are one API (Jellyfin forked from
// Emby), read with one client here; Plex has its own (plex.js). All three keep, per person and
// per film or episode, whether it was played, when last, where it was left and a rating.

import crypto from 'crypto';
import { PlinthioError } from '../../../errors.js';
import { remoteError } from './_remote.js';
import { cleanText, isoTime, starsFrom, toNumber } from '../model.js';

const PAGE = 500;
// Listings hold every film and episode the filter lets through, which can be many more than
// the import itself.
const MAX_LISTED = 500000;
const TICKS_PER_SECOND = 1e7;

// Both servers write UTC, Jellyfin and Emby sometimes without a zone, and "never" as year one.
export function utcTime(value) {
  const s = String(value || '').trim();
  if (!s) return null;
  const zoned = /T\d/.test(s) && !/(?:z|[+-]\d{2}:?\d{2})$/i.test(s) ? `${s}Z` : s;
  const time = isoTime(zoned);
  return time && time >= '1971' ? time : null;
}

// Keys and tokens go into a header, some of them inside quotes.
export function checkedKey(key) {
  if (!/^[\x21-\x7e]{1,500}$/.test(key) || key.includes('"')) throw remoteError('P515', 'The key has characters no key has');
  return key;
}

// Every entry of a listing: fetchPage(start, size) → { items, total }. A short page ends it,
// and so does a page with nothing new, which is what a server ignoring the offset answers.
// pick(item) is what's kept of each entry as its page arrives (nothing, when it's falsy), so a
// large library isn't held whole.
export async function allPages(fetchPage, idOf, pick = (it) => it) {
  const out = [];
  const seen = new Set();
  for (let start = 0; ;) {
    const { items, total } = await fetchPage(start, PAGE);
    let fresh = 0;
    for (const it of items) {
      const id = idOf(it);
      if (id === undefined || id === null || seen.has(id)) continue;
      seen.add(id);
      fresh++;
      const kept = pick(it);
      if (kept) out.push(kept);
    }
    if (seen.size > MAX_LISTED) throw new PlinthioError('P512');
    start += items.length;
    if (items.length < PAGE || !fresh || (total !== null && start >= total)) return out;
  }
}

// One film or episode as the bundle has it. A played one is watched on the day it was last
// played (the servers keep only the last); one started has its place, in seconds and as a
// share, so it lands even where this server doesn't know the file's length yet.
export function watchEntry({ played, lastPlayed, seconds, percent, ...entry }) {
  const out = { ...entry, status: null, watches: [], position: null };
  if (played) {
    out.status = 'watched';
    if (lastPlayed) out.watches = [lastPlayed];
  } else if (seconds > 0) {
    out.status = 'watching';
    out.position = { seconds, percent, updatedAt: lastPlayed };
  }
  return out;
}

const isWatchEntry = (v) => v.status || v.rating || v.libraries.length;

// ── Jellyfin and Emby ─────────────────────────────────────────────────────────────────

const CLIENT = 'Plinthio Import';
const FIELDS = 'ProviderIds,ProductionYear,OriginalTitle,Path';
const IDS_PER_ASK = 100;

// ProviderIds as the bundle names them; the AniList plugin adds its own.
function providerIds(map) {
  const ids = {};
  for (const [name, value] of Object.entries(map || {})) {
    const kind = name.toLowerCase();
    if (['tmdb', 'imdb', 'tvdb', 'anilist'].includes(kind)) ids[kind] = String(value);
  }
  return ids;
}

// What's read of an item, taken as its page arrives rather than the whole record.
const slim = (it) => ({
  Id: it.Id,
  Type: it.Type,
  Name: cleanText(it.Name),
  OriginalTitle: cleanText(it.OriginalTitle),
  ProductionYear: toNumber(it.ProductionYear),
  ProviderIds: providerIds(it.ProviderIds),
  Path: cleanText(it.Path, 2000),
  RunTimeTicks: toNumber(it.RunTimeTicks),
  SeriesId: it.SeriesId,
  SeriesName: cleanText(it.SeriesName),
  ParentIndexNumber: toNumber(it.ParentIndexNumber),
  IndexNumber: toNumber(it.IndexNumber),
  UserData: {
    Played: it.UserData?.Played,
    LastPlayedDate: it.UserData?.LastPlayedDate,
    PlaybackPositionTicks: toNumber(it.UserData?.PlaybackPositionTicks),
    PlayedPercentage: toNumber(it.UserData?.PlayedPercentage),
    Rating: toNumber(it.UserData?.Rating)
  }
});

// Jellyfin 12 takes only the Authorization header (10.11 can already be set that way); Emby
// reads its own two headers. A fresh device id per import keeps its sign-in apart from the
// person's own apps, and signing out removes it.
function authHeaders(flavor, deviceId, token) {
  const about = `Client="${CLIENT}", Device="Plinthio", DeviceId="${deviceId}", Version="1.0"`;
  if (flavor === 'jellyfin') return { authorization: `MediaBrowser ${about}${token ? `, Token="${token}"` : ''}` };
  return { 'x-emby-authorization': `Emby ${about}`, ...(token ? { 'x-emby-token': token } : {}) };
}

async function findServer(server, sourceId) {
  const info = await server.json('System/Info/Public', { allow: [404] });
  if (info?.Id && info?.Version) return { info, base: '' };
  // Behind some reverse proxies Emby answers only under /emby/.
  if (sourceId === 'emby' && !info) {
    const under = await server.json('emby/System/Info/Public', { allow: [404] });
    if (under?.Id && under?.Version) return { info: under, base: 'emby/' };
  }
  throw remoteError('P516', 'GET /System/Info/Public answered without an Id and Version');
}

// Whose history: the person signed in, or with a key from the dashboard, the user named.
async function whoseHistory(call, username) {
  if (username) {
    const users = await call('Users');
    if (!Array.isArray(users)) throw remoteError('P516', 'GET /Users did not answer with a list');
    const user = users.find((u) => String(u?.Name || '').toLowerCase() === username.toLowerCase());
    if (!user?.Id) throw remoteError('P519', 'No user of that name on the server');
    return user;
  }
  const me = await call('Users/Me', { allow: [400, 404] });
  if (!me?.Id) throw remoteError('P515', 'A key from the dashboard needs the username whose history to import');
  return me;
}

export async function readMediaBrowser(sourceId, { server, apiKey, username, password, maxRows }) {
  const { info, base } = await findServer(server, sourceId);
  // Each server's own name decides, so a Jellyfin chosen as Emby (or the other way) still works.
  const flavor = /jellyfin/i.test(info.ProductName || '') ? 'jellyfin' : 'emby';
  const deviceId = crypto.randomUUID();
  let token = apiKey ? checkedKey(apiKey) : null;
  let user = null;
  if (!token) {
    const answer = await server.json(`${base}Users/AuthenticateByName`, {
      method: 'POST',
      headers: authHeaders(flavor, deviceId),
      json: { Username: username || '', Pw: password || '' }
    });
    if (typeof answer?.AccessToken !== 'string' || !answer.User?.Id) throw remoteError('P516', 'POST /Users/AuthenticateByName answered without a token');
    token = checkedKey(answer.AccessToken);
    user = answer.User;
  }
  const headers = authHeaders(flavor, deviceId, token);
  const call = (where, options = {}) => server.json(`${base}${where}`, { ...options, headers: { ...headers, ...options.headers } });

  try {
    user ||= await whoseHistory(call, username);
    // Jellyfin's current API lists a user's items at /Items?userId= (its /Users/{id}/Items is
    // deprecated); Emby's is under /Users.
    const userId = encodeURIComponent(user.Id);
    const listing = flavor === 'jellyfin' ? { where: 'Items', query: { userId: user.Id } } : { where: `Users/${userId}/Items`, query: {} };
    const ask = async (query) => {
      const answer = await call(listing.where, { query: { ...listing.query, Fields: FIELDS, EnableImages: false, EnableTotalRecordCount: true, ...query } });
      if (!Array.isArray(answer?.Items)) throw remoteError('P516', 'The item listing answered without Items');
      return answer;
    };
    const list = (query) => allPages(async (start, size) => {
      const answer = await ask({ Recursive: true, SortBy: 'SortName', SortOrder: 'Ascending', ...query, StartIndex: start, Limit: size });
      return { items: answer.Items, total: toNumber(answer.TotalRecordCount) };
    }, (it) => it?.Id, slim);

    const items = new Map();
    const favourites = new Set();
    for (const it of await list({ IncludeItemTypes: 'Movie,Episode', IsPlayed: true })) items.set(it.Id, it);
    for (const it of await list({ IncludeItemTypes: 'Movie,Episode', Filters: 'IsResumable' })) items.set(it.Id, it);
    for (const it of await list({ IncludeItemTypes: 'Movie,Series', Filters: 'IsFavorite' })) {
      if (!items.has(it.Id)) items.set(it.Id, it);
      favourites.add(it.Id);
    }

    // Episodes carry their own ids; the show's come from the series.
    const series = new Map([...items.values()].filter((it) => it.Type === 'Series').map((it) => [it.Id, it]));
    const missing = [...new Set([...items.values()].map((it) => it.SeriesId).filter((id) => id && !series.has(id)))];
    for (let i = 0; i < missing.length; i += IDS_PER_ASK) {
      for (const s of (await ask({ Ids: missing.slice(i, i + IDS_PER_ASK).join(',') })).Items) if (s?.Id) series.set(s.Id, slim(s));
    }

    const favouritesKey = `${sourceId}:favorites`;
    const showOf = (s, fallbackName) => {
      const ids = providerIds(s?.ProviderIds);
      return {
        type: ids.anilist ? 'anime' : 'show',
        ids,
        title: cleanText(s?.Name) || cleanText(fallbackName),
        year: toNumber(s?.ProductionYear),
        altTitles: [cleanText(s?.OriginalTitle)].filter(Boolean)
      };
    };
    const videos = [];
    let unnumbered = 0;
    // A show rated but not a favourite only turns up as an episode's series.
    for (const s of series.values()) if (!items.has(s.Id) && toNumber(s.UserData?.Rating) > 0) items.set(s.Id, s);
    for (const it of items.values()) {
      const data = it.UserData || {};
      const ticks = toNumber(data.PlaybackPositionTicks) || 0;
      const runtime = toNumber(it.RunTimeTicks);
      const watch = {
        key: `${sourceId}:${it.Id}`,
        played: data.Played === true,
        lastPlayed: utcTime(data.LastPlayedDate),
        seconds: ticks / TICKS_PER_SECOND,
        percent: toNumber(data.PlayedPercentage) ?? (runtime ? (ticks / runtime) * 100 : null),
        rating: starsFrom(data.Rating, 10),
        libraries: favourites.has(it.Id) ? [favouritesKey] : [],
        path: cleanText(it.Path, 2000)
      };
      let entry;
      if (it.Type === 'Movie') {
        const ids = providerIds(it.ProviderIds);
        delete ids.anilist;
        entry = watchEntry({ ...watch, type: 'movie', ids, title: cleanText(it.Name), year: toNumber(it.ProductionYear), altTitles: [cleanText(it.OriginalTitle)].filter(Boolean) });
      } else if (it.Type === 'Series') {
        // Its episodes bring what was watched; the show itself only its rating and the favourite.
        entry = watchEntry({ ...watch, ...showOf(it), played: false, seconds: 0, path: null });
      } else if (it.Type === 'Episode') {
        const season = toNumber(it.ParentIndexNumber);
        const episode = toNumber(it.IndexNumber);
        if (season === null || episode === null) {
          unnumbered++;
          continue;
        }
        entry = watchEntry({ ...watch, ...showOf(series.get(it.SeriesId), it.SeriesName), season, episode });
      } else continue;
      if (!isWatchEntry(entry)) continue;
      videos.push(entry);
      if (videos.length > maxRows) throw new PlinthioError('P512');
    }
    return {
      titles: [],
      videos,
      libraries: favourites.size ? [{ key: favouritesKey, name: null, file: server.host }] : [],
      warnings: unnumbered ? [{ code: 'unnumbered', file: server.host }] : []
    };
  } finally {
    // The token this import signed in for isn't left behind on the other server.
    if (!apiKey) await server.request(`${base}Sessions/Logout`, { method: 'POST', headers }).catch(() => {});
  }
}
