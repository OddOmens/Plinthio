# API

The web app is built entirely on Plinthio's own REST API, so anything it does, a script can
do. Everything is JSON under `/api`.

## Authentication

| Method | How | Use it for |
| --- | --- | --- |
| API key | `X-API-Key: plinthio_…` | Scripts, dashboards, Home Assistant |
| API key over HTTP Basic | `Authorization: Basic base64(username:key)` | Apps that only do username/password: OPDS readers, Mihon |
| Session token | `POST /api/auth/login` → `{ token }` (or, with two-factor on, `{ twoFactorRequired, challenge }` and then `POST /api/auth/login/2fa` with `{ challenge, code }` or `{ challenge, recoveryCode }`), then `Authorization: Bearer <token>` | The web app. Lasts 7 days, renewed by `POST /api/auth/refresh` (a session token only: an API key can't be exchanged for one). Each sign-in is a device of its own, listed by `GET /api/auth/sessions` and signed out on its own |
| Media token | `POST /api/auth/media-token` → `{ mediaToken }`, then `?token=<mediaToken>` | URLs that can't carry headers (`<img>`, `<video>`). Only accepted on `/api/media/*`, valid 24 h |
| Komga session cookie | Set by `/api/v1` and `/api/v2` after a key sign-in | Mihon's tracker. Only honoured on those paths |
| kosync headers | `x-auth-user: <username>`, `x-auth-key: md5(key)` | KOReader. Only on `/api/kosync` |

An API key acts as its owner, with their role, content limit and Kids Mode. A session token
in a URL is refused, as is a media token in a header (P102).

```bash
KEY=plinthio_...
curl -H "X-API-Key: $KEY" "http://plinthio:8088/api/items?mediaType=manga&progress=in_progress"
```

## Errors

Every error is JSON with a code:

```json
{ "error": "The media file is missing from disk", "code": "P301" }
```

Admins also get `detail` with the underlying cause. `GET /api/errors` returns the whole
catalog (no sign-in needed). See [Error codes](error-codes.md).

## Rate limits

| Scope | Limit |
| --- | --- |
| `/api/auth/login`, `/api/auth/login/2fa` | 10 failed attempts per 15 min per address |
| two-factor codes at `/api/auth/login/2fa` | 10 wrong per 15 min per account (home and away counted separately), then held for 15 min, doubling each time |
| password confirmations (`PATCH /users/password`, `POST /keys`, `/auth/2fa/*`) | 10 wrong per 15 min per account, then held the same way |
| `/api/metadata/search`, `/api/metadata/details` | 30 and 60 per minute per account (editors and admins unlimited) |
| rest of `/api/auth` | 60 per 15 min |
| general API | 600 per minute |
| `/api/media`, `/api/opds`, `/api/v1`, `/api/v2`, `/api/kosync` | 1200 per minute |
| backups | 6 per 15 min |

A limited request gets HTTP 429 with P005 (or P108 for sign-in and password confirmations).
Behind a reverse proxy, set `TRUST_PROXY` so limits are per client rather than shared.

## Calling the API from another website

Browsers only let a page on another site read the API if `CORS_ORIGIN` names it (see
[Configuration](configuration.md)); by default none may. Scripts and apps aren't browsers and
are unaffected. Session tokens go in the `Authorization` header and say `"typ": "session"`;
a media token (`?token=` on `/api/media` URLs) can only `GET`.

## Routes

Roles: **V** any signed-in user, **E** editor or admin, **A** admin. "Visible" means the
response respects hidden titles, missing files, content limits and Kids Mode for the caller.

### Sign-in and account

| Route | Who | |
| --- | --- | --- |
| `GET /auth/setup-status` · `POST /auth/setup` | public | First-run wizard (only while no users exist, only from the home network, and only when the server is addressed by IP or a home-network name). `access: { remoteAccess, tailscaleIsHome, require2faOutside }` sets Admin → Network |
| `POST /auth/login` · `GET /auth/me` · `POST /auth/refresh` | public / V | Sign in, who am I, renew. From outside the home network every refused sign-in is the same 401 P107 with one message and `away: true`, whatever the reason; the reason is kept in the sign-in history |
| `POST /auth/media-token` | V | Media token for URLs |
| `POST /auth/sign-out-everywhere` | V (session only, not API keys) | Revoke every token for your account and delete its API keys. Returns `apiKeysRevoked` |
| `GET /auth/sessions` | V (session only, not API keys) | Your signed-in devices, most recently used first: `{ sessions: [{ id, name, description, client, network, ip, via, createdAt, lastSeenAt, current }], currentIsLegacy }`. Each sign-in is its own session, and its session and media tokens carry the session's id as `sid`. `description` is worked out from the device's user agent (`Safari on iPhone`, `Plinthio for Google TV`); `client` is `browser`, `ios-app`, `tv-app`, `android-app`, `desktop-app`, `server-app` or `other`; `network` is `home`, `tailscale` or `outside` as of its last use; `via` is how it signed in (`password`, `two-factor`, `code`, `setup`, or `null` for a sign-in from before devices were listed). `current` marks the device asking. `currentIsLegacy` is `true` when the asking token is from before devices were listed: it gets a session when it's renewed with `POST /auth/refresh` (renewing the same old token again gives the same session, and signing that session out ends the old token too). Last use is noted at most every five minutes. A session idle for longer than a token lasts (plus a day) drops off the list |
| `PATCH /auth/sessions/:id` | V (session only, not API keys) | Name one of your devices: `{ name }`, up to 40 characters; `null` or an empty name clears it (a device signed in with a code starts with the name it gave). Returns `{ session }`. P001 for a name that's too long, P002 for a device that isn't yours |
| `DELETE /auth/sessions/:id` | V (session only, not API keys) | Sign one of your devices out: its tokens, media tokens included, stop working at once with the same P101 a signed-out token gets. Signing out the device asking is allowed (the app then signs out). Returns `{ ok: true }`; P002 for a device that isn't yours |
| `POST /auth/sessions/sign-out-others` | V (session only, not API keys) | Sign out every device but this one. Returns `{ count }`. API keys are untouched |
| `POST /auth/login/2fa` | public | Second step of a two-factor sign-in: `{ challenge, code }` or `{ challenge, recoveryCode }`. Five tries per challenge (P111, then P113); ten wrong codes for one account hold it (P108) |
| `POST /auth/device/start` · `/device/poll` | public | Sign a TV in with a code instead of a password. A server that can do this says `deviceSignIn: true` in `GET /health`, so an app knows before offering it. `start` takes `{ deviceName? }` and returns `code` (eight characters, to show on screen), `deviceToken` (the device's own secret), `expiresIn` and `interval` (seconds) and `verifyPath` (the web app's page for entering the code). The device then sends `{ deviceToken }` to `poll` every `interval` seconds: `{ status: "pending" }` while it waits, `{ status: "denied" }` if it was refused, and once approved `{ status: "approved", token, mediaToken, user }`, an ordinary session, given once. P114 when the code has expired or been used. A device outside the home is held to the same rules as a sign-in from there (P109, P110, P112) |
| `POST /auth/device/lookup` · `/device/approve` · `/device/deny` | V (session only, not API keys) | Answer a code from the account it should sign in. All take `{ code }`. `lookup` returns `deviceName`, `where` (`home`, `tailscale` or `outside`) and `expiresIn` without answering it. A wrong or expired code is P114; ten wrong codes hold code entry for that account (P108) |
| `GET /auth/access` | public | Whether this device is home, Tailscale or outside, and whether it may sign in from there |
| `GET /auth/2fa` · `POST /auth/2fa/setup` · `/2fa/enable` · `/2fa/disable` · `/2fa/recovery-codes` | V (session only, not API keys) | Two-factor for your own account: status (`neededAway`: the server requires it away from home and this account may be used there), start with `{ password }` (returns the `otpauth://` link and key; P107 for a wrong password), confirm with `{ code }` (this signs out every other session and returns a fresh `token` and `mediaToken` for this one), turn off or make new backup codes with `{ password, code }` (or `recoveryCode`) |
| `PATCH /users/preferences` | V | Your preferences (merged, not replaced; any keys, up to 64 KB in all). `hiddenLibraries` (media folder ids) and `hideKids` (true/false) hide whole media folders and kids content from you (also listed by `GET /hidden`). `navigation` is your side bar and top bar layout, sent whole: `{ version: 2, order, hidden, collapsed, topbar: { hidden } }` (see `GET /nav`); it's saved with `version: 2`, old section ids sent without it are mapped, unknown ids are dropped, a wrong shape is a 400, `null` clears it. `layoutMode` (`topnav`, `sidebar`), `pageWidth` (`full`, `contained`) and `shelfCardStyle` (`poster`, `title`, `detailed`, `list`) must be one of those values; `accentTheme` and `pauseScreen` take any short id; `null` clears any of them |
| `PATCH /users/password` | V (session only, not API keys) | `{ currentPassword, newPassword, revokeApiKeys? }`. Signs out every session. API keys are kept unless `revokeApiKeys` is `true`; the answer has `apiKeys` (how many remain) and `apiKeysRevoked`. A wrong current password is P107 |
| `POST /users/avatar` · `DELETE /users/avatar` · `GET /users/:id/avatar` | V | Profile picture. Reading one needs no sign-in (an `<img>` can't send one), but a home-only server refuses it from outside |
| `GET /keys` · `POST /keys` · `DELETE /keys/:id` | V (session only, not API keys) | Your API keys. Making one takes `{ name, password }` (your account password; P107 if it's wrong or missing) and returns the key once |

### Titles and media folders

| Route | Who | |
| --- | --- | --- |
| `GET /nav` (`?fresh=1` skips the short cache) | V | What the side bar shows, for you. `lists: [{ id, name, type, category, count, pinnedHome }]` are your own libraries (`type` is `readlist`, `smart` or `collection`; `count` is visible titles plus titles not on the server; `pinnedHome` is whether it's a row on Home). A smart list's `count` is `null` until it has been counted in the background; `pendingCounts: true` means asking again shortly gives fresher ones. `mediaTypes: { <mediaType>: count }` counts what Home shows: a series once, a title outside one on its own; visible titles only. `libraries: [{ id, name, type, mediaType, count }]` are the media folders, counted the same way (ones you've hidden left out); the side bar no longer lists them, but they're still sent. Also `navigation: { version, order, hidden, collapsed, topbar: { hidden }, source }` (the layout in effect: `source` is `user`, `admin` or `default`), `defaults: { order, hidden, topbar }` (the admin's, else the built-in) and `userCanChange` (false: the admin's layout is used and a personal one is ignored; `collapsed` stays personal). Section ids: `browse` and `libraries` (your own libraries). A layout saved by 1.17.0 or earlier, without `version: 2`, used `browse`, `libraries` (then the media folders), `lists`, `collections` and `you`: `lists` and `collections` are read as `libraries` (hidden only if both were), and the old `libraries` and `you` are dropped. Top bar tab ids: `all`, the media types, `lists` (the Libraries page), `live`. Counts are cached per person for 30 seconds |
| `GET /nav/defaults` · `PUT /nav/defaults` `{ order, hidden, topbar: { hidden }, userCanChange }` | A | Everyone's default navigation layout, and whether people may change their own. Unknown ids are dropped, the order is completed with any missing sections, a wrong shape is P001. Returns `{ defaults }` |
| `GET /libraries` | V | Media folders with item counts. A Kids Mode or content-limited account gets only the media folders it can see something in, counted by what it can see |
| `POST /libraries` · `DELETE /libraries/:id` · `POST /libraries/:id/scan` · `GET /libraries/browse` | A | Manage media folders and scans |
| `PATCH /libraries/:id` `{ kidsAllowed, ignoreMissingMetadata }` | E | Kids Mode for a whole media folder; stop flagging its missing posters and details |
| `GET /items` | V | Visible titles. Filters: `libraryId`, `mediaType`, `author`, `series`, `search`, `searchIn` (`all` by default: title, author, series, description, genres, themes, cast and artists, publisher, ISBN; or just `title`, `author` (author, narrators and artists) or `series`), `progress` (`unread`, `in_progress`, `finished`, `skipped`), `genre`, `addedWithinDays`, `sort` (`title` A to Z ignoring case, `added` newest first, `release` newest first, `recent` last opened first; titles with no date or progress come last), `order` (`asc` or `desc`, flips the sort), `limit`, `offset`. Each title includes `release_date` |
| `GET /items/:id` · `/items/:id/extras` · `/credits` · `/collection` · `/chapters` | V | One title, its extras, TMDB credits and facts, its collection, audiobook or video chapters. A title gives `companion` (its linked edition's id and type), `custom_fields` (Calibre columns), `locked_fields` and `metadata_updated_at` (see [Editing metadata](#editing-metadata)); chapters give `source` (`file`, `manual`, `audible`) |
| `GET /items/:id/companion` · `POST /items/:id/companion/handoff` `{ percent? }` | V | The linked ebook or audiobook, with the mapped position; carry your place to it |
| `PUT /items/:id/companion` `{ itemId }` · `DELETE /items/:id/companion` · `POST /items/companions/match` | E | Link, unlink, link every matching pair. P510 when either is already linked |
| `PUT /items/:id/chapters` `{ chapters: [{ title, start }] }` · `DELETE /items/:id/chapters` · `POST /items/:id/chapters/audible` `{ asin?, region?, offset?, preview? }` | E | Fix an audiobook's chapters. Without an ASIN, Audible matches to pick from. P405 when none are found |
| `GET /items/series` · `/items/series/:name?library=&type=` | V | Series list and one series (volumes, counts, next volume). A series also gives `age_rating` and `language` when every entry has the same one (otherwise `null`), `lockedFields` (fields locked on any entry) and `metadata_updated_at` (the newest of its entries') |
| `POST /items/series/:name/mark-read` · `/mark-unread` | V | Whole series |
| `GET /items/genres` · `/items/authors` · `/items/folders` | V | Filter data and disk folders |
| `POST /items/:id/hide` · `/unhide` (`{ global: true }` for admins) | V / A | Hide for yourself, or for everyone |
| `GET /hidden` | V | Everything you've hidden, for apps to sync: `{ libraries, hideKids, series: [{ id, name, libraryId, libraryName, count, createdAt }], authors: [same], titles: [{ id, title, author, series, libraryId, mediaType, hiddenAt }], version }`. Sent with `ETag: "<version>"`; with `If-None-Match` it answers 304 when nothing changed. Any change, from any device, gives a new version |
| `POST /hidden/series` · `POST /hidden/authors` | V | Hide a series or an author: `{ name, libraryId? }` (no `libraryId` = every media folder). Matches any capitalisation and stores the spelling used on the server. 201 with `{ rule }`, or 200 if already hidden; 404 for a name you can't see |
| `DELETE /hidden/series/:id` · `DELETE /hidden/authors/:id` | V | Show it again. Or send `DELETE /hidden/series` (or `/authors`) with `{ name, libraryId? }`. 404 if it wasn't hidden |
| `POST /hidden/titles` (`{ itemId }`) · `DELETE /hidden/titles/:itemId` | V | Hide or show one title (the same as `/items/:id/hide` and `/unhide`) |
| `GET /items/hidden` | V | What you've hidden (never a title an admin has hidden from everyone, unless you're an admin) |
| `GET /series/:libraryId/:name/settings` · `PUT` | V / E | Series name, reading direction, age rating. A series the account can see no title of answers with the defaults, like one that doesn't exist |
| `GET /kids` · `GET /kids/status` · `POST /kids/titles` · `DELETE /kids/titles/:id` | E | Kids Mode series and titles |

### Progress, bookmarks, ratings

| Route | Who | |
| --- | --- | --- |
| `GET /progress/continue` | V | Continue row |
| `GET /progress/:itemId` · `POST /progress/:itemId` | V | Read or save a position (`currentTime`/`duration`, or `currentPage`/`totalPages`, or `isFinished`; `cfi` for EPUB; `playbackRate` for audio). Saving needs a title that exists and that the account may see (404 otherwise) |
| `POST /progress/finish` `{ itemIds, finished }` | V | Mark several finished or not started (mark read up to here) |
| `POST /progress/skip` `{ itemIds, skipped }` | V | Skip or unskip volumes |
| `GET /bookmarks/:itemId` · `POST /bookmarks` · `PATCH`/`DELETE /bookmarks/:id` | V | Bookmarks and notes, on titles that exist and that the account may see. Up to 500 per title; title 300 characters, note 5000 |
| `GET /highlights/:itemId` · `POST /highlights` · `PATCH`/`DELETE /highlights/:id` | V | EPUB highlights: `cfiRange`, `text`, `color` (yellow, green, blue, pink, orange), optional `note`. Each person sees only their own |
| `GET /ratings/:itemId` · `PUT` `{ rating }` · `DELETE` | V | Your stars, the community average and TMDB's score (as enabled) |
| `POST /activity/start` · `/end` · `GET /activity/me` · `GET /activity/admin` | V / A | Reading and watching sessions (`start` answers 404 for a title that doesn't exist or that the account may not see), sign-in history (a failed sign-in's `reason`: `P107`, `unknown_user`, `P103`, `P110`, `P112` or `P111`) |
| `GET /stats/me` · `GET /stats/admin` | V / A | Statistics |
| `GET /stats/recap?period=day\|month\|year\|range\|all&year=&month=&day=&start=&end=&tz=` | V | Your play history report, the server's (counts only, no names) and, if you share, the comparison. A range takes `start` and `end` (`YYYY-MM-DD`, both included, up to about ten years). `tz` is minutes east of UTC |
| `GET /stats/recap/admin?…&userId=` | A | The server's (or one account's) report and every account's totals |
| `GET /stats/breakdown?…&group=title\|series\|author\|genre\|type\|user&type=&q=&sort=&dir=&offset=&limit=` | V / A | The history as a table (`limit` up to 5000). Your own; admins get everyone's, or one account's with `userId`, and may group by `user` |

### Media (accept `?token=` media tokens)

| Route | |
| --- | --- |
| `GET /media/cover/:id?w=` · `/media/still/:id` | Cover thumbnails (WebP) or original (`raw=true`); episode stills |
| `GET /media/stream/:id` | Audio, with byte ranges |
| `GET /media/manga/:id/pages` · `/media/manga/:id/page/:index` | Page list and page images (0-based) for comics, manga and PDFs |
| `GET /media/book/:id/file` | The EPUB or PDF file itself |
| `GET /media/book/:id/epub` | The book as EPUB: the file itself, or a copy converted from MOBI, AZW3 or FB2 (P313 without a converter, P314 when it fails) |
| `GET /media/video/:id/playback-info?clientHevc=&videoCodecs=&audioCodecs=&audioChannels=` | Mode (direct, remux, transcode), tracks, qualities. Apps that aren't browsers send `videoCodecs`, the full list of video codecs the device decodes (`h264`, `hevc`, `av1`, `vp9`, `vp8`, comma-separated); anything else is converted. `audioCodecs` (`aac`, `ac3`, `eac3`, `mp3`, `flac`, `alac`, …) and `audioChannels` (1–8) do the same for audio: AAC, AC-3, E-AC-3, MP3, FLAC and ALAC the device plays are copied, the rest becomes AAC with up to that many channels (at most 5.1). `hdr` is `hdr10`, `hlg`, `dolbyvision` or null (conversions are tone mapped to SDR). `transcodeQualities` lists every size a conversion offers. `burnInSubtitles: [{ index, codec, language, title, forced }]` are picture subtitles, which can only be drawn into the picture (`burn=` below). `compatCopy: true` means a converted copy will be played: add `copy=1` to the stream and HLS URLs. `compat` is the copy's state (below) |
| `GET /media/video/:id/stream?copy=` | Direct play, with byte ranges |
| `GET /media/video/:id/hls/master.m3u8?audio=&burn=&clientHevc=&videoCodecs=&audioCodecs=&audioChannels=&copy=` (+ variant playlists and segments, which carry the same query) · `POST …/hls/stop` | HLS. Variant playlists are `hls/<quality>-a<audio>[-s<burn>]/media.m3u8`, e.g. `1080p-a1` or `720p-a0-s2`; `burn=N` draws picture subtitle `N` in and always converts. A conversion's playlist lists the whole title (VOD) from the start, so any segment can be asked for: the server converts from there. Qualities: `2160p` and `1440p` (hardware encoding only), `1080p`, `720p`, `480p`, or `source` for a remux |
| `GET /media/video/:id/compat` · `POST` · `DELETE` (A) | A title's [converted copy](administration.md#converted-copies): `{ status: none\|queued\|running\|done\|failed, progress, error, errorCode, eligible, canRequest }`. `POST` queues one (202), or tries a failed one again; admins, or everyone when the admin allows it (P312 otherwise). P310 when the video needs no copy, P311 at the size limit. `DELETE` cancels a conversion or deletes the copy |
| `GET /media/video/:id/subtitles/:track.vtt` | Subtitles as WebVTT |
| `GET /media/video/:id/trickplay/index.json` · `sheet_N.jpg` | Scrub previews (index is 204 when the file has none) |
| `GET /media/video/:id/markers` · `PUT` (E) | Intro and credits ranges |
| `GET /media/music/:id/stream?bitrate=&codecs=` | A song: the file with byte ranges when `codecs` (default `mp3,aac,flac,opus,vorbis,pcm`) includes its codec and no lower `bitrate` (96–320 kbps) is asked for; otherwise AAC in M4A, converted once and kept. `X-Plinthio-Play-Method: direct\|transcode` says which. `GET …/info` is the same decision as JSON |
| `GET /media/live/:id/index.m3u8` (+ the signed `p?u=…&s=…` links inside it) · `GET /media/live/:id/logo` | Live TV channel stream and logo, through the server |

### Music

Songs are items with `media_type: "music"`; these routes give the album and artist view of them.
Albums are `al…` ids, artists `ar…`. Covers come from `/media/cover/:coverId`.

| Route | |
| --- | --- |
| `GET /music/home` | `{ counts, recentlyAdded, recentlyPlayed, mostPlayed, rediscover, topArtists }` for this account |
| `GET /music/albums?libraryId=&q=&genre=&artistId=&sort=&offset=&limit=` | `{ items, hasMore }`. `sort`: `title`, `artist`, `added`, `released`, `played`, `plays`, `random` |
| `GET /music/albums/:id` | `{ album, tracks }`, tracks in disc and track order (`:id` may be a song's id) |
| `GET /music/artists?all=1` · `GET /music/artists/:id` · `GET /music/artists/by-name?name=` | Album artists (`all=1` adds featured artists); one artist: `{ artist, albums, appearsOn, topTracks }` |
| `GET /music/artists/:id/tracks` | Every song by an artist |
| `GET /music/tracks?sort=&genre=&played=1&offset=&limit=` · `GET /music/genres` · `GET /music/search?q=` | Songs, genres with counts, and search across artists, albums and songs |
| `GET /music/mix?seed=` | Instant Mix: `seed` is a song id, `al…`, `ar…` or `genre:<name>` |
| `POST /music/plays` | `{ itemId, playId, event: start\|progress\|stop, position, at?, listened? }`. Report while playing (every 10–30 s, and on pause, skip and end). `playId` is the client's id for one play of the song (8–64 letters, digits, `-`, `_`; a new one for each replay). A play counts at half the song or four minutes. `at` (ms) is when a queued report was made; a play first reported a minute or more late counts its `listened` seconds. Returns `{ playId, counted, listened, threshold, playCount }` |
| `GET /music/plays/recent` | This account's last plays |

### Libraries, requests, parties

| Route | Who | |
| --- | --- | --- |
| `/collections…` | V | Your libraries, all one feature. `type` is `collection` or `readlist` for one you fill by hand (both keep an order and take titles that aren't on the server) or `smart`. `category` (`movies`, `shows`, `anime`, `read`, `listen`) is a media scope; `null` means any media. Create, rename, add titles on the server or outside titles, reorder, remove |
| `GET /collections?type=&category=` | V | Your libraries, by name. Without `type`, every kind at once. Each has `item_count`, `previews` (first four covers) and `media_types` (what it holds right now) |
| `POST /collections` `{ name, type, category, rules, pinnedHome }` | V | `type` defaults to `collection`. `category: 'all'` (or none, for a `collection`) makes one for any media; a `readlist` asked for with `'all'` is made as a `collection`. A `readlist` or `smart` sent no category is `read`, as older apps expect. Adding a title outside a library's scope answers P501 |
| `POST /collections/:id/items` `{ itemId }` · `POST /collections/:id/external` `{ mediaType, source, externalId, title, … }` · `PUT /collections/:id/reorder` `{ entries: [{ kind: item\|external, id }] }` · `DELETE /collections/:id/items/:itemId` · `DELETE /collections/:id/external/:entryId` | V | Fill and order a library you fill by hand. P502 for an outside title already in it |
| `GET /collections/for-item/:itemId` · `GET /collections/for-external?source=&externalId=&mediaType=` | V | The libraries you fill by hand that can take a title, each with `in_collection` (and `entry_id` for an outside title) |
| `GET /collections/all-grouped?mediaType=` | V | The My libraries grouping: every library with its titles in order (smart ones run their rules), then `unorganized`, the titles in none of the ones you fill by hand |
| `PUT /collections/:id` `{ name, description, rules, pinnedHome, homePosition }` | V | Smart libraries: `rules` is `{ match: all\|any, conditions: [{ field, op, value }], sort, limit, perSeries }` (fields and operators in `backend/src/services/smartCollections.js`). The rules pick the titles; the category only groups the library. P508 for rules that aren't valid |
| `POST /collections/smart/preview` `{ rules }` · `GET /collections/home` | V | What rules match (`{ count, items }`, first 60); the libraries pinned to Home with their first titles |
| `GET /queue` · `POST /queue` `{ itemId, next }` · `PUT /queue` `{ itemIds }` · `POST /queue/pop` `{ after }` · `DELETE /queue/:itemId` · `DELETE /queue` | V | Up Next (audiobooks and podcast episodes, up to 500) |
| `GET /podcasts` · `GET /podcasts/:id` | V | Followed shows, and one show's episodes |
| `POST /podcasts` `{ libraryId, url, initialEpisodes, autoDownload }` · `PUT /podcasts/:id` · `POST /podcasts/:id/refresh` · `POST /podcasts/:id/download` · `POST /podcasts/:id/episodes/:episodeId/download` · `DELETE /podcasts/:id` | E | Follow, check, download, unfollow. P204–P206 |
| `GET /reading/goal?year=` · `PUT /reading/goal` `{ year, books, hours }` | V | Yearly goal and progress |
| `GET /reading/export.csv` · `POST /reading/import` (multipart `file`, `dryRun`) | V | Goodreads-style CSV out and in. P509 for a file that isn't one |
| `GET/PUT/DELETE /reading/hardcover` · `POST /reading/hardcover/sync` | V | Hardcover token and sync. P406 when Hardcover refuses |
| `GET /import/sources` | V | The apps that can be imported from: `{ sources: [{ id, group, ns, input, accept, maxFiles, maxFileBytes, auth }] }`. `group` is `reading`, `servers`, `trackers` or `video`; `input` lists `files`, `server` and `username`; `auth` is what a server import signs in with (`apiKey`, `password`) |
| `POST /import/plan`: multipart `source`, `files` (up to 6, each up to the source's `maxFileBytes`, at most 128 MB) · or JSON `{ source, server: { url, apiKey \| username, password } }` · or `{ source, username }` | V | A preview of an import from another app, kept for a day: `{ runId, source, files, titles, counts, libraries, warnings, unmatched, unplaced }`. Changes nothing. `counts` has `add`, `already`, `kept` and `missing` for each of `finished`, `reads`, `progress`, `readingTime`, `watched`, `plays`, `resume`, `ratings`, `toRead`, `watchlist`, `libraries`, `highlights` and `bookmarks`. P511 names a file it can't read, P512 for too much at once, P514–P520 for the other server or service (unreachable, sign-in refused, not that app, address not allowed, archive too large, no such account, busy). A key or password is used for this call only. 30 previews per 10 minutes |
| `POST /import/runs/:id/apply` `{ libraryNames: { [key]: name } }` · `DELETE /import/runs/:id` | V | Confirm a plan (once, within a day; P513 otherwise) or drop it. Answers the counts of what was added |
| `GET/POST /kobo/devices` · `PUT/DELETE /kobo/devices/:id` · `POST /kobo/devices/:id/resync` | V | Kobo devices. The sync address is returned once by `POST` |
| `GET /requests` · `POST /requests` · `DELETE /requests/:id` | V | Your requests. A new one comes back `accepted_pending` (with `auto_accepted: 1`) when the server accepts yours automatically, or `accepted_added` when the title is already in the library. `auto_added_at` is set on a request a library scan marked as added |
| `GET /requests/pending-count` · `PATCH /requests/:id` | E | Review queue. With `?scope=all`, `GET /requests` also gives `forwarding` (`seerr` or `null`) and, on each request, `forward_state` (`sent`, `exists`, `failed`), `forward_reason`, `forward_detail`, `forward_ref`, `can_forward` and `will_forward` (approving it would send it on) |
| `POST /requests/:id/forward` | E | Send an accepted request to Seerr again (after a failure, or one accepted before Seerr was set up). P507 when no Seerr server is set up |
| `GET /live/status` · `GET /live/channels?lineup=<id>\|favourites&group=&q=` · `GET /live/channels/:id` · `GET /live/guide?from=&hours=&offset=&limit=&lineup=` | V | Live TV (when enabled): channels with now/next and the line-ups you can see, one channel's programmes, the guide grid |
| `POST/DELETE /live/favourites/:channelId` · `GET /live/now?limit=` · `POST /live/channels/:id/watched` · `GET /live/recent` · `GET /live/search?q=` · `GET /live/me/hidden` | V | Favourites, the Home "Live now" row, recently watched, channel and programme search, your personally hidden channels (hide them with `PATCH /users/preferences { liveTv: { hiddenChannels, hiddenGroups, showOnHome } }`) |
| `GET /live/admin/presets` · `GET/POST /live/admin/sources` · `PATCH/DELETE /live/admin/sources/:id` · `POST /live/admin/sources/:id/refresh` · `POST /live/admin/acknowledge` | A | Live TV lists (a public list needs the one-time acknowledgement first) |
| `GET/POST /live/admin/lineups` · `PATCH/DELETE /live/admin/lineups/:id` · `PUT /live/admin/lineups/order` · `GET/PUT/POST/DELETE /live/admin/lineups/:id/channels` | A | Line-ups (admin-made channel collections, optionally allowed for kids) |
| `PATCH /live/admin/channels/:id` (`number`, `name`, `logo`) · `POST /live/admin/channels/:id/check` · `GET/PATCH /live/admin/health` | A | Channel numbering, display name and logo; the light stream check and hiding offline channels |
| `GET/PATCH /live/admin/filters` | A | What viewers see: hide region-locked channels, and whole categories, languages, countries or stream hosts; with per-value channel counts |
| `GET /live/admin/channels?source=&q=&status=all\|visible\|hidden\|filtered\|pinned\|kids\|offline\|unsupported&group=` · `PATCH /live/admin/channels` (`ids`, `hidden`, `kidsAllowed`, `pinned`) | A | Channels, with why each is filtered; hide, allow for kids, or always show despite the filters |
| `POST /party` · `GET /party/:code` · `GET /party/:code/events` (server-sent events) · `POST /party/:code/{action,buffering,item,settings,chat}` · `DELETE /party/:code` | V | Watch parties (when enabled) |

### Metadata

| Route | Who | |
| --- | --- | --- |
| `GET /metadata/search?mediaType=&query=&year=&language=` | V (not Kids Mode) | Search providers; 30 a minute per account unless you're an editor. Results a provider marks as adult are never returned to a content-limited account. For books, `language` picks Open Library's edition, and `notices` lists a provider that didn't answer and why (`quota`, `rejected`, `unreachable`) |
| `GET /metadata/details?source=&externalId=&isbn=&region=` | V | The rest of one search result: Open Library's description, Audnexus's ISBN and genres for Audible, a Comic Vine series' creators |
| `POST /metadata/apply/:itemId` · `/metadata/apply-series` | E | Save edited fields or a chosen match, for one title or every entry of a series. See [Editing metadata](#editing-metadata) |
| `POST /metadata/cover/:itemId` · `/metadata/series-cover` | E | Upload a cover (multipart field `cover`), for one title (the answer includes the updated `item`) or every entry of a series (`series`, `libraryId`, `mediaType`). Uploaded art is marked `cover_source: "upload"` and its `cover` is locked |
| `GET /metadata/admin/items?sort=title\|added\|edited` · `POST /metadata/admin/match-single/:itemId` · `/batch-match` · `/batch-clean-titles` · `/ignore-missing` `{ itemIds, ignored }` | E | Bulk tools. The list echoes the `sort` it used (`title` by default). Matching and title cleanup skip locked fields and never replace an uploaded or locked cover, even with `overwriteCover` |

#### Editing metadata

`POST /metadata/apply/:itemId` takes any of `title`, `author`, `artists`, `series`, `volume`,
`description`, `releaseDate`, `genres`, `themes`, `publisher`, `status`, `ageRating`, `isbn`,
`language` and `coverUrl` (a cover from a provider search result). Only the fields sent are
written; send `null` or `""` to clear one. `POST /metadata/apply-series` takes `applyToIds`
(the entries to change, at most 5000) and the same fields except `title`, `volume` and `isbn`.
A manga volume is renamed "<series>, Vol. N" only when `series` changes. A new `series` sent
with exactly the entries `GET /items/series/:name` lists renames the whole series: its extras,
entries hidden from the editor, series settings, Kids Mode allowance and hide rules follow. Sent
with only some entries, it renames just those. Every value is checked first:
one bad value (an unknown `ageRating`, a malformed `language`) refuses the whole request and
writes nothing.

**Locks.** Every field a save writes is locked for that title: scans, auto-match, title
cleanup and TMDB collections leave it as it is, so a hand edit isn't undone when a file is
upgraded or retagged. A cover picked with `coverUrl` or uploaded is locked the same way.
`locks: { "<field>": true | false }` locks or unlocks fields explicitly (the request names
above, e.g. `releaseDate`, plus `cover`); `false` wins over a field sent in the same request,
and a request may carry only `locks`. Titles list their locks as `locked_fields`, an array of
`title`, `author`, `artists`, `series`, `volume`, `description`, `release_date`, `genres`,
`themes`, `publisher`, `status`, `age_rating`, `language`, `isbn` and `cover`. A person saving
a locked field can still change it. Unlocking `cover` also clears the `upload` mark, so scans
and matches may replace that art again.

**Conflicts.** Send `expectedUpdatedAt` with the `metadata_updated_at` the editor loaded (from
`GET /items/:id`, or the series' for `apply-series`). If the title was changed since, by
another person, device or a scan, nothing is written and the answer is HTTP 409 with P407 and
the current values: `item` for one title, `metadata_updated_at` for a series. Reload and try
again. `metadata_updated_at` only moves when a title's details or artwork change, unlike
`updated_at`, which chapter edits and conversions move too. Without `expectedUpdatedAt` the
last save wins, as before.

**Covers that fail.** When `coverUrl` can't be downloaded, the other fields are still saved
and the answer carries `coverError` (a message to show) next to `item`. `apply-series`
answers `{ updatedCount, coverErrors }`, the number of entries whose cover couldn't be saved.

```bash
curl -X POST -H "X-API-Key: $KEY" -H 'content-type: application/json' \
  -d '{"description":"Fixed by hand.","locks":{"title":true},"expectedUpdatedAt":"2026-12-23 10:15:02.481"}' \
  http://plinthio:8088/api/metadata/apply/<itemId>
```

### Server

| Route | Who | |
| --- | --- | --- |
| `GET /customization` · `PATCH` | public / A | Branding, theme, layout, ratings display, collections, parties, pause screen, opening sequence switches, and `subtitles: { on, language }` (whether subtitles start on, and in which language: `auto` for each person's own, or an ISO 639-1 code). A person's own choice is `preferences.subtitles = { mode: "on" \| "off", language }`. `cardStyle` (`poster`, `title`, `detailed`, `list`; `detailed` by default) is the card style for everyone, and `userCustomization.cardStyle` says whether people may pick their own (`preferences.shelfCardStyle`) |
| `POST /customization/intro` · `DELETE` | A | Upload (multipart field `intro`) or remove the opening sequence clip |
| `GET /media/intro` | V | The opening sequence clip (range requests; `?v=` is the upload version) |
| `GET /settings/filters` · `PATCH` | V / A | Which ways to browse are offered |
| `GET /settings/requests` · `PUT` `{ autoAccept }` | A | Whose requests are accepted as they're made: `off`, `staff` (admins and editors) or `all`. Accounts with Kids Mode or an age rating limit always wait for review |
| `GET /settings/import-servers` · `PUT` `{ hosts }` | A | Local servers everyone may import from, by name or address (up to 50). Admins can import from any |
| `GET /settings/seerr` · `PUT` `{ url, apiKey?, enabled? }` · `POST /settings/seerr/test` | A | Where accepted requests are sent: `{ url, hasKey, enabled }`. The key is never returned. `PUT` checks the address and key before saving (P507 with a `reason` of `invalid_url`, `key_required`, `unreachable`, `not_seerr` or `unauthorized`); leave `apiKey` out to keep the saved one, which is only allowed while the server stays the same; an empty `url` removes the connection |
| `GET /settings/compat` · `PUT` `{ maxGb, quality: smaller\|balanced\|high, maxHeight: 0\|1080\|720, allowUsers, autoConvert, replaceOriginal }` · `POST /settings/compat/queue` `{ libraryId }` or `{ itemIds }` · `POST /settings/compat/retry` · `DELETE /settings/compat/copies` | A | Converted copies: the settings, the space used, the queue and every copy (`status`, `progress`, `paused`, `sourceCodec`, `size`, `error`, `errorCode`, `replaceError`); queue every video that needs a copy in one library, in all of them, or among the listed titles (202; `discovery` in the overview reports progress); put the failed ones back in the queue; delete every copy and empty the queue |
| `/settings/transcoding` · `/transcoding/test` · `/metadata-providers` · `/metadata-providers/enabled` · `/metadata-providers/tmdb-key` · `/metadata-providers/google-books-key` · `/metadata-providers/comicvine-key` · `/auto-scan` · `/backup/*` | A | Server settings and backups |
| `GET /admin/health` · `POST /admin/health/remove-missing` | A | Health (with missing and offloaded titles grouped by film, series or season), removing missing titles |
| `POST /admin/health/offload` · `/unoffload` | A | Keep titles as history (`{ itemIds }`), or undo that |
| `GET /featured` · `GET /featured/home?limit=` · `GET /featured/:id` · `POST /featured/:id/save` `{ name }` | V | Collections from Plinthio: every one that's on (counts and four entries each), the ones in season for Home, or one whole. Each entry has `kind` (`movie`\|`show`), `tmdbId`, `title`, `releaseDate`, `posterUrl`, and either `item` (on the server, with `offloaded_at` and `is_finished`) or `requestStatus`. Suggestions are left out for Kids Mode and content-limited accounts. `save` copies one into a new library of yours (201) |
| `GET /featured/settings` · `PUT` `{ enabled?, suggestions?, off? }` | A | Collections from Plinthio: the switches, and every collection with its season (`off` lists the ones switched off) |
| `POST /tracked` `{ mediaType, source, externalId, title, author?, releaseDate?, overview?, coverUrl?, libraryId?, finished?, listId?, replaceEntryId? }` · `GET /tracked/kinds` | E | Add a title the server doesn't have as history ([Titles you've watched or read elsewhere](libraries.md#titles-youve-watched-or-read-elsewhere)): 201 with the new `item`, or 200 when the server already had it. `listId` puts it in one of your libraries; `replaceEntryId` swaps that library's outside entry for it. 409 with no media folder of its kind |
| `GET /admin/logs` · `DELETE` | A | Server log |
| `GET /users` · `POST /users` · `PATCH /users/:id` · `/:id/role` · `/:id/password` · `/:id/extend` · `DELETE /users/:id` | A | Accounts. `PATCH` takes `remoteAccess` (may use Plinthio away from home). The list marks `refused_away_without_two_factor` accounts. `/:id/password` needs a signed-in session (not an API key) and refuses your own account |
| `GET /users/:id/access` · `PUT /users/:id/access` | A | What a viewer account can see ([What each account can see](accounts-and-access.md#what-each-account-can-see)). `GET` answers `{ access, role, libraries }`; `access` is `null` for everything, or `{ newFolders: 'all'\|'none', folders: [{ libraryId, mode, titles }] }` where `mode` is `all`, `none`, `only` or `except` and each title is `{ kind: 'item'\|'series', value, label, count }`. `PUT { access }` replaces it (`null` gives everything back; everything everywhere is stored as `null`). Refused for your own account, admins and editors, unknown media folders and titles or series not in that folder (400). The account's list entry carries `folder_access` (`null` when unlimited) |
| `GET /users/access/titles/:libraryId?q=&series=` | A | The picker for the above: a media folder's series with how many titles each, and its titles (outside any series, or all matching `q`, or those of `series`), 200 at most each, with `more` when there are others |
| `POST /users/:id/two-factor/reset` | A | Turn off someone's two-factor and sign them out. Needs a signed-in session (not an API key) and refuses your own account |
| `GET /users/:id/sessions` · `DELETE /users/:id/sessions/:sid` | A | Someone's signed-in devices, in the same shape as `GET /auth/sessions` (`current` is only ever set on your own), and signing one of them out (`{ ok: true }`, P002 when it isn't theirs). Needs a signed-in session (not an API key). Signing someone's device out is recorded in Admin → Logs |
| `GET /admin/network` · `PATCH` | A | Away-from-home settings (`remoteAccess`, `tailscaleIsHome`, `require2faOutside`), where this device connects from, proxy warning, recent outside sign-ins (with `reason`), and `accounts.refusedAwayWithoutTwoFactor` while two-factor is required away from home |
| `GET /system/update` | A | Update check status |
| `GET /health` · `GET /errors` | public | Health check (with version) and the error catalog |

### Reading apps

| Prefix | |
| --- | --- |
| `/api/opds` | OPDS 1.2 catalog with OPDS-PSE page streaming (HTTP Basic, key as password) |
| `/api/v1`, `/api/v2` | Komga-compatible subset for Mihon. See [Reading apps](sync-apps.md) and `backend/src/routes/komga.js` for the exact list |
| `/api/kosync` | KOReader progress sync protocol |
| `/kobo/<device token>/v1/…` | Kobo store sync protocol for [Kobo devices](sync-apps.md#kobo-built-in-sync) |
