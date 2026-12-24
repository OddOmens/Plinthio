// Plinthio error codes. Every error response from the API carries one:
//
//   { "error": "<message for the user>", "code": "P101" }
//
// (plus "detail" with the underlying cause, for admins only — see sendError).
//
// Codes are grouped by area:
//   P0xx  general         P1xx  sign-in & permissions   P2xx  media folders & scanning
//   P3xx  playback        P4xx  metadata providers      P5xx  libraries & requests
//   P6xx  watch parties   P7xx  Live TV
//
// Codes marked side: 'client' are raised by the web app itself (e.g. the video player
// noticing the browser can't decode a stream) rather than returned by the server.
//
// Codes are permanent: retire one by leaving it out, never by reusing it.
// docs/error-codes.md is generated from this file (`npm run docs:errors`); a test checks it.

import { oneLine, oneLineError } from './utils/oneLine.js';

export const ERROR_CODES = {
  // ── General ──────────────────────────────────────────────────────────────────────────
  P000: {
    status: 500,
    title: 'Unexpected server error',
    message: 'Something went wrong on the server',
    meaning: 'The server hit an error it has no specific code for.',
    fix: 'Check Admin → Logs (or `docker logs plinthio`) for the full error. Admins also see the cause in the error message itself.'
  },
  P001: {
    status: 400,
    title: 'Invalid request',
    message: 'The request was not valid',
    meaning: 'A required field was missing or a value was out of range.',
    fix: 'The message says which field. If the web app sent it, reload the page. An old cached version can send outdated requests.'
  },
  P002: {
    status: 404,
    title: 'Not found',
    message: 'Not found',
    meaning: 'The thing asked for does not exist, or is hidden from this account.',
    fix: 'It may have been deleted or moved by a rescan. Refresh the page.'
  },
  P003: {
    status: 403,
    title: 'Not allowed',
    message: 'You do not have permission to do that',
    meaning: 'The account is signed in but not permitted to perform this action.',
    fix: 'Ask an admin to change your role or access if you need this.'
  },
  P004: {
    status: 409,
    title: 'Conflict',
    message: 'That conflicts with something that already exists',
    meaning: 'The action clashes with existing data, such as a duplicate name.',
    fix: 'The message says what clashed. Rename or remove the existing item first.'
  },
  P005: {
    status: 429,
    title: 'Too many requests',
    message: 'Too many requests, slow down and try again shortly',
    meaning: 'A rate limit was hit.',
    fix: 'Wait a minute and try again. If many people share one IP behind a reverse proxy, set TRUST_PROXY to the proxy\'s address so they are limited separately.'
  },
  P006: {
    status: 503,
    title: 'Temporarily unavailable',
    message: 'The server is busy, try again shortly',
    meaning: 'The server could not handle the request right now.',
    fix: 'Try again in a few seconds.'
  },
  P007: {
    status: 400,
    title: 'Upload rejected',
    message: 'That file could not be uploaded',
    meaning: 'An uploaded file was too large or of the wrong type.',
    fix: 'Images must be under 15 MB. Backups must be Plinthio backup files.'
  },

  // ── Sign-in & permissions ────────────────────────────────────────────────────────────
  P100: {
    status: 401,
    title: 'Sign-in required',
    message: 'Authentication required',
    meaning: 'The request carried no session, media token or API key.',
    fix: 'Sign in again. For scripts, send an X-API-Key header.'
  },
  P101: {
    status: 401,
    title: 'Session expired',
    message: 'Session expired, please log in again',
    meaning: 'The session token is expired, malformed, or was revoked by a password change or "sign out everywhere".',
    fix: 'Sign in again.'
  },
  P102: {
    status: 401,
    title: 'Token used in the wrong place',
    message: 'This token is not valid here',
    meaning: 'A media token was sent as an Authorization header, or used outside /api/media. Or a session token was put in a URL. Media tokens only work as ?token= on media URLs, and session tokens only work in the Authorization header.',
    fix: 'This is a bug in the client that made the request. In the web app, reload the page. If it persists, report it with this code.'
  },
  P103: {
    status: 403,
    title: 'Account expired',
    message: 'Your account access has expired. Please contact your administrator.',
    meaning: 'The account has an expiry date that has passed.',
    fix: 'An admin can extend or clear the expiry in Admin → Users.'
  },
  P104: {
    status: 401,
    title: 'Invalid API key',
    message: 'Invalid API key',
    meaning: 'The X-API-Key (or HTTP Basic password) does not match any key.',
    fix: 'Create a new key in Settings → Apps & API keys. Keys are shown only once, when created.'
  },
  P105: {
    status: 403,
    title: 'Admin only',
    message: 'Admin privileges required',
    meaning: 'This action needs the admin role.',
    fix: 'Ask an admin to do it, or to promote your account.'
  },
  P106: {
    status: 403,
    title: 'Editor or admin only',
    message: 'Editor privileges required',
    meaning: 'This action needs the editor or admin role.',
    fix: 'Ask an admin to make your account an editor.'
  },
  P107: {
    status: 401,
    title: 'Wrong username or password',
    message: 'Invalid username or password',
    meaning: 'The sign-in details did not match an account. Away from home, every refused sign-in gets this code, so a guess never confirms a password: a home-only account, an expired one, or one without two-factor where it is required too.',
    fix: 'Check the username and password. An admin sees the real reason in Admin → Activity, and the account owner in Settings → Sign-ins & history. An admin can reset a password in Admin → Users.'
  },
  P108: {
    status: 429,
    title: 'Too many sign-in attempts',
    message: 'Too many sign-in attempts, try again later',
    meaning: 'Sign-in is rate limited to slow down password guessing.',
    fix: 'Wait 15 minutes and try again.'
  },
  P109: {
    status: 403,
    title: 'Not available away from home',
    message: 'This server can only be used from its home network',
    meaning: 'The request came from outside the home network (not a home or Tailscale address), and the server only allows home access.',
    fix: 'Use Plinthio at home, or through Tailscale. An admin can allow outside access in Admin → Network.'
  },
  P110: {
    status: 403,
    title: 'This account is for home use only',
    message: 'This account can only be used from the home network',
    meaning: 'The server allows outside access, but not for this account.',
    fix: 'Use Plinthio at home, or ask an admin to allow this account away from home (Admin → Users).'
  },
  P111: {
    status: 401,
    title: 'Wrong two-factor code',
    message: 'That code is not right, or has already been used',
    meaning: 'The six-digit code (or backup code) did not match. Codes change every 30 seconds and each works once.',
    fix: "Enter the current code from your authenticator app. Check the phone's clock is set automatically. Lost the phone? Use a backup code, or ask an admin to reset two-factor."
  },
  P112: {
    status: 403,
    title: 'Two-factor needed away from home',
    message: 'Signing in from outside the home network needs two-factor, which this account has not set up',
    meaning: 'The server requires two-factor for sign-ins from outside the home network.',
    fix: 'Sign in at home once and turn on two-factor in Settings → Security.'
  },
  P113: {
    status: 401,
    title: 'Sign-in step expired',
    message: 'That sign-in took too long, start again',
    meaning: 'The two-factor step of a sign-in has a few minutes to complete, or too many wrong codes were entered.',
    fix: 'Enter your username and password again.'
  },
  P114: {
    status: 404,
    title: 'Sign-in code not found',
    message: 'That code is not right, or has expired',
    meaning: 'A sign-in code shown by a TV or another device works once, for ten minutes. This one was mistyped, has already been used, or has run out.',
    fix: 'Check the code against the one on the TV. If it has expired, choose "New code" on the TV and enter that one.'
  },  P115: {
    status: 401,
    title: 'Kobo device not recognised',
    message: 'This Kobo is not linked to an account on this server',
    meaning: 'The address a Kobo e-reader syncs with carries a device token, and this server has no device with that token: it was removed, or the address was mistyped.',
    fix: 'In Settings → Sync & history → Kobo, add the device again and copy its new address into the Kobo\'s `api_endpoint` setting.'
  },


  // ── Media folders & scanning ─────────────────────────────────────────────────────────
  P200: {
    status: 400,
    title: 'Media folder not found',
    message: 'Media folder not found',
    meaning: 'The media folder\'s path does not exist inside the server (or container).',
    fix: 'In Docker, your media is mounted at /media, so media folder paths look like /media/Movies. Check MEDIA_DIR in docker/.env points at the right host folder.'
  },
  P201: {
    status: 500,
    title: 'Media folder unreadable (I/O error)',
    message: 'The media folder could not be read (I/O error)',
    meaning: 'Reading the folder failed with EIO. Almost always the drive behind it disconnected or was remounted, leaving a stale mount. A remounted USB drive can come back under a new path such as /media/you/Drive1.',
    fix: 'Check the drive is connected and mounted (`mount | grep media`). Point MEDIA_DIR at its current mount path and recreate the container. Mounting the drive by UUID in /etc/fstab keeps the path stable.'
  },
  P202: {
    status: 403,
    title: 'Media folder permission denied',
    message: 'The server does not have permission to read that folder',
    meaning: 'The folder exists but the Plinthio process cannot read it (EACCES).',
    fix: 'Give the container user read access to the media folder, e.g. with `chmod -R o+rX` on the host folder or matching PUID/PGID.'
  },
  P203: {
    status: 400,
    title: 'Not a folder',
    message: 'That path is not a folder',
    meaning: 'The media folder path points at a file rather than a directory.',
    fix: 'Choose the folder that contains your media.'
  },  P204: {
    status: 400,
    title: 'Not a podcast feed',
    message: 'That address is not a podcast feed',
    meaning: 'The address answered, but with something other than an RSS feed with audio episodes (a web page, or a feed with no enclosures).',
    fix: 'Copy the feed address (it usually ends in `/feed`, `/rss` or `.xml`) from the podcast\'s website or its page on a podcast directory, not the page itself.'
  },
  P205: {
    status: 502,
    title: 'Could not fetch the podcast feed',
    message: 'Could not fetch the podcast feed',
    meaning: 'The server could not download the feed or an episode: the address did not answer, refused, or took too long.',
    fix: 'Check the address opens in a browser, and that the Plinthio server can reach the internet. Plinthio tries again at the next refresh.'
  },
  P206: {
    status: 409,
    title: 'Podcast already followed',
    message: 'This media folder already follows that podcast',
    meaning: 'The feed address is already in this podcasts folder.',
    fix: 'Open the podcast you already follow instead. To start over, unfollow it first.'
  },


  // ── Playback ─────────────────────────────────────────────────────────────────────────
  P300: {
    status: 404,
    title: 'Media not found',
    message: 'Media not found',
    meaning: 'No item with that id exists, or it is hidden from this account by an admin or parental controls.',
    fix: 'Refresh the page. A rescan may have replaced the item.'
  },
  P301: {
    status: 404,
    title: 'Media file missing',
    message: 'The media file is missing from disk',
    meaning: 'The item is on the server but its file is gone. It was moved, renamed or deleted, or the drive is not mounted.',
    fix: 'Check the drive is mounted, then rescan the media folder.'
  },
  P302: {
    status: 500,
    title: 'Media file unreadable',
    message: 'The media file could not be read',
    meaning: 'Reading the file failed. Usually a disconnected drive (EIO), a permissions problem, or a corrupt file.',
    fix: 'See P201/P202 for drive and permission problems. Check Admin → Logs for the underlying error.'
  },
  P303: {
    status: 500,
    title: 'ffmpeg not available',
    message: 'Video conversion is unavailable: ffmpeg could not be started',
    meaning: 'ffmpeg or ffprobe is missing or failed to launch, so videos that need converting cannot play.',
    fix: 'The Docker image includes ffmpeg. On a bare-metal install, install ffmpeg and make sure it is on PATH. Check Admin → Logs.'
  },
  P304: {
    status: 500,
    title: 'Conversion failed',
    message: 'Converting this video failed on the server',
    meaning: 'ffmpeg started but exited with an error while converting the video. Usually a corrupt file, an unsupported codec, or a hardware transcoding problem.',
    fix: 'Admin → Logs shows the ffmpeg error. If it mentions VAAPI/QSV/NVENC, turn hardware transcoding off in Admin → Playback and try again.'
  },
  P305: {
    status: 503,
    title: 'Still preparing',
    message: 'Still preparing this video, try again shortly',
    meaning: 'The conversion is running but has not produced the requested part yet.',
    fix: 'The player retries this on its own. If it never finishes, the server may be too slow for real-time transcoding at this quality. Pick a lower quality.'
  },
  P306: {
    status: 400,
    title: 'Invalid stream request',
    message: 'Invalid stream request',
    meaning: 'The stream URL named an unknown quality, audio track, segment or preview sheet.',
    fix: 'Reload the player. This usually means a stale URL after the video was rescanned.'
  },
  P307: {
    status: 404,
    title: 'Subtitle track not found',
    message: 'Subtitle track not found',
    meaning: 'The requested subtitle track does not exist or could not be extracted.',
    fix: 'Pick another track. Image-based subtitles (PGS/VobSub) cannot be shown as text.'
  },
  P308: {
    status: 500,
    title: 'PDF reader not available',
    message: 'PDF pages cannot be shown: poppler is not installed on the server',
    meaning: 'Plinthio turns PDF pages into images with poppler (pdftoppm and pdfinfo), and it could not start them.',
    fix: 'The Docker image includes poppler. On a bare-metal install, install poppler-utils (apt install poppler-utils, brew install poppler) and restart.'
  },
  P309: {
    status: 500,
    title: 'PDF page could not be rendered',
    message: 'This PDF page could not be rendered',
    meaning: 'poppler started but failed on this file. Usually a damaged or password-protected PDF.',
    fix: 'Open the file in another PDF reader to check it. A password-protected PDF has to be unlocked first. Admin → Logs has the error.'
  },
  P310: {
    status: 409,
    title: 'Nothing to convert',
    message: 'This video already plays on every device, so it needs no converted copy',
    meaning: 'A converted copy was asked for, but the video is already 8-bit H.264 or HEVC, which browsers and Apple devices play as it is.',
    fix: 'Nothing to do. If it still will not play on one device, the cause is something else: look for the code the player shows.'
  },
  P311: {
    status: 409,
    title: 'Converted copies are at their size limit',
    message: 'The size limit for converted copies has been reached',
    meaning: 'The converted copies already add up to the limit set in Admin → Playback, so no more are made. A conversion that would go past the limit is stopped and listed as failed with this code.',
    fix: 'Raise the size limit in Admin → Playback → Converted copies, or delete copies you no longer need there. Then press Try again on the ones that failed.'
  },
  P312: {
    status: 403,
    title: 'Only admins can convert videos',
    message: 'Only an admin can convert videos on this server',
    meaning: 'This account asked for a converted copy, but the server only lets admins start conversions.',
    fix: 'Ask an admin, or have them switch on "Let everyone ask for a copy" in Admin → Playback → Converted copies.'
  },  P313: {
    status: 503,
    title: 'No ebook converter',
    message: 'This server has no ebook converter, so it can\'t open this format in the reader',
    meaning: 'MOBI, AZW3 and FB2 books are read by converting them to EPUB with Calibre\'s `ebook-convert`, and the server can\'t find it.',
    fix: 'Install Calibre on the server, or set `EBOOK_CONVERT_PATH` to its `ebook-convert` (see Books → Other formats in the docs). The book can still be downloaded, or read in KOReader.'
  },
  P314: {
    status: 500,
    title: 'Ebook conversion failed',
    message: 'This book could not be converted to EPUB',
    meaning: '`ebook-convert` ran but did not produce an EPUB: the file may be damaged or DRM-protected.',
    fix: 'Admins see the converter\'s message with the error. DRM-protected books can\'t be converted. Try opening the file in Calibre on a computer.'
  },

  P350: {
    status: null,
    side: 'client',
    title: 'Browser cannot play this format',
    message: 'This browser cannot play this video',
    meaning: 'The browser rejected the stream even after the server converted it.',
    fix: 'Try another browser (Chrome, Edge or Safari). If this happens on every browser, the file itself may be damaged.'
  },
  P351: {
    status: null,
    side: 'client',
    title: 'Connection lost during playback',
    message: 'Lost connection to the server',
    meaning: 'The player could not reach the server to load the next part of the video.',
    fix: 'Check your network connection, then press Retry.'
  },
  P352: {
    status: null,
    side: 'client',
    title: 'Media link could not be renewed',
    message: 'Your media access expired and could not be renewed',
    meaning: 'Media URLs carry a short-lived token. It expired and the app could not get a new one.',
    fix: 'Reload the page. If that does not help, sign out and back in.'
  },

  // ── Metadata providers ───────────────────────────────────────────────────────────────
  P400: {
    status: 409,
    title: 'TMDB key not configured',
    message: 'TMDB API key is not configured. An admin must add one in Admin → Metadata.',
    meaning: 'Movie, show and anime metadata comes from TMDB, which needs an API key. Release images have one built in; you see this on a build from source, or if TMDB stopped accepting the built-in key.',
    fix: 'Create a key at themoviedb.org → Settings → API and paste it into Admin → Metadata.'
  },
  P401: {
    status: 502,
    title: 'Provider rejected the API key',
    message: 'The metadata provider rejected the configured API key',
    meaning: 'The server reached the provider, but the provider refused the key.',
    fix: 'For TMDB, paste either the "API Key" or the "API Read Access Token" from your TMDB account into Admin → Metadata.'
  },
  P402: {
    status: 502,
    title: 'Provider rate limit',
    message: 'The metadata provider is rate limiting this server. Wait a moment and try again.',
    meaning: 'The provider is refusing requests because too many were sent.',
    fix: 'Wait a minute. Batch matching many titles can trigger this.'
  },
  P403: {
    status: 502,
    title: 'Provider unreachable',
    message: 'Could not reach the metadata provider from the server',
    meaning: 'The request to the provider timed out or failed at the network level.',
    fix: 'Check the server (container) has outbound internet access and DNS.'
  },
  P404: {
    status: 409,
    title: 'Metadata source turned off',
    message: 'This metadata source is turned off in Admin → Metadata.',
    meaning: 'An admin switched off the only source for this kind of title, so it is not searched or matched.',
    fix: 'Turn the source back on in Admin → Metadata → Sources, or fill the details in by hand.'
  },  P405: {
    status: 404,
    title: 'No chapters found',
    message: 'No chapters were found for this audiobook',
    meaning: 'Audnexus (the Audible catalog service Plinthio asks) has no chapter list for that ASIN, or the ASIN is not an Audible one.',
    fix: 'Check the ASIN on the book\'s Audible page (it starts with B0 or is its ISBN-10). Chapters can also be typed in by hand in Edit chapters.'
  },
  P406: {
    status: 502,
    title: 'Hardcover refused the request',
    message: 'Hardcover did not accept the request',
    meaning: 'Plinthio could not update your Hardcover account: the token was refused (it expires after a year), or Hardcover did not answer.',
    fix: 'Copy a new API token from hardcover.app → Settings → API and save it in Settings → Sync & history → Hardcover.'
  },
  P407: {
    status: 409,
    title: 'Changed somewhere else',
    message: 'Someone else changed this title since you opened it. Nothing was saved.',
    meaning: 'Another person, device or app saved this title\'s details after the editor loaded them, so saving would have overwritten their changes.',
    fix: 'Reload the title to see the current details, then make your change again.'
  },


  // ── Libraries & requests ─────────────────────────────────────────────────────────────
  P500: {
    status: 404,
    title: 'Library not found',
    message: 'That library no longer exists',
    meaning: 'The library does not exist, or it belongs to someone else.',
    fix: 'Refresh the Libraries page.'
  },
  P501: {
    status: 400,
    title: 'Wrong kind of title for this library',
    message: 'That kind of title cannot go in this library',
    meaning: 'A library made under Movies, Shows, Anime, Read or Listen only holds that kind of title.',
    fix: 'Add it to a library in the matching category, or to a mixed library.'
  },
  P502: {
    status: 409,
    title: 'Already in this library',
    message: 'That title is already in this library',
    meaning: 'The title was added to this library before.',
    fix: 'Nothing to do.'
  },
  P503: {
    status: 409,
    title: 'Already requested',
    message: 'That title has already been requested',
    meaning: 'Someone has an open request for this title.',
    fix: 'Its status is shown on the Requests page.'
  },
  P504: {
    status: 409,
    title: 'Already on the server',
    message: 'That title has already been added to the server',
    meaning: 'A request for this title was accepted and marked as added.',
    fix: 'Search for it.'
  },
  P505: {
    status: 403,
    title: 'Request can no longer be withdrawn',
    message: 'Only pending requests can be withdrawn',
    meaning: 'An admin or editor has already acted on this request.',
    fix: 'Ask an admin or editor if you want it removed.'
  },
  P506: {
    status: 404,
    title: 'Request not found',
    message: 'Request not found',
    meaning: 'The request was deleted or never existed.',
    fix: 'Refresh the Requests page.'
  },
  P507: {
    status: 502,
    title: 'Could not connect to Seerr',
    message: 'Could not connect to Seerr',
    meaning: 'Approved requests are set to be sent to a Seerr server, and Plinthio could not use it: the address did not answer, what answered was not Seerr, or Seerr refused the API key.',
    fix: 'Check the address and API key under Admin → Features → Requests. The address must be one the Plinthio server itself can reach: inside Docker, `localhost` is the Plinthio container, not the machine it runs on.'
  },  P508: {
    status: 400,
    title: 'Smart library rules not valid',
    message: 'The smart library\'s rules are not valid',
    meaning: 'A rule names a field or comparison Plinthio doesn\'t know, or has a missing or out-of-range value. The message says which rule.',
    fix: 'Fix the rule named in the message. If the web app sent it, reload the page in case an old version is cached.'
  },
  P509: {
    status: 400,
    title: 'Import file not understood',
    message: 'That file could not be imported',
    meaning: 'The file is not a Goodreads-style CSV export (the format Goodreads, StoryGraph, Hardcover and BookOrbit can export), or it has none of the columns Plinthio reads.',
    fix: 'Export your library as CSV from the other app and upload that file unchanged. Its first row must name the columns (Title, Author, My Rating, Exclusive Shelf…).'
  },
  P510: {
    status: 409,
    title: 'Already linked',
    message: 'One of these titles is already linked to another edition',
    meaning: 'An ebook can have one companion audiobook, and an audiobook one ebook.',
    fix: 'Unlink the current companion on the title\'s page first, then link the new one.'
  },
  P511: {
    status: 400,
    title: 'Export file not recognised',
    message: 'That file is not an export Plinthio can import from this app',
    meaning: 'A file uploaded to Settings → Sync & history → Import from another app is not one of the exports Plinthio reads for the app chosen there, or it was changed after it was downloaded. The response names the file.',
    fix: 'Upload the files the other app downloads, unchanged. The card lists the files each app gives and how to download them.'
  },
  P512: {
    status: 413,
    title: 'Import too large',
    message: 'Those files are too large to import at once',
    meaning: 'An import takes up to 6 files, each up to the size the card shows for that app (16 MB for most exports, more for database files), with up to 200,000 rows between them. A server import stops at the same number of rows.',
    fix: 'Import in parts: export one library, collection or year at a time from the other app, and import each.'
  },
  P513: {
    status: 404,
    title: 'Import preview expired',
    message: 'This import preview has expired. Choose the files again.',
    meaning: 'A preview is kept for a day and can be confirmed once. It was already imported, cancelled, replaced by a newer preview, or is more than a day old.',
    fix: 'Choose the files again to get a fresh preview, then confirm it.'
  },
  P514: {
    status: 502,
    title: 'Other server unreachable',
    message: 'Could not reach that server',
    meaning: 'Importing from another server needs Plinthio itself to connect to it. The address did not answer, or answered too slowly.',
    fix: 'Check the address, including http or https and the port. It must be one the Plinthio server can reach: inside Docker, `localhost` is the Plinthio container, not the machine it runs on.'
  },
  P515: {
    status: 502,
    title: 'Other server refused the sign-in',
    message: 'That server did not accept the key or sign-in',
    meaning: 'The server answered, but turned down the API key, token or username and password that were entered.',
    fix: 'Create a new API key on the other server, or check the username and password, and try again. They are used for this one import and not kept.'
  },
  P516: {
    status: 502,
    title: 'Not the expected server',
    message: 'That address is not the kind of server chosen, or it answered in a way Plinthio does not understand',
    meaning: 'Something answered at the address, but not as the app chosen for the import does: it may be another app, a version Plinthio cannot read, a page in front of the server, or an answer too large to read.',
    fix: 'Check that the address opens the other app in a browser, and choose the matching app on the card. If the server sits behind a reverse proxy, use the address that reaches the app itself.'
  },
  P517: {
    status: 403,
    title: 'Address not allowed for imports',
    message: 'Importing from that address is not allowed on this server',
    meaning: 'Addresses on the local network, and the machine Plinthio runs on, are only for admins, unless an admin has listed the server under Admin → Features → Servers people may import from. Some addresses are never used.',
    fix: 'Ask an admin to add the server to Servers people may import from, or to run the import for you.'
  },
  P518: {
    status: 413,
    title: 'Archive too large to unpack',
    message: 'That archive holds too much to import',
    meaning: 'A ZIP or compressed file holds more files, or unpacks to more data, than an import reads, or it is protected with a password.',
    fix: 'Upload the export as the other app made it. If it really is that large, export a smaller part, such as one year or one list, and import each.'
  },
  P519: {
    status: 404,
    title: 'Account not found',
    message: 'No account or public list was found under that name',
    meaning: 'The other service has no account with that username, or its list is private, so there is nothing Plinthio can read.',
    fix: 'Check the spelling of the username. If the list is private, make it public on the other service for the import, or download its export file and upload that instead.'
  },
  P520: {
    status: 503,
    title: 'Other service busy',
    message: 'The other service is limiting requests. Try again in a few minutes.',
    meaning: 'The other app or service answered that too many requests were made, or that it is temporarily unavailable.',
    fix: 'Wait a few minutes and run the import again. Nothing from the stopped attempt was saved.'
  },


  // ── Watch parties ──────────────────────────────────────────────────────────
  P600: {
    status: 403,
    title: 'Watch parties are turned off',
    message: 'Watch parties are turned off on this server',
    meaning: 'An admin has not enabled watch parties.',
    fix: 'An admin can turn them on in Admin → Features → Watch parties.'
  },
  P601: {
    status: 404,
    title: 'Party not found',
    message: 'That watch party has ended or never existed',
    meaning: 'The host ended the party, everyone left, or the server restarted.',
    fix: 'Ask the host for a new invite link.'
  },
  P602: {
    status: 403,
    title: 'Only the host can do that',
    message: 'Only the party host can do that',
    meaning: 'The host has kept playback controls to themselves.',
    fix: 'Ask the host, or ask them to let everyone control playback.'
  },
  P603: {
    status: 403,
    title: 'Not available to your account',
    message: 'This party is watching something your account can\'t open',
    meaning: 'The title is hidden from you, or above your account\'s content limit.',
    fix: 'Ask an admin about your account\'s content settings.'
  },
  P604: {
    status: 409,
    title: 'Not everyone can watch that',
    message: 'Someone in the party can\'t open that title',
    meaning: 'The title is hidden from, or above the content limit of, someone watching.',
    fix: 'Pick something everyone in the party can watch.'
  },
  P605: {
    status: 409,
    title: 'Party is full',
    message: 'That watch party is full',
    meaning: 'A party holds up to 20 people, and a server runs up to 20 parties at once.',
    fix: 'Try again when someone leaves or a party ends.'
  },

  // ── Live TV ────────────────────────────────────────────────────────────────
  P700: {
    status: 404,
    title: 'Live TV is turned off',
    message: 'Live TV is turned off on this server',
    meaning: 'An admin has not turned on Live TV, or has turned it off.',
    fix: 'An admin can turn it on in Admin → Live TV.'
  },
  P701: {
    status: 502,
    title: 'Channel unavailable',
    message: 'This channel could not be played right now',
    meaning: 'The channel\'s stream did not answer, answered with an error, or points somewhere Plinthio will not connect to. Channels from public sources go offline or change address, and some only play in certain countries.',
    fix: 'Try another channel, or try again later. An admin can refresh the source in Admin → Live TV, or hide channels that stay offline.'
  },
  P702: {
    status: 502,
    title: 'Source could not be loaded',
    message: 'The channel list could not be loaded',
    meaning: 'Plinthio could not download or read a playlist, a programme guide, or the list of public channel presets.',
    fix: 'Check the server can reach the internet (or the playlist\'s address), then try again. Admin → Live TV shows each source\'s last error.'
  }
};

