// Plex Media Server, read over its local API with the person's X-Plex-Token: every film and
// episode in its film and show libraries that was played (on the day it was last played) or
// started (where it stopped), and the ratings of films, shows and episodes. A token belongs
// to one account, so a managed or shared user brings their own. Films and shows match by
// the TMDB, IMDb and TVDB ids Plex's agents give them (the current agent's Guid list, or an
// older agent's guid), episodes by the show's ids and their season and episode numbers.

import crypto from 'crypto';
import { PlinthioError } from '../../../errors.js';
import { remoteError } from './_remote.js';
import { cleanText, starsFrom, toNumber } from '../model.js';
import { allPages, checkedKey, watchEntry } from './_video.js';

// Plex's metadata types.
const MOVIE = 1;
const SHOW = 2;
const EPISODE = 4;

// The agents that carry an outside id: the current one writes tmdb://949, older ones
// com.plexapp.agents.themoviedb://949?lang=en, and HAMA (anime) tvdb-81797.
const AGENTS = { tmdb: 'tmdb', themoviedb: 'tmdb', imdb: 'imdb', tvdb: 'tvdb', thetvdb: 'tvdb' };

function plexIds(item) {
  const ids = {};
  const guids = [...(Array.isArray(item.Guid) ? item.Guid.map((g) => g?.id) : []), item.guid];
  for (const guid of guids) {
    const m = /^(?:com\.plexapp\.agents\.)?([a-z]+):\/\/([^/?]+)/i.exec(String(guid || ''));
    if (!m) continue;
    let [, agent, id] = m;
    if (agent.toLowerCase() === 'hama') {
      const h = /^(tvdb|tmdb|imdb)\d?-(\w+)$/i.exec(id);
      if (!h) continue;
      [, agent, id] = h;
    }
    const kind = AGENTS[agent.toLowerCase()];
    if (kind && !ids[kind]) ids[kind] = id;
  }
  return ids;
}

const epochTime = (seconds) => {
  const s = toNumber(seconds);
  return s > 0 ? new Date(s * 1000).toISOString() : null;
};

// Worth taking: played, started or rated.
const used = (it) => toNumber(it.viewCount) > 0 || toNumber(it.viewOffset) > 0 || toNumber(it.userRating) > 0;

function watch(it) {
  const offset = toNumber(it.viewOffset) || 0;
  const duration = toNumber(it.duration);
  return {
    key: `plex:${it.ratingKey}`,
    played: toNumber(it.viewCount) > 0,
    lastPlayed: epochTime(it.lastViewedAt),
    seconds: offset / 1000,
    percent: duration ? (offset / duration) * 100 : null,
    rating: starsFrom(it.userRating, 10),
    libraries: [],
    path: cleanText(it.Media?.[0]?.Part?.[0]?.file, 2000)
  };
}

const titleOf = (it) => ({ title: cleanText(it.title), year: toNumber(it.year), altTitles: [cleanText(it.originalTitle)].filter(Boolean) });

export default {
  id: 'plex',
  group: 'video',
  ns: 'importVideo',
  input: 'server',
  auth: ['apiKey'],

  async fetchRemote({ server, apiKey, maxRows }) {
    if (!apiKey) throw remoteError('P515', 'Plex signs in with a token, not a password');
    const headers = { 'x-plex-token': checkedKey(apiKey), 'x-plex-product': 'Plinthio Import', 'x-plex-client-identifier': crypto.randomUUID() };
    const plex = (where, options = {}) => server.json(where, { ...options, headers: { ...headers, ...options.headers } });

    const identity = await plex('identity', { allow: [404] });
    if (!identity?.MediaContainer?.machineIdentifier) throw remoteError('P516', 'GET /identity answered without a machineIdentifier');
    const sections = (await plex('library/sections')).MediaContainer?.Directory;
    if (!Array.isArray(sections)) throw remoteError('P516', 'GET /library/sections answered without a Directory list');

    // A listing is the whole library, so each item becomes what's kept of it as its page arrives.
    const list = (section, type, pick) => allPages(async (start, size) => {
      const answer = (await plex(`library/sections/${encodeURIComponent(section.key)}/all`, {
        query: { type, includeGuids: 1, 'X-Plex-Container-Start': start, 'X-Plex-Container-Size': size }
      })).MediaContainer;
      if (!answer) throw remoteError('P516', 'A library listing answered without a MediaContainer');
      return { items: Array.isArray(answer.Metadata) ? answer.Metadata : [], total: toNumber(answer.totalSize) };
    }, (it) => it?.ratingKey, pick);

    const videos = [];
    let unnumbered = 0;
    const add = (entry) => {
      if (!entry.status && !entry.rating) return;
      videos.push(entry);
      if (videos.length > maxRows) throw new PlinthioError('P512');
    };
    for (const section of sections) {
      if (section?.type === 'movie') {
        const films = await list(section, MOVIE, (it) => used(it) && watchEntry({ ...watch(it), type: 'movie', ids: plexIds(it), ...titleOf(it) }));
        films.forEach(add);
      } else if (section?.type === 'show') {
        const shows = new Map();
        const listed = await list(section, SHOW, (s) => ({
          key: String(s.ratingKey),
          show: { type: 'show', ids: plexIds(s), ...titleOf(s) },
          rated: toNumber(s.userRating) > 0 && watch(s)
        }));
        for (const { key, show, rated } of listed) {
          shows.set(key, show);
          // Its episodes bring what was watched; the show itself only its rating.
          if (rated) add(watchEntry({ ...rated, ...show, played: false, seconds: 0, path: null }));
        }
        const episodes = await list(section, EPISODE, (it) => used(it) && {
          watch: watch(it),
          season: toNumber(it.parentIndex),
          episode: toNumber(it.index),
          showKey: String(it.grandparentRatingKey),
          showTitle: cleanText(it.grandparentTitle)
        });
        for (const it of episodes) {
          if (it.season === null || it.episode === null) {
            unnumbered++;
            continue;
          }
          const show = shows.get(it.showKey) || { type: 'show', ids: {}, title: it.showTitle, year: null, altTitles: [] };
          add(watchEntry({ ...it.watch, ...show, season: it.season, episode: it.episode }));
        }
      }
    }
    return { titles: [], videos, libraries: [], warnings: unnumbered ? [{ code: 'unnumbered', file: server.host }] : [] };
  }
};
