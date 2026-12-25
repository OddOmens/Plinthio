# Plinthio error codes

<!-- Generated from backend/src/errors.js by `npm run docs:errors`. Do not edit by hand. -->

Every error from the Plinthio API carries a code, and the web app shows it next to the message, e.g. "The media file is missing from disk (P301)". API responses look like this:

```json
{ "error": "The media file is missing from disk", "code": "P301" }
```

Admins also get a `detail` field with the underlying cause (the ffmpeg error, the filesystem error, and so on). The same list is in the app under **Docs → Error codes**, and served as JSON at `GET /api/errors`.

Codes marked *app* are raised by the web app itself rather than returned by the server.

## General

### P000: Unexpected server error

*HTTP 500.* The server hit an error it has no specific code for.

**What to do:** Check Admin → Logs (or `docker logs plinthio`) for the full error. Admins also see the cause in the error message itself.

### P001: Invalid request

*HTTP 400.* A required field was missing or a value was out of range.

**What to do:** The message says which field. If the web app sent it, reload the page. An old cached version can send outdated requests.

### P002: Not found

*HTTP 404.* The thing asked for does not exist, or is hidden from this account.

**What to do:** It may have been deleted or moved by a rescan. Refresh the page.

### P003: Not allowed

*HTTP 403.* The account is signed in but not permitted to perform this action.

**What to do:** Ask an admin to change your role or access if you need this.

### P004: Conflict

*HTTP 409.* The action clashes with existing data, such as a duplicate name.

**What to do:** The message says what clashed. Rename or remove the existing item first.

### P005: Too many requests

*HTTP 429.* A rate limit was hit.

**What to do:** Wait a minute and try again. If many people share one IP behind a reverse proxy, set TRUST_PROXY to the proxy's address so they are limited separately.

### P006: Temporarily unavailable

*HTTP 503.* The server could not handle the request right now.

**What to do:** Try again in a few seconds.

### P007: Upload rejected

*HTTP 400.* An uploaded file was too large or of the wrong type.

**What to do:** Images must be under 15 MB. Backups must be Plinthio backup files.

## Sign-in & permissions

### P100: Sign-in required

*HTTP 401.* The request carried no session, media token or API key.

**What to do:** Sign in again. For scripts, send an X-API-Key header.

### P101: Session expired

*HTTP 401.* The session token is expired, malformed, or was revoked by a password change or "sign out everywhere".

**What to do:** Sign in again.

### P102: Token used in the wrong place

*HTTP 401.* A media token was sent as an Authorization header, or used outside /api/media. Or a session token was put in a URL. Media tokens only work as ?token= on media URLs, and session tokens only work in the Authorization header.

**What to do:** This is a bug in the client that made the request. In the web app, reload the page. If it persists, report it with this code.

### P103: Account expired

*HTTP 403.* The account has an expiry date that has passed.

**What to do:** An admin can extend or clear the expiry in Admin → Users.

### P104: Invalid API key

*HTTP 401.* The X-API-Key (or HTTP Basic password) does not match any key.

**What to do:** Create a new key in Settings → Apps & API keys. Keys are shown only once, when created.

### P105: Admin only

*HTTP 403.* This action needs the admin role.

**What to do:** Ask an admin to do it, or to promote your account.

### P106: Editor or admin only

*HTTP 403.* This action needs the editor or admin role.

**What to do:** Ask an admin to make your account an editor.

### P107: Wrong username or password

*HTTP 401.* The sign-in details did not match an account. Away from home, every refused sign-in gets this code, so a guess never confirms a password: a home-only account, an expired one, or one without two-factor where it is required too.

**What to do:** Check the username and password. An admin sees the real reason in Admin → Activity, and the account owner in Settings → Sign-ins & history. An admin can reset a password in Admin → Users.

### P108: Too many sign-in attempts

*HTTP 429.* Sign-in is rate limited to slow down password guessing.

**What to do:** Wait 15 minutes and try again.

### P109: Not available away from home

*HTTP 403.* The request came from outside the home network (not a home or Tailscale address), and the server only allows home access.