// Fallback code for error responses that don't name one, keyed by HTTP status.
const STATUS_FALLBACK = { 400: 'P001', 401: 'P100', 403: 'P003', 404: 'P002', 409: 'P004', 413: 'P007', 429: 'P005', 503: 'P006' };

export function codeForStatus(status) {
  return STATUS_FALLBACK[status] || (status >= 500 ? 'P000' : 'P001');
}

// Filesystem failures map onto library/playback codes so "the drive fell off" reads as that,
// not as a generic 500.
export function codeForFsError(err, { playback = false } = {}) {
  switch (err?.code) {
    case 'EIO':
    case 'ENOTCONN':
    case 'ESTALE':
      return playback ? 'P302' : 'P201';
    case 'EACCES':
    case 'EPERM':
      return playback ? 'P302' : 'P202';
    case 'ENOENT':
      return playback ? 'P301' : 'P200';
    case 'ENOTDIR':
      return 'P203';
    default:
      return null;
  }
}

// An error that already knows its Plinthio code, for services to throw and routes to send.
export class PlinthioError extends Error {
  constructor(code, message, { cause } = {}) {
    super(message || ERROR_CODES[code]?.message || 'Error', cause ? { cause } : undefined);
    this.plinthioCode = code;
  }
}

/**
 * Send an error response carrying a Plinthio code.
 *
 *   sendError(req, res, 'P301')                               // catalog message + status
 *   sendError(req, res, 'P001', { message: 'name is required' })
 *   sendError(req, res, 'P000', { err })                      // logs err; admins get detail
 *
 * Internals in an error (table names, paths) go to the log; only admins get them as detail.
 */
