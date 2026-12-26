<p align="center"><img src="frontend/public/icons/logo.svg" alt="Plinthio logo" width="120" /></p>

<h1 align="center">Plinthio</h1>

<p align="center">One self-hosted server for your movies, shows, anime, music, audiobooks, books, comics and manga.</p>

<p align="center">
  <a href="https://github.com/OddOmens/Plinthio/releases/latest"><img src="https://img.shields.io/github/v/release/OddOmens/Plinthio?label=Release" alt="Latest release" /></a>
  <img src="https://img.shields.io/badge/Status-Actively_maintained-brightgreen" alt="Status: actively maintained" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL%20v3-blue.svg" alt="License: AGPL v3" /></a>
  <a href="https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680"><img src="https://img.shields.io/badge/App_Store-iPhone_·_iPad_·_Mac_·_Apple_TV-0D96F6?logo=apple&logoColor=white" alt="Download on the App Store" /></a>
</p>

<p align="center"><img src="docs/screenshots/home.webp" alt="Plinthio's Home page: Continue Watching with Metropolis, The Beverly Hillbillies and Sintel, and a Continue row of audiobooks, books and a comic" width="100%" /></p>

Plinthio runs in one Docker container, or as an app on a Mac or Windows PC. You use it from
a web app that installs on any phone, tablet or computer, or from the free
[iPhone, iPad, Mac and Apple TV app](https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680).

## Why I wanted this

As a big fan of Jellyfin (I still use it as my main source for video), I struggled to find
something that worked as well for audiobooks, books and manga. Each has its own specialized
self-hosted product, usually paired with a mostly good iOS app made by third-party
developers.

So I decided to build Plinthio: to bring all of that media together in one place, and to
make it highly customizable for the person using it.

Is it perfect? By no means. It's a passion project, one I wanted to exist, and I'm sharing it
in case others want to explore it too.

## What it does

- **Movies, shows and anime.** Plays in the browser when it can and converts only when it has
  to, using your graphics card if you have one. Skip intro, watch parties, Chromecast and AirPlay.
- **Music.** Albums, artists and genres from your files' tags, a play queue and Instant Mix.
- **Audiobooks and podcasts.** Chapters, speed control, a sleep timer and an Up Next queue.
  Follow a podcast and new episodes download on their own.
- **Books.** An EPUB reader with themes, search, bookmarks and notes. Have the ebook and the
  audiobook? Switch between them without losing your place.
- **Comics, manga and PDFs.** Right-to-left, left-to-right or webtoon scrolling, set per series.
- **Your own libraries.** Collections like "Date night movies", or smart ones that fill
  themselves from rules.
- **The whole household.** Accounts with roles, parental limits and Kids Mode, and admins pick
  what each person can see.
- **Stats and Recap.** What you watched, read and listened to, and your year in review.
- **Reading apps.** Sync with Kobo, KOReader, Mihon, OPDS readers and Hardcover, and import from
  Goodreads or StoryGraph.
- **Offline.** Download books, comics and audiobooks to your device.

Every feature is explained in the [docs](docs/README.md), also on the
[wiki](https://github.com/OddOmens/Plinthio/wiki).

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/movie.webp" alt="A movie's title page with backdrop, poster, TMDB rating, progress and details" /><br /><sub>A movie's page</sub></td>
    <td width="50%"><img src="docs/screenshots/movies.webp" alt="Browsing Movies: a grid of film posters" /><br /><sub>Browsing movies</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/books.webp" alt="Browsing Books: a grid of book covers with reading progress" /><br /><sub>Browsing books</sub></td>
    <td width="50%"><img src="docs/screenshots/book-reader.webp" alt="The EPUB reader showing two columns of Pride and Prejudice" /><br /><sub>The book reader</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/comic-reader.webp" alt="The comic reader showing a Little Nemo in Slumberland Sunday page" /><br /><sub>The comic reader</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/phone-home.webp" alt="Plinthio's Home page on a phone" width="30%" />&nbsp;
  <img src="docs/screenshots/phone-player.webp" alt="The audiobook player on a phone, with chapters, speed and sleep timer" width="30%" />&nbsp;
  <img src="docs/screenshots/phone-comic.webp" alt="The comic reader on a phone" width="30%" />
</p>

<sub>The demo uses public-domain and openly licensed works: films and shows with artwork from TMDB,
<i>Little Nemo in Slumberland</i> by Winsor McCay (1905–1906, via Wikimedia Commons), and book covers drawn for the demo.</sub>

## Install

### On a Mac or Windows PC

Download **Plinthio Server** from the [latest release](https://github.com/OddOmens/Plinthio/releases/latest)
(Apple silicon Macs, or Windows 10 and 11) and open it. It sits in the menu bar or system tray and opens the setup wizard in your
browser. [More about the app](docs/server-app.md).

### With Docker

```bash
mkdir plinthio && cd plinthio
curl -fsSLO https://raw.githubusercontent.com/OddOmens/Plinthio/main/docker/docker-compose.yml
MEDIA_DIR=/path/to/your/media docker compose up -d
```

Then open `http://<your-server>:8088` and follow the setup wizard. Images are published for
x86-64 and ARM, so a Raspberry Pi or most NAS boxes work too.

Plinthio only reads your media. Its own data lives in `./config`.

The [setup guide](docs/setup.md) covers the rest: settings in a `.env` file, hardware
transcoding, `docker run`, and building from source. To use Plinthio away from home, see
[Remote access](docs/remote-access.md).

### Updating

```bash
docker compose pull && docker compose up -d
```

Plinthio backs up its database before every upgrade. To stay on a version or roll back, see
[Updating](docs/setup.md#updating).

## Apps

- **iPhone, iPad, Mac and Apple TV:** [Plinthio: Media Viewer](https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680),
  free on the App Store.
- **Android, and anything else with a browser:** open your server's address and choose
  **Add to Home Screen** or **Install**.
- **E-readers and reading apps:** see [Reading apps](docs/sync-apps.md).

## Privacy and security

Plinthio is made for your home and the people you invite. New servers only work at home until
you choose otherwise, and two-factor sign-in is there if you want it. There's no telemetry.
The only outside requests are metadata lookups, an update check you can turn off, and Live TV
if you switch it on.

It hasn't had an independent security audit, so don't host it for strangers. The details are
in [Security at a glance](docs/accounts-and-access.md#security-at-a-glance).

## Development

You need Node.js 24, ffmpeg, poppler and 7-Zip.

```bash
cd backend && npm install && npm run dev    # API on http://localhost:8080
cd frontend && npm install && npm run dev   # app on http://localhost:5173
cd backend && npm test                      # tests
```

How the code fits together is in [docs/architecture.md](docs/architecture.md), and releasing
is in [RELEASING.md](RELEASING.md). Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Plinthio is free and open source under the [AGPL-3.0](LICENSE). You can use, change and
self-host it for anything, including commercial use. If you share it, or run a changed version
for other people over a network, you have to share its source under the same license.

Copyright © Odd Omens LLC. Bundled fonts and their licenses are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This product uses the TMDB API but is not endorsed or certified by TMDB.