**What to do:** Use Plinthio at home, or through Tailscale. An admin can allow outside access in Admin → Network.

### P110: This account is for home use only

*HTTP 403.* The server allows outside access, but not for this account.

**What to do:** Use Plinthio at home, or ask an admin to allow this account away from home (Admin → Users).

### P111: Wrong two-factor code

*HTTP 401.* The six-digit code (or backup code) did not match. Codes change every 30 seconds and each works once.

**What to do:** Enter the current code from your authenticator app. Check the phone's clock is set automatically. Lost the phone? Use a backup code, or ask an admin to reset two-factor.

### P112: Two-factor needed away from home

*HTTP 403.* The server requires two-factor for sign-ins from outside the home network.

**What to do:** Sign in at home once and turn on two-factor in Settings → Security.

### P113: Sign-in step expired

*HTTP 401.* The two-factor step of a sign-in has a few minutes to complete, or too many wrong codes were entered.

**What to do:** Enter your username and password again.

### P114: Sign-in code not found

*HTTP 404.* A sign-in code shown by a TV or another device works once, for ten minutes. This one was mistyped, has already been used, or has run out.

**What to do:** Check the code against the one on the TV. If it has expired, choose "New code" on the TV and enter that one.

### P115: Kobo device not recognised

*HTTP 401.* The address a Kobo e-reader syncs with carries a device token, and this server has no device with that token: it was removed, or the address was mistyped.

**What to do:** In Settings → Sync & history → Kobo, add the device again and copy its new address into the Kobo's `api_endpoint` setting.

## Media folders & scanning

### P200: Media folder not found

*HTTP 400.* The media folder's path does not exist inside the server (or container).

**What to do:** In Docker, your media is mounted at /media, so media folder paths look like /media/Movies. Check MEDIA_DIR in docker/.env points at the right host folder.

### P201: Media folder unreadable (I/O error)

*HTTP 500.* Reading the folder failed with EIO. Almost always the drive behind it disconnected or was remounted, leaving a stale mount. A remounted USB drive can come back under a new path such as /media/you/Drive1.

**What to do:** Check the drive is connected and mounted (`mount | grep media`). Point MEDIA_DIR at its current mount path and recreate the container. Mounting the drive by UUID in /etc/fstab keeps the path stable.

### P202: Media folder permission denied

*HTTP 403.* The folder exists but the Plinthio process cannot read it (EACCES).

**What to do:** Give the container user read access to the media folder, e.g. with `chmod -R o+rX` on the host folder or matching PUID/PGID.

### P203: Not a folder

*HTTP 400.* The media folder path points at a file rather than a directory.

**What to do:** Choose the folder that contains your media.

### P204: Not a podcast feed

*HTTP 400.* The address answered, but with something other than an RSS feed with audio episodes (a web page, or a feed with no enclosures).

**What to do:** Copy the feed address (it usually ends in `/feed`, `/rss` or `.xml`) from the podcast's website or its page on a podcast directory, not the page itself.

### P205: Could not fetch the podcast feed

*HTTP 502.* The server could not download the feed or an episode: the address did not answer, refused, or took too long.

**What to do:** Check the address opens in a browser, and that the Plinthio server can reach the internet. Plinthio tries again at the next refresh.

### P206: Podcast already followed

*HTTP 409.* The feed address is already in this podcasts folder.

**What to do:** Open the podcast you already follow instead. To start over, unfollow it first.

## Playback

### P300: Media not found

*HTTP 404.* No item with that id exists, or it is hidden from this account by an admin or parental controls.

**What to do:** Refresh the page. A rescan may have replaced the item.

### P301: Media file missing

*HTTP 404.* The item is on the server but its file is gone. It was moved, renamed or deleted, or the drive is not mounted.

**What to do:** Check the drive is mounted, then rescan the media folder.

### P302: Media file unreadable

*HTTP 500.* Reading the file failed. Usually a disconnected drive (EIO), a permissions problem, or a corrupt file.

**What to do:** See P201/P202 for drive and permission problems. Check Admin → Logs for the underlying error.

### P303: ffmpeg not available

*HTTP 500.* ffmpeg or ffprobe is missing or failed to launch, so videos that need converting cannot play.