export function sendError(req, res, code, { message, err, status, extra } = {}) {
  const entry = ERROR_CODES[code] || ERROR_CODES.P000;
  const httpStatus = status || entry.status || 500;
  if (err && httpStatus >= 500) {
    // One line per failure: an error's message can carry a file name or request text.
    console.error(oneLine(`[${code}] [${req.method} ${req.baseUrl || ''}${req.route?.path || ''}]`), oneLineError(err));
  }
  if (res.headersSent) return;

  const body = { error: message || entry.message, code, ...extra };
  // For a PlinthioError the useful part (ffmpeg's stderr, the fs error) is its cause.
  const cause = err?.cause?.message || err?.message;
  if (cause && req.user?.role === 'admin' && cause !== body.error) {
    body.detail = cause;
  }
  res.status(httpStatus).json(body);
}

// Gives any codeless error response a code from its HTTP status.
export function attachErrorCodes(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body) && !body.code) {
      body = { ...body, code: codeForStatus(res.statusCode) };
    }
    return json(body);
  };
  next();
}

// The catalog as served to the docs page and written to docs/error-codes.md.
export function errorCatalog() {
  return Object.entries(ERROR_CODES).map(([code, e]) => ({
    code,
    status: e.status,
    side: e.side || 'server',
    title: e.title,
    message: e.message,
    meaning: e.meaning,
    fix: e.fix
  }));
}
