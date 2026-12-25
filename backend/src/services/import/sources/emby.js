// Emby, read with the same client as Jellyfin (which began as a fork of it): every film and
// episode the person played, the ones started, favourite films and shows as a library, and
// their ratings, matched by TMDB, IMDb and TVDB ids. They sign in as themselves, or an admin
// brings an API key and names the user.

import { readMediaBrowser } from './_video.js';

export default {
  id: 'emby',
  group: 'video',
  ns: 'importVideo',
  input: 'server',
  auth: ['password', 'apiKey'],

  fetchRemote(ctx) {
    return readMediaBrowser('emby', ctx);
  }
};