**What to do:** The Docker image includes ffmpeg. On a bare-metal install, install ffmpeg and make sure it is on PATH. Check Admin → Logs.

### P304: Conversion failed

*HTTP 500.* ffmpeg started but exited with an error while converting the video. Usually a corrupt file, an unsupported codec, or a hardware transcoding problem.

**What to do:** Admin → Logs shows the ffmpeg error. If it mentions VAAPI/QSV/NVENC, turn hardware transcoding off in Admin → Playback and try again.

### P305: Still preparing

*HTTP 503.* The conversion is running but has not produced the requested part yet.

**What to do:** The player retries this on its own. If it never finishes, the server may be too slow for real-time transcoding at this quality. Pick a lower quality.

### P306: Invalid stream request

*HTTP 400.* The stream URL named an unknown quality, audio track, segment or preview sheet.

**What to do:** Reload the player. This usually means a stale URL after the video was rescanned.

### P307: Subtitle track not found

*HTTP 404.* The requested subtitle track does not exist or could not be extracted.

**What to do:** Pick another track. Image-based subtitles (PGS/VobSub) cannot be shown as text.

### P308: PDF reader not available

*HTTP 500.* Plinthio turns PDF pages into images with poppler (pdftoppm and pdfinfo), and it could not start them.

**What to do:** The Docker image includes poppler. On a bare-metal install, install poppler-utils (apt install poppler-utils, brew install poppler) and restart.

### P309: PDF page could not be rendered

*HTTP 500.* poppler started but failed on this file. Usually a damaged or password-protected PDF.

**What to do:** Open the file in another PDF reader to check it. A password-protected PDF has to be unlocked first. Admin → Logs has the error.

### P310: Nothing to convert

*HTTP 409.* A converted copy was asked for, but the video is already 8-bit H.264 or HEVC, which browsers and Apple devices play as it is.

**What to do:** Nothing to do. If it still will not play on one device, the cause is something else: look for the code the player shows.

### P311: Converted copies are at their size limit

*HTTP 409.* The converted copies already add up to the limit set in Admin → Playback, so no more are made. A conversion that would go past the limit is stopped and listed as failed with this code.

**What to do:** Raise the size limit in Admin → Playback → Converted copies, or delete copies you no longer need there. Then press Try again on the ones that failed.

### P312: Only admins can convert videos

*HTTP 403.* This account asked for a converted copy, but the server only lets admins start conversions.

**What to do:** Ask an admin, or have them switch on "Let everyone ask for a copy" in Admin → Playback → Converted copies.

### P313: No ebook converter

*HTTP 503.* MOBI, AZW3 and FB2 books are read by converting them to EPUB with Calibre's `ebook-convert`, and the server can't find it.

**What to do:** Install Calibre on the server, or set `EBOOK_CONVERT_PATH` to its `ebook-convert` (see Books → Other formats in the docs). The book can still be downloaded, or read in KOReader.

### P314: Ebook conversion failed

*HTTP 500.* `ebook-convert` ran but did not produce an EPUB: the file may be damaged or DRM-protected.

**What to do:** Admins see the converter's message with the error. DRM-protected books can't be converted. Try opening the file in Calibre on a computer.

### P350: Browser cannot play this format

*app.* The browser rejected the stream even after the server converted it.

**What to do:** Try another browser (Chrome, Edge or Safari). If this happens on every browser, the file itself may be damaged.

### P351: Connection lost during playback

*app.* The player could not reach the server to load the next part of the video.

**What to do:** Check your network connection, then press Retry.

### P352: Media link could not be renewed

*app.* Media URLs carry a short-lived token. It expired and the app could not get a new one.

**What to do:** Reload the page. If that does not help, sign out and back in.

## Metadata providers

### P400: TMDB key not configured

*HTTP 409.* Movie, show and anime metadata comes from TMDB, which needs an API key. Release images have one built in; you see this on a build from source, or if TMDB stopped accepting the built-in key.

**What to do:** Create a key at themoviedb.org → Settings → API and paste it into Admin → Metadata.

### P401: Provider rejected the API key

