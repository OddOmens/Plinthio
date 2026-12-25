<p align="center"><img src="frontend/public/icons/logo.svg" alt="Plinthio logo" width="120" /></p>

# Plinthio

> **The all-in-one self-hosted media server and PWA for Audiobooks, Manga & Comics, Books, Music, Movies, TV Shows, and Anime.**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](docker/docker-compose.yml)
[![Node.js](https://img.shields.io/badge/Node.js-v24-green?logo=node.js)](https://nodejs.org)
[![Release](https://img.shields.io/github/v/release/OddOmens/Plinthio)](https://github.com/OddOmens/Plinthio/releases/latest)
[![Vue 3](https://img.shields.io/badge/Vue.js-3.5-4FC08D?logo=vuedotjs&logoColor=white)](https://vuejs.org)
[![Download on the App Store](https://img.shields.io/badge/App_Store-iPhone_·_iPad_·_Mac_·_Apple_TV-0D96F6?logo=apple&logoColor=white)](https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680)

**Plinthio brings everything together in a single Docker container with an installable, mobile-first Progressive Web App (PWA)**, plus free native apps for
[iPhone, iPad, Mac and Apple TV](https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680).

<p align="center"><img src="docs/screenshots/home.webp" alt="Plinthio's Home page: Continue Watching with Metropolis, The Beverly Hillbillies and Sintel, and a Continue row of audiobooks, books and a comic" width="100%" /></p>

## 💭 Why I wanted this

As a big fan of Jellyfin (I still use it as my main source for video), I struggled to find
something that worked as well for audiobooks, books and manga. Each has its own specialized
self-hosted product, usually paired with a mostly good iOS app made by third-party
developers.

So I decided to build Plinthio: to bring all of that media together in one place, and to
make it highly customizable for the person using it.

Is it perfect? By no means. It's a passion project, one I wanted to exist, and I'm sharing it
in case others want to explore it too.

---

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/movie.webp" alt="A movie's title page with backdrop, poster, TMDB rating, progress and details" /><br /><sub><b>Title pages</b> with artwork, cast and crew, ratings and where you left off</sub></td>
    <td width="50%"><img src="docs/screenshots/movies.webp" alt="Browsing Movies: a grid of film posters" /><br /><sub><b>Movies and shows</b>, browsed the same way as every kind of media</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/books.webp" alt="Browsing Books: a grid of book covers with reading progress" /><br /><sub><b>Books</b> with progress, finished badges, and browsing by creator, folder or your own libraries</sub></td>
    <td width="50%"><img src="docs/screenshots/book-reader.webp" alt="The EPUB reader showing two columns of Pride and Prejudice" /><br /><sub><b>EPUB reader</b>: paged or scrolling, fonts, themes, search, bookmarks and notes</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/comic-reader.webp" alt="The comic reader showing a Little Nemo in Slumberland Sunday page" /><br /><sub><b>Comic and manga reader</b>: right-to-left, left-to-right or webtoon scrolling, single or double pages</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/phone-home.webp" alt="Plinthio's Home page on a phone" width="30%" />&nbsp;
  <img src="docs/screenshots/phone-player.webp" alt="The audiobook player on a phone, with chapters, speed and sleep timer" width="30%" />&nbsp;
  <img src="docs/screenshots/phone-comic.webp" alt="The comic reader on a phone" width="30%" />
</p>
<p align="center"><sub>The installable web app on a phone: Home, the audiobook player and the comic reader.</sub></p>

<sub>The demo server uses public-domain and openly licensed works: films and shows with artwork from TMDB,
<i>Little Nemo in Slumberland</i> by Winsor McCay (1905–1906, via Wikimedia Commons), and book covers drawn for the demo.</sub>

---

## 📱 Apps

| | |
| --- | --- |
| **iPhone, iPad, Mac and Apple TV** | [**Plinthio: Media Viewer**](https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680) on the App Store, free. A native player for movies, shows, comics, manga, books and audiobooks: sign in to your Plinthio server, download for offline, and use family controls. A TV signs in with a code, no password typing. Needs iOS, iPadOS, macOS (Apple silicon) or tvOS 27 or later; it also runs on Apple Vision Pro. |
| **Any phone, tablet or computer** | The installable web app (PWA) your server serves at `http://<your-server>:8088`: open it in a browser and use **Add to Home Screen** or **Install**. |
| **E-readers and reading apps** | Kobo, KOReader, Mihon and any OPDS reader, see [Apps and sync](#-apps-and-sync) below. |

<p><a href="https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680"><img src="https://img.shields.io/badge/Download_on_the-App_Store-000000?style=for-the-badge&logo=apple&logoColor=white" alt="Download on the App Store" height="40" /></a></p>

---

## ✨ Features

**Documentation:** [docs/](docs/README.md) covers setup, every feature, configuration,
troubleshooting and the API in depth. It's also on the [wiki](https://github.com/OddOmens/Plinthio/wiki), easier to browse.

### 📖 Manga, comics and PDFs
* Right-to-left, left-to-right and webtoon scrolling, set per series; single or double-page spreads; fade or page-flip turns; pinch zoom.
* Pages stream straight out of `.cbz`/`.zip`, `.cbr`/`.rar` and `.cb7`/`.7z`, identified by content (a `.cbr` that's really a zip opens fine). **PDFs** read page by page too, rendered on the server once and cached.
* `ComicInfo.xml` sets series, numbers, reading direction and age rating on scan.
* **Skipped volumes** (you watched the anime) and **mark read up to here**.

### 📚 Books
* EPUB reader: paged or scrolling, fonts, sizes, sepia/dark themes, search inside the book, bookmarks and notes.
* **MOBI, AZW3 and FB2** are read for their metadata and open in the same reader when Calibre's `ebook-convert` is installed. Calibre libraries stay in step: edits in Calibre, custom columns included, come through on the next scan.
* **Read and listen:** an ebook and its audiobook are linked automatically, and you can switch between them at the same place.

### 🎧 Audiobooks
* `.m4b` `.mp3` `.m4a` `.flac` `.aac` `.ogg`, chapters, per-book speed (0.5–4×), sleep timer (including end of chapter, with fade-out), lock-screen controls.
* **Up Next** queue, and **chapter fixing**: type chapters in, or take Audible's.
* **Podcasts:** follow a show by its feed, and new episodes download into a podcasts media folder.

### 🎵 Music
* Albums, artists, songs and genres from your files' tags (FLAC, MP3, AAC, Opus, ALAC, WAV and more), multi-disc albums and compilations, featured artists.
* A queue with play next, shuffle and repeat, **Instant Mix** from any song, album, artist or genre, lock-screen controls, and files played as they are (converted only when a device can't play them).
* Plays count the scrobbling way, and feed **Stats** and **Recap**: top songs, artists, albums and the song you had on repeat.

### 🎬 Movies, shows and anime
* **Direct play** whenever the browser can (including HEVC on Chrome, Edge and Safari), **direct stream** (video copied, audio converted) for MKV and surround audio, and **transcoding** only when needed — on Intel QuickSync/VAAPI, NVIDIA NVENC, AMD AMF or Apple VideoToolbox when available, up to 4K, with HDR tone mapped to SDR. HLS where you can seek anywhere at once, adaptive quality, audio track switching, Dolby audio passed through to the apps, embedded, sidecar and burned-in Blu-ray/DVD subtitles.
* Title pages with cast & crew, seasons with episode stills, movie collections (with the films you don't have, requestable), and extras (trailers, featurettes) kept out of browsing.
* **Skip buttons** with per-person amounts (5 s to 5 min), **pause screens** (Details, Cinematic with TMDB facts, Bedtime clock), scrub previews, skip intro/credits, up-next, Chromecast and AirPlay.
* **Watch parties:** watch together from different places, in sync, with chat.
* **Live TV** (off by default): live channels with a programme guide, from public lists or your own M3U playlists, with easy filters by category, language, country and stream host. You choose which channels to add and are responsible for having the right to watch them.

### 🗂️ Browsing and organizing
* The same ways to browse for every type: **Alphabetical**, **Creator**, **Disk folders** and **My libraries**, always one card per series; every title opens a detail page first.
* Automatic scanning (schedule + file watcher), moved-file detection, and **missing files kept** (hidden, progress intact) until an admin removes them.
* Metadata from MangaDex, Google Books, Open Library and TMDB, single or in bulk; cover uploads; health checks for missing files, duplicates and more.
* **Smart libraries** that fill themselves from rules (unread fantasy under 10 hours, recently added manga…), and any library can be a row on Home.
* Your own **libraries** ("Movies to binge", "Date night shows") mixing titles from the server and anything found on TMDB/MangaDex/Google Books/Open Library; **requests** with a review queue; **ratings** (yours, the server's, TMDB's).

### 👪 Accounts
* Admin / editor / viewer roles, enforced server-side. Content limits (Everyone/Teen/Mature, unrated on or off), **Kids Mode** (only what's been made kids-safe), expiring guest accounts, activity and sign-in history.
* **Hide a series or an author** just for yourself, without changing what anyone else sees.
* **Recap and Stats:** hours watched and listened, reading time and pages, every title finished, on a dashboard you can arrange, plus a full play history.

### 📱 Apps and sync
* Native **[iPhone, iPad, Mac and Apple TV app](https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680)**, free on the App Store; TVs sign in with a code instead of a password.
* Installable **PWA** with **offline downloads** for books, comics, PDFs and audiobooks.
* **Mihon** (Komga extension + tracker), **KOReader** progress sync, and **OPDS** readers — all signing in with a per-app API key.
* **Kobo sync** with no cable or Kobo account, **Hardcover** sync, Goodreads and StoryGraph **CSV import and export**, and a yearly **reading goal**.

### 🛠️ Running it
* One container, SQLite, no other services. x86-64 and ARM images, semantic versioning, an update banner, and an automatic database backup before every upgrade.
* Or no container at all: the **Plinthio Server** app runs it on a Mac or Windows PC from the menu bar or system tray.
* Error codes (P###) on every error, documented in [docs/error-codes.md](docs/error-codes.md).
* Everything the app does is a REST API you can script against with an API key: [docs/api.md](docs/api.md).
* Customise the server name, accent colour, layout, sign-in notice and CSS from the UI: [docs/configuration.md](docs/configuration.md).

---

## 🛡️ Security

A factual summary; details in [docs/accounts-and-access.md](docs/accounts-and-access.md).

* **Passwords:** bcrypt (cost 10), minimum 8 characters.
* **Two-factor sign-in (optional):** authenticator-app codes (TOTP) with single-use backup codes, per person. Admins can require it for sign-ins from outside the home network.
* **Away from home:** home-only by default for new servers. Admins choose whether the server can be used from outside the home network, and per person who may; checked on every request, including the reading apps.
* **Sessions:** JWTs signed with a per-install secret generated on first boot (`/config/jwt.secret`). 7-day lifetime, renewed on use; a password change or **Sign out of all devices** revokes every token at once.
* **Media URLs** carry a separate 24-hour media-only token, never the session token.
* **API keys:** shown once; stored as SHA-256 (KOReader's protocol sends an MD5 of the key; only a hash of that is kept). Apps sign in with a key, never your password. Making one needs your password, and a key can't change the password, two-factor or other keys.
* **Roles, content limits and Kids Mode** are enforced on every request, including direct file and page URLs, watch parties and the sync APIs.
* **Path checks:** file-serving routes verify the resolved path is inside its media folder.
* **Rate limits:** 10 failed sign-ins / 15 min per address, 10 wrong two-factor codes / 15 min per account, 600 API requests / min, 1200 media requests / min, 6 backups / 15 min.
* **Headers:** Helmet, with a Content-Security-Policy on by default (`CSP=report-only` or `off` to diagnose).
* **Other websites:** no cross-origin access to the API unless `CORS_ORIGIN` names a site.
* **Cookies:** none for the web app. Mihon's Komga tracker uses a session cookie honoured only on `/api/v1` and `/api/v2`, SameSite=Lax, ended by deleting its API key.
* **Logs** strip `?token=` from URLs.
* **Proxies:** `TRUST_PROXY` is opt-in, for use behind a reverse proxy only. Requests forwarded by a proxy it doesn't cover are treated as coming from outside the home network. The Tailscale and public-address add-ons run in their own container networks and set it to exactly their own address, so nothing else is believed.
* **TLS:** optional add-ons: Tailscale (a trusted `https://….ts.net` address, private) or a public web address with Caddy and Let's Encrypt, for guests. Without either, HTTPS on port 8443 with a local certificate authority you install on your devices (name-constrained to private addresses and local names).
* **Network calls:** only metadata lookups you trigger (MangaDex, Google Books, Open Library, TMDB, with the built-in key or your own), a twice-daily anonymous release check (`UPDATE_CHECK=false` turns it off) and, only if an admin turns Live TV on, the channel lists and guides they add plus the streams and logos people watch, fetched by the server. No telemetry.

Plinthio is built for trusted-network self-hosting (your home, and people you invite). It has not been audited for hostile multi-tenant or public-internet deployment. Optional two-factor sign-in is available, and admins can require it for sign-ins from outside the home network.

---

## 🚀 Install

### On a Mac or Windows PC

Download **Plinthio Server** from the [latest release](https://github.com/OddOmens/Plinthio/releases/latest)
(`…-macOS.dmg` for Apple silicon Macs, `…-Windows-setup.exe` for Windows 10/11), install it and open
it. It runs the server from the menu bar or system tray and opens the setup wizard in your browser,
with no Docker or command line needed. Details: [docs/server-app.md](docs/server-app.md).

### With Docker (Linux, NAS, or any computer with Docker)

You only need Docker, no need to clone the repo. The image is
`ghcr.io/oddomens/plinthio`, published for x86-64 and ARM (Raspberry Pi 4/5, Apple Silicon,
most NAS boxes).

**1. Install Docker** if you don't have it: [Docker Engine](https://docs.docker.com/engine/install/)
on Linux (it includes `docker compose`), or [Docker Desktop](https://www.docker.com/products/docker-desktop/)
on macOS and Windows. Synology, Unraid, TrueNAS and similar have Docker in their app centres.

**2. Get the compose file and start Plinthio:**

```bash
mkdir plinthio && cd plinthio
curl -fsSLO https://raw.githubusercontent.com/OddOmens/Plinthio/main/docker/docker-compose.yml
MEDIA_DIR=/path/to/your/media docker compose up -d
```

**3. Open `http://<your-server-ip>:8088`** and follow the setup wizard: it creates your admin
account and adds your media folders (they appear under `/media`). On a phone, use
**Add to Home Screen** to install the app.

**4. Optional: away from home.** Two add-ons, each one file next to `docker-compose.yml`:
[`docker-compose.tailscale.yml`](docker/docker-compose.tailscale.yml) for a private, trusted
`https://plinthio.<your-tailnet>.ts.net` address (each device needs the Tailscale app), and
[`docker-compose.public.yml`](docker/docker-compose.public.yml) for a public web address like
`https://media.yourdomain.com`, so guests need nothing but a browser. Plinthio starts
home-only; you choose who can use it from where. Steps, and how to check your internet
connection allows a public address: [docs/remote-access.md](docs/remote-access.md).

Settings can live in a `.env` file next to `docker-compose.yml` instead of on the command line:

```ini
# The folder holding your media, and your time zone
MEDIA_DIR=/srv/media
TZ=Europe/London
# Owner of ./config (run `id` to see yours)
PUID=1000
PGID=1000
# Which updates to take, see Updating below
PLINTHIO_TAG=1
```

The database, covers and caches go in `./config`. Plinthio only reads your media folders; it
never writes to them unless you switch on replacing originals with their converted copies
(Admin → Playback, off by default).

<details>
<summary><b>Without Compose</b> (<code>docker run</code>)</summary>

```bash
docker run -d --name plinthio --restart unless-stopped \
  -p 8088:8080 \
  -e TZ=Europe/London \
  -v "$PWD/config:/config" \
  -v /path/to/your/media:/media \
  ghcr.io/oddomens/plinthio:latest
```

To update: `docker pull ghcr.io/oddomens/plinthio:latest`, then `docker rm -f plinthio` and
run the same command again. Your data stays in `./config`.
</details>

More: hardware transcoding, several media folders, remote access over HTTPS and installing
without Docker are all in [docs/setup.md](docs/setup.md). If something goes wrong,
see [docs/troubleshooting.md](docs/troubleshooting.md).

## ⬆️ Updating

When a new version is out, admins see a banner in the app. To update:

```bash
docker compose pull && docker compose up -d
```

That's it. Before the new version first starts, Plinthio **backs up your database** to
`config/backups/` (named `plinthio-backup-before-<new>-from-<old>-….sqlite`), so every
upgrade can be undone.

**Choosing which updates you get.** Set `PLINTHIO_TAG` in your `.env`:

| `PLINTHIO_TAG` | You get |
| --- | --- |
| `latest` *(default)* | every release |
| `1` | all 1.x features and fixes, never a breaking 2.0 |
| `1.2` | bug fixes for 1.2 only |
| `1.2.3` | exactly that version, nothing changes until you edit it |

Versions follow [semantic versioning](https://semver.org): a **patch** (1.2.**3**) only fixes
bugs, a **minor** (1.**3**.0) adds features, a **major** (**2**.0.0) may ask you to change
something — its release notes will say what. Full history is in [CHANGELOG.md](CHANGELOG.md).

**Rolling back.** Set `PLINTHIO_TAG` to the version you were on, then `docker compose up -d`.
If the newer version had already changed the database, stop Plinthio and copy the matching
`plinthio-backup-before-…` file over `config/plinthio.sqlite` first.

**Automatic updates** (optional): tools like [Watchtower](https://containrrr.dev/watchtower/)
can run the pull for you. Pair them with a `PLINTHIO_TAG` of `1` so a major version never
installs itself unattended.

The update check is one anonymous request to GitHub every 12 hours; set `UPDATE_CHECK=false`
to turn it off.

### Building from source

To run unreleased changes from a checkout instead of a published image:

```bash
git clone https://github.com/OddOmens/Plinthio.git && cd Plinthio
docker compose -f docker/docker-compose.yml -f docker/docker-compose.build.yml up -d --build
```

A build from source has no built-in TMDB key: add your own under Admin → Metadata.

---

## 🛠️ Development

You need Node.js 24 (22 or newer works), **ffmpeg/ffprobe** (video), **poppler** (`pdfinfo`/`pdftoppm`, PDFs) and **7-Zip** (`.cb7` comics):

```bash
sudo apt install ffmpeg poppler-utils 7zip   # Debian/Ubuntu
brew install ffmpeg poppler sevenzip        # macOS

cd backend && npm install && npm run dev   # API on http://localhost:8080
cd frontend && npm install && npm run dev  # app on http://localhost:5173, proxying /api
cd backend && npm test                     # the test suite (each file boots its own server)
```

How the code is organised, the data model, access control and conventions are in
[docs/architecture.md](docs/architecture.md). Releasing is in [RELEASING.md](RELEASING.md).

---

## 📄 License
Plinthio is open source under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`).

- **You can** use, study, modify, fork and self-host it, for any purpose, including commercial ones.
- **If you share it:** anyone you give a copy to, modified or not, gets the complete source code under the same license.
- **If you run a modified version for others** over a network (for example, as a hosted service), you must offer those users its complete source code under the same license, too.

Copyright © Odd Omens LLC. Plinthio is distributed in the hope that it will be useful, but without any warranty; see the [license](LICENSE) for details. The libraries it uses keep their own licenses, and the fonts bundled with it are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Contributions are accepted under the same license; see [CONTRIBUTING.md](CONTRIBUTING.md).

This product uses the TMDB API but is not endorsed or certified by TMDB.
