# Administration

The Admin panel is for admins only. Editors do their work from title pages and the requests
queue; see [Accounts and access](accounts-and-access.md#roles).

It opens inside the app's own navigation, like every other page. Its sections are grouped in
a list down the side (on a phone, a list you tap into):

| Group | Sections |
| --- | --- |
| Server | Overview |
| Media | Media folders, Health, Metadata, Kids Mode |
| People | Users, Activity, Stats |
| Settings | Appearance, Features, Playback, Live TV, Network, Backups |
| System | Logs |

**Find a setting**, above the list, searches every section and setting here and in your own
Settings, in your language and in English, and jumps to the one you pick. Press `/` to start
typing. Each setting also has its own link: `/admin?tab=appearance#admin-appearance-css`.

Most settings save as you change them, with "Saved" shown beside them. Backups and custom CSS
have a Save button. Older links (`/admin?tab=settings`, `?tab=stats`) still open the right place.

## Overview

The version you're running and whether a newer one is out (**Check now**), then totals: files,
disk footprint, audio hours and accounts, and a breakdown by media type.

## Media folders

The folders Plinthio reads your media from. These are the admin's; they're not the
**Libraries** people make for themselves, like "Movies to binge" (see
[Together](together.md)).

- **Add media folder:** browse the folders the container can see (under `/media` in Docker), pick
  one and say what's in it. The first scan starts straight away.
- **Scan:** a full scan. Titles appear as they're found.
- **Delete:** removes the media folder and its titles from Plinthio. Files on disk are untouched.
- **Automatic scanning:** re-scan on a schedule (15 minutes to a day) and watch folders for
  new files.

See [Media folders](libraries.md) for types, folder layouts and what a scan does.

## Health

Checks for what needs attention: unreachable media folders, missing files (keep them as history
or remove them for good), titles offloaded to free space, likely duplicates, clashing volume numbers, titles with no cover, description,
author or age rating (unless their missing metadata is ignored, see Metadata), and recent video conversion failures. See
[Media folders → Health checks](libraries.md#health-checks).

## Metadata

The **TMDB key**. Release images come with a key built in, so this works with no setup;
paste your own (checked against TMDB when saved) to use it instead, and **Use built-in key**
goes back. Then every title in one table with
filters, for fixing metadata in bulk:

- **Auto Match** per row, with the result shown inline, so you can work down a list.
- **Batch match** the selected titles. It runs in your browser one title at a time and ends
  with a summary.
- **Clean titles:** tidy titles that still look like file names (dots, release tags, [ids],
  a year in brackets, a "｜ channel" tail from a video download). Titles from a match or an
  edit are left alone.
- **Ignore missing info:** stop flagging the selected titles' missing poster and details,
  for home videos and anything else with nothing to find online. **Ignored** lists them, to
  flag them again. **Home videos** above the table does the same for whole media folders,
  including titles added later.
- **Search** providers manually, and apply a result to a title or a whole series.

TMDB matches need a TMDB key, built in or your own (P400 without one).

## Kids Mode

Which whole media folders Kids Mode accounts can see (a switch each), and the series and titles
made kids-safe one by one, with a remove button. See
[Accounts and access → Kids Mode](accounts-and-access.md#kids-mode).

## Users

Each person is a row with their role and badges: expiry, two-factor, home only, Kids and
content limit. The last sign-in says when it was away from home (Tailscale or outside).
Tap a row to edit it.

- **Add user:** username, password, role, and an optional end date.
- **Edit:** rename, role, access (+1 day, +1 week, +1 month from the current end, no end
  date, or a new end), whether the account can be used away from home, Kids account, content
  limit (plus whether unrated titles are allowed), reset two-factor (for a lost phone), and a
  new password.
- **Delete** (in Edit): removes the account, its progress, ratings, libraries and keys.

## Activity

Who read, watched and listened to what, for how long, and sign-in history, for everyone or
one person.

## Appearance

The server's look, beside a **live preview** of Home, a title page, the sign-in screen
and the pause screen. It's in four groups:

- **Personalisation:** **Let people personalize** is one switch for whether people may pick
  any of their own look in Settings → Appearance.
- **Defaults for everyone:** what people see until they choose their own. The default
  language (people can always choose theirs), then accent colour, navigation, page width,
  pause screen and card style, each with **People can change this**. Turned off, everyone
  gets your choice and theirs shows **Set by admin**. Last, **Sidebar and top bar**: the
  side bar's sections in order and which are shown, and the top bar's tabs, again with
  **People can change this**. See
  [Configuration → Side bar and top bar](configuration.md#side-bar-and-top-bar).
- **Branding:** the server name and the sign-in notice.
- **Custom CSS:** try it on the page, then save it for everyone.

Colour themes (Midnight, Graphite, Black, Ocean, Dusk, Mocha), light or dark, text size,
font and poster size are each device's own choice, so they aren't here.

## Features

Ways to browse (Disk folders, My libraries), which ratings show, missing films in movie
collections, and watch parties.

**Servers people may import from:** importing from another server (Settings → Sync & history →
Import from another app) makes Plinthio itself connect to that server. Anyone can import from a
server on the internet; servers on your local network, and the machine Plinthio runs on, are
for admins, so the import can't be used to look around your network. List a server here, by
name or address, one per line, and everyone can import from it with their own key or
sign-in. Keys and passwords are used for the one import and never kept.

## Playback

Hardware acceleration (with **Test**, which runs a real encode), converted copies and the
opening sequence.

### Converted copies

Some video doesn't play everywhere. Most Apple devices can't decode AV1 (only those with a
hardware decoder can: iPhone 15 Pro, M3 Macs and later), and none decode VP9 or VP8. Older
formats play in no browser at all. For those the server converts the video as it streams,
which costs a full conversion every time someone presses play. A converted copy is that
conversion done once, in the background, at the video's own size, to H.264, which
everything plays; afterwards a device that
needs it is sent the copy, and devices that play the original still get the original.

**What gets a copy.** Any video that isn't already 8-bit H.264 or HEVC:

| Video | Why it needs one |
| --- | --- |
| AV1, VP9, VP8 | Most Apple devices can't decode them |
| 10-bit H.264 | Browsers and Apple devices only decode 8-bit H.264 |
| MPEG-2, MPEG-4 (Xvid, DivX), VC-1, WMV and other older formats | No browser or Apple device plays them |

HEVC (H.265) and ordinary H.264 are left alone: asking for a copy of one answers P310.
Every audio track is carried over (AAC and MP3 as they are, anything else as AAC, up to
5.1), with text subtitles and chapters. Interlaced video is deinterlaced.

**The settings:**

- **Size limit:** no copy is started, and a running one is stopped, once the copies add up
  to this much.
- **Quality:** how hard a copy is compressed. Uncompressed video isn't an option anyone
  wants (hundreds of gigabytes a film); these keep the picture and drop what the eye doesn't
  see.

  | Quality | Looks like | A two-hour 1080p film |
  | --- | --- | --- |
  | **Smaller files** | Fine on a phone, tablet or laptop; soft in dark or busy scenes on a large TV | about 3–5 GB |
  | **Balanced** (default, recommended) | Good on any screen | about 4–8 GB |
  | **High quality** | Hard to tell from the original | about 7–12 GB, and slower to make on the CPU |

  The sizes are a guide: quiet films come out smaller, grainy or fast ones larger.
- **Largest size:** **Original size** (the default) keeps each video's own resolution, up
  to 4K. **1080p** or **720p** scales anything taller down, which is the biggest saving
  there is for 4K video (a 4K copy is three to four times the size of a 1080p one) and all
  a phone or tablet can show. Smaller videos are never enlarged. Leave it on Original size
  if copies replace your originals and you watch on a 4K TV.

  For the best picture without large files: **Balanced** at **Original size**, or
  **Balanced** at **1080p** if you have 4K films and mostly watch on phones, tablets and
  laptops. Quality and largest size apply to copies made from then on; copies already made
  are kept, so delete one and convert it again to change it.
- **Let everyone ask for a copy:** off, only admins see **Convert** on a title's page and
  can start a conversion from the apps.
- **Convert new videos automatically** (off by default): after each scan, the new
  or changed files that need a copy join the queue by themselves, within the size limit.
  Videos that were already on the server are left alone; use **Convert a media folder** for
  those. Handy when films and episodes arrive on their own, from a download tool say.
- **Convert a media folder:** looks through one media folder, or all of them, and queues every video
  that needs a copy. To convert one title instead, open its page: a film that needs a copy
  has a **Convert** button, which then shows the conversion's progress and **Converted**
  when the copy is ready; a series has **Convert all** (admins), which queues the episodes
  that need one.
- **Replace the original with its copy** (off by default): when a copy is finished it is
  moved into the media folder in the original's place (`Film.mkv` becomes `Film.mp4`) and the
  original is deleted. The title keeps its id, so progress, ratings, artwork and libraries stay
  with it. This is the one setting that changes your media files: it can't be undone, H.264
  files are usually larger than the AV1 they replace, and the media folder must be writable
  (no `:ro` on the Docker volume). A file that can't be replaced, because the folder is
  read-only or the file is a symlink, keeps its copy in the data folder and says why in the
  list. Picture-based subtitles (Blu-ray, DVD) are not carried over, and HDR video is
  converted without tone mapping, so keep the original of anything where those matter.

**The queue.** Conversions run one at a time, oldest request first, on the graphics chip
chosen above when there is one. The queue is kept in the database, so it carries on after a
restart, and a conversion that was cut short starts again. It pauses while someone is
watching something the server has to convert live (the list says so) and carries on when
they stop. If the graphics chip fails on a file, that file is converted on the CPU
instead. **Cancel** stops a waiting or running
conversion; **Remove** deletes a finished copy, which only costs the time to make it again.

**Where copies go:** `compat/` in the data folder (`./config/compat`), never a media
folder, so a title still appears only once when you browse. A copy of a file that has since been
changed or replaced is thrown away.

**When a conversion fails** the list shows why, with a code to look up in
[Error codes](error-codes.md), and Admin → Logs has the same line with ffmpeg's own words:

| In the list | Meaning |
| --- | --- |
| Not converted: the size limit was reached (P311) | Raise the limit or delete copies, then **Try the failed ones again** |
| Not converted: the file is missing (P301) | The original has gone from disk. Check the drive, then rescan |
| Failed: … (P304) | ffmpeg couldn't convert this file, even on the CPU. The file may be damaged; the log has the full error |
| Failed: … (P303) | ffmpeg couldn't be started at all (bare-metal installs) |
| Failed: … (P302) | The file couldn't be read as a video |
| Ready, but the original wasn't replaced: … | Only with **Replace the original** on. The copy is still used from the data folder |

**In the log** (Admin → Logs, category `media`): each conversion starting (what it is
converting from and to, and on which encoder) and finishing (with the size of the copy and
of the original), every pause and failure, a fallback from the graphics chip to the CPU,
each original that was replaced (both file names), how many videos a media folder search queued,
and who switched replacing originals on or off.

## Live TV

The switch for Live TV (off by default), the channel lists (public lists by country, language
or category, or your own M3U playlist and XMLTV guide), each with its status, **Refresh**, an
on/off switch and **Remove**, and the channel manager: search, filter, **Hide**/**Show** and
**Allow for kids**, one at a time or a page at once. See [Live TV](live-tv.md).

## Network

Who can use Plinthio from where: allow access from outside the home network, whether
Tailscale devices count as home, and whether two-factor is required away from home. The
**Tailscale** section says whether Tailscale (and Funnel) are reaching Plinthio, and has a
step-by-step guide with the lines to paste, for private use or a public Funnel link. It shows
where the device you're using is connecting from (open it on a phone with Wi-Fi off to check
outside access), warns about a proxy that Plinthio isn't trusting, and lists recent sign-ins
from outside. See [Using Plinthio away from home](remote-access.md).

## Logs

Live server log: scans, metadata matches, sync apps, errors. Filter by level, search, pause,
and clear old entries. Admins also get a `detail` field on API errors in the app with the
underlying cause.

All the defaults are in [Configuration](configuration.md#settings-in-the-app).

## Backups

Three kinds, all in `/config/backups/`:

| Kind | Made | Name |
| --- | --- | --- |
| Scheduled | every 1–168 h (on by default: daily, newest 7 kept); the newest N scheduled and manual ones are kept | `plinthio-backup-<time>.sqlite` |
| Manual | **Back up now** in Admin → Backups | `plinthio-backup-<time>.sqlite` |
| Pre-upgrade | automatically, before a new version first opens the database; the newest 5 are always kept, whatever the retention setting | `plinthio-backup-before-<new>-from-<old>-<time>.sqlite` |

Backups are consistent snapshots, safe to take while the server is running. They can be
downloaded and deleted from the list in Admin → Backups.

A backup holds everything in the database: accounts, progress, bookmarks, highlights and
their notes, ratings, libraries, each person's reader and display settings, server settings,
the catalog. It doesn't hold covers, avatars or caches. Covers found in folders or fetched
from providers come back with a rescan. Uploaded covers and avatars don't, so include
`/config` in your own backups for those.

### A second place for backups

`/config/backups` sits on the same disk as the server, so it protects against mistakes and
bad upgrades but not a failed disk. In **Admin → Backups → Also copy backups
to**, choose a folder on another drive, a NAS share or a synced cloud folder (**Browse**, then
**Test**: it checks the server can write there and warns if it's on the same disk). Then:

- every backup is copied there as it's made, laid out as `database/plinthio-backup-*.sqlite`
  plus `files/` (avatars, covers, `ssl/`, `.version` — turn this off with the
  checkbox if you only want the database);
- the server key (`jwt.secret`) is **not** copied unless you tick **Also copy the sign-in
  key** (see below);
- **Keep there** sets how many regular backups stay (30 by default); the newest five
  pre-upgrade ones always stay;
- a failed copy shows in Admin → Backups with the reason and is retried every 15 minutes, and
  anything missed is copied once the folder is back (and on every start).

**In Docker** the folder has to be mounted into the container. Anywhere under `/media`
works if your media volume isn't read-only. For another drive, set `BACKUP_DIR` in `.env`,
uncomment the `/backups` line in `docker-compose.yml`, run `docker compose up -d`, and
choose `/backups`.

**To restore from the second place:** use a file from `database/` as the backup in the
steps below, and copy the contents of `files/` back into `config/` while the server is
stopped.

#### The server key

`config/jwt.secret` signs every sign-in and locks the stored two-factor secrets. Anyone
who has it, together with a database backup, can sign in as any account, admins included.
A backup folder is often readable by more people or services than the server itself (a NAS
share, a synced cloud folder), so the key stays out of it by default.

- **Restoring without the key** (the default): the server makes a new key on its first
  start. Everything in the database is back, but everyone signs in again, API keys keep
  working, and accounts with two-factor have to set it up again: their authenticator codes
  and backup codes no longer match. An admin turns it off for each of them in Admin →
  Users → the account → Two-factor → Reset. If the only admin uses two-factor, keep a copy
  of the key (next point), or that account can't get back in.
- **Keeping the key yourself:** copy `config/jwt.secret` once to somewhere only you can
  read, such as a password manager. It never changes, so one copy is enough; put it back
  into `config/` before starting a restored server and nobody notices the restore.
- **Also copy the sign-in key** in Admin → Backups puts it in `files/` with the rest. Only
  do that for a folder nobody else can read.

Versions up to 1.9 always copied the key. Updating stops that, but doesn't delete the copy
already in your backup folder: Admin → Backups says so when it finds `files/jwt.secret`
there. Delete that file, or move it somewhere private. If the folder was ever readable by
someone you wouldn't give an admin account to, also make a new key: stop the server, delete
`config/jwt.secret`, start it again (everyone signs in again and sets two-factor up again).

**To restore:**

1. `docker compose down`
2. Copy the backup over `config/plinthio.sqlite`, and delete `plinthio.sqlite-wal` and
   `plinthio.sqlite-shm` if present.
3. If the backup is from an older version, set `PLINTHIO_TAG` to that version.
4. `docker compose up -d`

## Update notices

Twice a day the server asks GitHub for the latest release: one anonymous request, nothing
about your server is sent. When a newer version exists, admins see a banner at the top with
a link to what's new. **Dismiss** hides it until the next version, on every device you use.
`UPDATE_CHECK=false` turns the check off. How to update is in
[Setup → Updating](setup.md#updating).

## Requests and the rest

- **Requests queue:** the user menu, for editors and admins. See
  [Together → Requests](together.md#requests)
- **Watch parties:** [Together → Watch parties](together.md#watch-parties)