*HTTP 502.* The server reached the provider, but the provider refused the key.

**What to do:** For TMDB, paste either the "API Key" or the "API Read Access Token" from your TMDB account into Admin → Metadata.

### P402: Provider rate limit

*HTTP 502.* The provider is refusing requests because too many were sent.

**What to do:** Wait a minute. Batch matching many titles can trigger this.

### P403: Provider unreachable

*HTTP 502.* The request to the provider timed out or failed at the network level.

**What to do:** Check the server (container) has outbound internet access and DNS.

### P404: Metadata source turned off

*HTTP 409.* An admin switched off the only source for this kind of title, so it is not searched or matched.

**What to do:** Turn the source back on in Admin → Metadata → Sources, or fill the details in by hand.

### P405: No chapters found

*HTTP 404.* Audnexus (the Audible catalog service Plinthio asks) has no chapter list for that ASIN, or the ASIN is not an Audible one.

**What to do:** Check the ASIN on the book's Audible page (it starts with B0 or is its ISBN-10). Chapters can also be typed in by hand in Edit chapters.

### P406: Hardcover refused the request

*HTTP 502.* Plinthio could not update your Hardcover account: the token was refused (it expires after a year), or Hardcover did not answer.

**What to do:** Copy a new API token from hardcover.app → Settings → API and save it in Settings → Sync & history → Hardcover.

### P407: Changed somewhere else

*HTTP 409.* Another person, device or app saved this title's details after the editor loaded them, so saving would have overwritten their changes.

**What to do:** Reload the title to see the current details, then make your change again.

## Libraries & requests

### P500: Library not found

*HTTP 404.* The library does not exist, or it belongs to someone else.

**What to do:** Refresh the Libraries page.

### P501: Wrong kind of title for this library

*HTTP 400.* A library made under Movies, Shows, Anime, Read or Listen only holds that kind of title.

**What to do:** Add it to a library in the matching category, or to a mixed library.

### P502: Already in this library

*HTTP 409.* The title was added to this library before.

**What to do:** Nothing to do.

### P503: Already requested

*HTTP 409.* Someone has an open request for this title.

**What to do:** Its status is shown on the Requests page.

### P504: Already on the server

*HTTP 409.* A request for this title was accepted and marked as added.

**What to do:** Search for it.

### P505: Request can no longer be withdrawn

*HTTP 403.* An admin or editor has already acted on this request.

**What to do:** Ask an admin or editor if you want it removed.

### P506: Request not found

*HTTP 404.* The request was deleted or never existed.

**What to do:** Refresh the Requests page.

### P507: Could not connect to Seerr

*HTTP 502.* Approved requests are set to be sent to a Seerr server, and Plinthio could not use it: the address did not answer, what answered was not Seerr, or Seerr refused the API key.

**What to do:** Check the address and API key under Admin → Features → Requests. The address must be one the Plinthio server itself can reach: inside Docker, `localhost` is the Plinthio container, not the machine it runs on.

### P508: Smart library rules not valid

*HTTP 400.* A rule names a field or comparison Plinthio doesn't know, or has a missing or out-of-range value. The message says which rule.

**What to do:** Fix the rule named in the message. If the web app sent it, reload the page in case an old version is cached.

### P509: Import file not understood

*HTTP 400.* The file is not a Goodreads-style CSV export (the format Goodreads, StoryGraph, Hardcover and BookOrbit can export), or it has none of the columns Plinthio reads.

**What to do:** Export your library as CSV from the other app and upload that file unchanged. Its first row must name the columns (Title, Author, My Rating, Exclusive Shelf…).

### P510: Already linked

*HTTP 409.* An ebook can have one companion audiobook, and an audiobook one ebook.

**What to do:** Unlink the current companion on the title's page first, then link the new one.

### P511: Export file not recognised

*HTTP 400.* A file uploaded to Settings → Sync & history → Import from another app is not one of the exports Plinthio reads for the app chosen there, or it was changed after it was downloaded. The response names the file.

**What to do:** Upload the files the other app downloads, unchanged. The card lists the files each app gives and how to download them.

### P512: Import too large

