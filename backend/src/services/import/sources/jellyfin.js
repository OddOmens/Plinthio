// Jellyfin, read over its API: every film and episode the person played (with the day it
// was last played), the ones started (with where they stopped), favourite films and shows
// as a library, and their ratings. Films and shows match by their TMDB, IMDb, TVDB or AniList
// ids, episodes by the show's ids and their season and episode numbers. They sign in as
// themselves, or an admin brings a key from the dashboard and names the user.

import { readMediaBrowser } from './_video.js';

export default {
  id: 'jellyfin',
  group: 'video',
  ns: 'importVideo',
  input: 'server',
  auth: ['password', 'apiKey'],

  fetchRemote(ctx) {
    return readMediaBrowser('jellyfin', ctx);
  }
};