*HTTP 413.* An import takes up to 6 files, each up to the size the card shows for that app (16 MB for most exports, more for database files), with up to 200,000 rows between them. A server import stops at the same number of rows.

**What to do:** Import in parts: export one library, collection or year at a time from the other app, and import each.

### P513: Import preview expired

*HTTP 404.* A preview is kept for a day and can be confirmed once. It was already imported, cancelled, replaced by a newer preview, or is more than a day old.

**What to do:** Choose the files again to get a fresh preview, then confirm it.

### P514: Other server unreachable

*HTTP 502.* Importing from another server needs Plinthio itself to connect to it. The address did not answer, or answered too slowly.

**What to do:** Check the address, including http or https and the port. It must be one the Plinthio server can reach: inside Docker, `localhost` is the Plinthio container, not the machine it runs on.

### P515: Other server refused the sign-in

*HTTP 502.* The server answered, but turned down the API key, token or username and password that were entered.

**What to do:** Create a new API key on the other server, or check the username and password, and try again. They are used for this one import and not kept.

### P516: Not the expected server

*HTTP 502.* Something answered at the address, but not as the app chosen for the import does: it may be another app, a version Plinthio cannot read, a page in front of the server, or an answer too large to read.

**What to do:** Check that the address opens the other app in a browser, and choose the matching app on the card. If the server sits behind a reverse proxy, use the address that reaches the app itself.

### P517: Address not allowed for imports

*HTTP 403.* Addresses on the local network, and the machine Plinthio runs on, are only for admins, unless an admin has listed the server under Admin → Features → Servers people may import from. Some addresses are never used.

**What to do:** Ask an admin to add the server to Servers people may import from, or to run the import for you.

### P518: Archive too large to unpack

*HTTP 413.* A ZIP or compressed file holds more files, or unpacks to more data, than an import reads, or it is protected with a password.

**What to do:** Upload the export as the other app made it. If it really is that large, export a smaller part, such as one year or one list, and import each.

### P519: Account not found

*HTTP 404.* The other service has no account with that username, or its list is private, so there is nothing Plinthio can read.

**What to do:** Check the spelling of the username. If the list is private, make it public on the other service for the import, or download its export file and upload that instead.

### P520: Other service busy

*HTTP 503.* The other app or service answered that too many requests were made, or that it is temporarily unavailable.

**What to do:** Wait a few minutes and run the import again. Nothing from the stopped attempt was saved.

## Watch parties

### P600: Watch parties are turned off

*HTTP 403.* An admin has not enabled watch parties.

**What to do:** An admin can turn them on in Admin → Features → Watch parties.

### P601: Party not found

*HTTP 404.* The host ended the party, everyone left, or the server restarted.

**What to do:** Ask the host for a new invite link.

### P602: Only the host can do that

*HTTP 403.* The host has kept playback controls to themselves.

**What to do:** Ask the host, or ask them to let everyone control playback.

### P603: Not available to your account

*HTTP 403.* The title is hidden from you, or above your account's content limit.

**What to do:** Ask an admin about your account's content settings.

### P604: Not everyone can watch that

*HTTP 409.* The title is hidden from, or above the content limit of, someone watching.

**What to do:** Pick something everyone in the party can watch.

### P605: Party is full

*HTTP 409.* A party holds up to 20 people, and a server runs up to 20 parties at once.

**What to do:** Try again when someone leaves or a party ends.

## Live TV

### P700: Live TV is turned off

*HTTP 404.* An admin has not turned on Live TV, or has turned it off.

**What to do:** An admin can turn it on in Admin → Live TV.

### P701: Channel unavailable

*HTTP 502.* The channel's stream did not answer, answered with an error, or points somewhere Plinthio will not connect to. Channels from public sources go offline or change address, and some only play in certain countries.

**What to do:** Try another channel, or try again later. An admin can refresh the source in Admin → Live TV, or hide channels that stay offline.

### P702: Source could not be loaded

*HTTP 502.* Plinthio could not download or read a playlist, a programme guide, or the list of public channel presets.

**What to do:** Check the server can reach the internet (or the playlist's address), then try again. Admin → Live TV shows each source's last error.
