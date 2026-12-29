# Configuration

Almost everything is set in the app. Environment variables are for how the container runs:
ports, folders, security switches. You never need to edit a config file.

## Environment variables

Set these in `docker-compose.yml` under `environment:`, or in a `.env` file next to it for
the compose-level ones.

### Compose-level (read by `docker-compose.yml`)

| Variable | Default | What it does |
| --- | --- | --- |
| `MEDIA_DIR` | `/media/library` | Host folder mounted at `/media` in the container |
| `BIND_ADDRESS` | `0.0.0.0` | Host address the ports are published on. `127.0.0.1` makes Plinthio reachable only from the host itself |
| `PLINTHIO_TAG` | `latest` | Image tag, which chooses the update channel (see [Setup → Updating](setup.md#updating)) |
| `TZ` | `UTC` | Time zone for logs and scheduled jobs |
| `TS_AUTHKEY`, `TS_HOSTNAME` | none, `plinthio` | Tailscale add-on: an auth key, and the machine's name on your tailnet ([Remote access](remote-access.md#tailscale)) |
| `TS_FUNNEL` | `false` | Tailscale add-on: `true` opens the `.ts.net` address to anyone on the internet, no domain needed ([Funnel](remote-access.md#tailscale-funnel-a-link-for-anyone-no-domain)). Exactly `true` or `false` |
| `PLINTHIO_DOMAIN` | none | Public-address add-on: the name guests use, e.g. `media.yourdomain.com` ([Remote access](remote-access.md#a-web-address-for-guests)) |
| `COMPOSE_FILE` | `docker-compose.yml` | Which files make up the stack, e.g. `docker-compose.yml:docker-compose.tailscale.yml` to keep an add-on across updates |

### Container

| Variable | Default | What it does |
| --- | --- | --- |
| `PUID` / `PGID` | `1000` / `1000` | User and group the server runs as, and that own `/config` |
| `PORT` | `8080` | Port inside the container. Leave it alone and change the published port instead |
| `HOST` | `0.0.0.0` | Interface the server listens on inside the container |
| `DATA_DIR` | `/config` (Docker), `./data` (bare metal) | Where the database, covers, caches and backups live |
| `HTTPS_PORT` | `8443` (Docker), off (bare metal) | Port for the built-in HTTPS server, next to plain HTTP on `PORT`. Empty turns it off. See [Setup → Plinthio's own certificate](setup.md#plinthios-own-certificate) |
| `TLS_HOSTNAMES` | none | Extra IPs and host names for the HTTPS certificate, comma-separated, e.g. `192.168.1.20,nas.local`. Usually unneeded: private addresses and local names are added automatically when someone signed in (or running first-time setup) uses Plinthio at that address. A public domain must be set here before the first start |
| `TLS_CERT` / `TLS_KEY` | `/config/ssl/cert.pem` / `key.pem` if present | Your own certificate and key instead of the generated ones |
| `TRUST_PROXY` | off (the add-on's own address with the add-ons) | Set when Plinthio sits behind a reverse proxy or tunnel, so rate limits, logs and the away-from-home controls see real client addresses. The add-ons set it to their own fixed addresses on a private Docker network (`10.213.47.3` and `.4` unless you changed `PLINTHIO_PROXY_*`, see [Upgrading the add-ons](remote-access.md#upgrading-the-add-ons)), so nothing else is believed. For your own proxy, use its address or subnet, not `1`. Also accepts a hop count, `true`, or an IP/subnet list ([Express's rules](https://expressjs.com/en/guide/behind-proxies.html)). Never set it without a proxy: clients could fake their address and get round rate limits. Behind a proxy without it (or with the wrong address), everyone coming through the proxy is treated as **outside the home network**, see [Already have a reverse proxy?](remote-access.md#already-have-a-reverse-proxy) |
| `JWT_SECRET` | generated | Secret that signs sign-in tokens. By default a random one is made on first start and kept in `/config/jwt.secret`. Don't put a literal secret in the compose file |
| `JWT_EXPIRES_IN` | `7d` | How long a sign-in lasts without the app being opened. The app refreshes it on every load, so regular users stay signed in |
| `MEDIA_TOKEN_EXPIRES_IN` | `24h` | Lifetime of the short-lived media-only token used in image, audio and video URLs. The player renews it when it expires |
| `CORS_ORIGIN` | none | Other websites whose pages may call the API from a browser: one origin (`https://app.example.com`), a comma-separated list, or `*` for any. Unset, no other site can (the web app is served by Plinthio itself and the phone, TV and reading apps aren't browsers, so none of them need it). Video streams stay readable cross-origin so Chromecast works. With `*`, signing in is still only accepted from Plinthio's own page; list an origin by name to let it sign in |
| `CSP` | `on` | Content-Security-Policy. `report-only` logs violations without blocking, `off` disables it. Only change this to diagnose a blocked resource |
| `API_RATE_LIMIT` | `600` | Most API requests one address can make in a minute. Past it, requests get 429 for the rest of that minute. Raise it only if many people share one address (a big household behind one router) and see "Too many requests" |
| `AUTH_RATE_LIMIT` | `60` | Most sign-in, sign-up and account requests one address can make in 15 minutes. It exists for automated tests that sign in many times from one machine; leave it unset on a real server, since a higher number makes password guessing easier |
| `TRANSCODE_LIMIT` | `4` | Most video conversions running at once across the server (remuxes have their own limit, below). Past it, new conversions wait. Each account can run 2; starting a third stops its oldest |
| `REMUX_LIMIT` | `8`, or twice `TRANSCODE_LIMIT` if that's more | Most remuxes (direct streams) being written at once across the server. Past it, new ones wait. Each account can run 3; starting a fourth stops its oldest |
| `HLS_CACHE_MAX_AGE_HOURS` | `24` | How long converted video segments stay on disk after their last use |
| `HLS_CACHE_MAX_GB` | `40` | Size budget for converted video segments. Past it, the copies unused for longest (10 minutes at least) are deleted first; one that's playing is never removed |
| `PLINTHIO_7Z_BIN` | the first of `7zz`, `7z`, `7za` on the `PATH` | The 7-Zip program used to open `.cb7`/`.7z` comics. The Docker image has one; set this only on a bare-metal install where it lives somewhere unusual |
| `SYMLINK_ALLOWED_ROOTS` | none | Extra folders that symlinks inside a media folder may point to, separated by `:`. By default a symlink is only followed when it leads into a media folder; anything else is skipped and logged |
| `TMDB_API_KEY` | none | TMDB key used when none is set in the app. A key saved in the app wins. Release images also have a built-in key (`PLINTHIO_BUILTIN_TMDB_KEY`), used when neither is set |
| `GOOGLE_BOOKS_API_KEY` | none | Google Books key for book metadata, used when none is set in the app. Optional: without one, Google Books uses its shared keyless allowance |
| `COMICVINE_API_KEY` | none | Comic Vine key for comics metadata, used when none is set in the app. Comic Vine isn't asked without one |
| `MDBLIST_API_KEY` | none | MDBList key for Rotten Tomatoes scores, used when none is set in the app. MDBList isn't asked without one |
| `EBOOK_CONVERT_PATH` | `ebook-convert` on the `PATH` | Calibre's converter, used to open MOBI, AZW3 and FB2 books in the reader and send them to a Kobo. Without it those books can only be downloaded |
| `PODCAST_ALLOW_PRIVATE_HOSTS` | off | `true` lets podcast feeds and episodes come from private network addresses (a feed served on your own network). Off, they're refused, so a feed address can't be used to reach other machines on your network |
| `UPDATE_CHECK` | on | `false` stops the twice-daily check for new releases, and with it the admin update banner |
| `UPDATE_CHECK_URL` | GitHub releases API | Where the update check looks. For testing |
| `APP_VERSION` | from `package.json` | Overrides the reported version. For development builds |

## Settings in the app

Admin settings save as you change them, except backups and custom CSS, which have a Save
button. Sections are listed in [Administration](administration.md).

| Where | Setting | Default | What it controls |
| --- | --- | --- | --- |
| Media folders | **Automatic scanning** | on, every 60 min, watcher on | Rescan of every media folder at an interval (15 minutes to a day) or at set times each day, and the file watcher, which picks up new files about 30 s after they appear. The schedule and the watcher are independent switches |
| Metadata | **Sources** | all on | A switch for each of TMDB, TVmaze, AniList, MangaDex, Comic Vine, Open Library, Google Books, Audible and MDBList, each marked with whether it needs a key. A source that's off is never contacted (searches, matching, covers, cast, ratings); with both book sources or the only source for a type off, searches answer P404 |
| Metadata | **TMDB key** | built in (release images) | Your own key, checked against TMDB when saved, replaces the built-in one. MangaDex, Google Books and Open Library need no key |
| Metadata | **Comic Vine key** | none | Needed for Comic Vine (Western comics). Free with a Comic Vine account; checked with Comic Vine when saved |
| Metadata | **MDBList key** | none | Needed for Rotten Tomatoes scores. Free for you and your household with an MDBList account; checked with MDBList when saved |
| Metadata | **Google Books key** | none | Optional. Your own key, checked with Google when saved, gives book lookups an allowance of their own instead of the shared keyless one |
| Kids Mode | **Whole media folders** | off | Makes everything in a media folder visible to Kids Mode accounts |
| Appearance | **Let people personalize** | on, each allowed | Whether people can choose their own accent colour, navigation, page width, pause screen and card style (Settings → Appearance). One switch for all, and **People can change this** on each. Anything not allowed follows the server's choice |
| Appearance | **Default language** | the browser's | The language for anyone who hasn't chosen one. People can always choose their own |
| Appearance | **Accent colour** | `zinc` | Accent colour for anyone who hasn't picked their own |
| Appearance | **Navigation** | top bar | Top navigation bar or side bar |
| Appearance | **Page width** | full width | Full width, or contained (centred, up to 1440px) |
| Appearance | **Pause screen** | Details | What movies and shows show after a couple of seconds paused: Simple, Details, Cinematic or Bedtime. See [Movies and shows](video.md#pause-screens) |
| Appearance | **Card style** | Detailed | How much each title's card shows: Poster, Title, Detailed or List. See [Home](#home) |
| Appearance | **Sidebar and top bar** | every section and tab, built-in order | The side bar's sections in order and which are shown, and which tabs the top bar keeps, with its own **People can change this**. See [Side bar and top bar](#side-bar-and-top-bar) |
| Appearance | **Name and sign-in notice** | "Plinthio", no notice | Server name (shown everywhere and in the browser tab) and a message on the sign-in page |
| Appearance | **Custom CSS** | empty | CSS applied for every user. Docs → Custom CSS Styling lists the variables |
| Features | **Ways to browse** | all on | Whether **Disk folders** and **My libraries** are offered to everyone. Alphabetical and Creator are always there |
| Features | **Ratings** | all on | Personal stars, the server average, TMDB's world score. A switched-off rating isn't sent by the API either |
| Features | **Show missing films in collections** | on | A collection also lists the films the server doesn't have, greyed out with a Request button. They never appear when browsing Movies |
| Features | **Requests: send to Seerr** | not set up | A Seerr server's address and API key. With it on, an approved request for a movie or show is sent there. See [Together → Requests](together.md#sending-accepted-requests-to-seerr) |
| Features | **Watch parties** | off | Adds "Watch Together" to movies and episodes. Turning it off ends any party in progress |
| Playback | **Subtitles** | off | Whether subtitles are on when a video starts, and in which language (each person's own, or one you pick). Each person can choose their own in Settings → Appearance. See [Subtitles by default](video.md#subtitles-by-default) |
| Playback | **Hardware acceleration** | auto | Auto-detect, a specific method (VAAPI, QuickSync, NVENC), or the CPU only. **Test** runs a real encode |
| Playback | **Converted copies** | 50 GB, Balanced quality, original size, admins only, originals kept | Background conversions of video some devices can't play (AV1, VP9, 10-bit H.264, older formats) to H.264: a size limit, the quality (Smaller files, Balanced, High quality), a largest size (original, 1080p, 720p), who may ask for one, converting a whole media folder, and optionally replacing the originals. See [Converted copies](administration.md#converted-copies) |
| Playback | **Opening sequence** | off, built-in clip | A short clip played before movies and/or episodes when someone presses Play. Replace it with your own 1–10 second MP4 (H.264, under 20 MB). See [Movies and shows](video.md#opening-sequence) |
| Backups | **Automatic backups** | on, daily, keep 7 | Scheduled backups (every 6 h to weekly, keep 1–30), a second place to copy them to, **Back up now**, and download or delete existing backups |

The Appearance section shows a **live preview** of Home, a title page, the sign-in screen
and the pause screen beside its settings; hovering a choice shows it before you pick.

**Find a setting**, above the sections in Settings and in Admin, searches section names,
setting names, their descriptions and common words, in your language and in English. Pick a
result to jump to that setting, highlighted. Admins also find Admin's settings from Settings
and the other way round. Press `/` to start typing.

### Per series and title (the title page, editors and admins)

- **Edit details:** a title's or a whole series' details, people, poster and provider match,
  or one volume's or episode's from its row. What you save is locked against scans and
  matches. See [Editing details](libraries.md#editing-details).
- **Series settings:** display name, reading direction (manga) and age rating.
- **Kids:** adds the series or title to Kids Mode.
- **Intro/credits markers** for episodes: see [Movies and shows](video.md#skip-intro-and-credits).

### Per user (Settings, everyone)

- **Profile:** your picture and role.
- **Security:** change password, two-factor sign-in, and sign out of every device.
- **Appearance** is grouped into Theme, Layout, Text, Playback, Language and Motion. Each
  setting is marked **Your account** (it follows you to every device you sign in on) or
  **This device** (a phone, a computer and a TV can each have their own). A setting the admin
  has chosen for everyone shows **Set by admin** and can't be changed.
  - **Theme:** **Light or dark** (Light, Dark, or **Match device**, which follows the
    device's own setting as it changes) and the **colour theme** are this device's; the
    **accent colour** is your account's. There are six colour themes, each with a dark and a
    light version, named for the one showing: Midnight and Snow (the default), Graphite and
    Fog, Black and Paper (true black, for OLED screens), Ocean and Sky, Dusk and Lavender,
    Mocha and Sand.
  - **Layout:** **navigation** (top bar or side bar), **page width** (full width, or
    contained at up to 1440px) and **card style** follow your account; **poster size**
    (Compact, Default or Large: how many posters sit in a row; on a phone Large is the same as
    Default) is this device's. **Sidebar and top bar** is covered
    [below](#side-bar-and-top-bar).
  - **Text:** **text size** (Small, Default, Large or Extra large; text and controls get
    bigger or smaller together) and **font**: Default (the device's own), Serif, Atkinson
    Hyperlegible (letters drawn to be hard to mix up) or OpenDyslexic. The last two ship with
    Plinthio and are only downloaded by a device that chooses them. Books keep their own
    font, set in the reader. Both are this device's.
  - **Playback:** the video **pause screen**, and **Subtitles**: follow the server's setting,
    or have them always off or always on in a language you choose. Subtitles are always
    yours to set.
  - **Language** is always yours to set.
  - **Motion:** **reduce motion** on this device: things appear instead of sliding, fading
    or zooming. Plinthio already does this when the device itself asks for reduced motion.
- **Home & browsing:** which media types you see, the page you start on, which ways to browse you use,
  and the **Home rows**: switch Continue watching, Continue reading and listening, and the
  Live TV favourites row on or off, and put them in your own order.
- **Hidden:** media folders, series, authors and titles you've hidden from your own view,
  with a way to bring them back.
- **Activity:** what you've read, watched and listened to, and your recent sign-ins.
- **Apps & API keys:** the **reading apps** setup guide, and keys for apps and scripts.
- **In the video player:** skip-back and skip-forward amounts (follow you across devices).
- **In the readers:** reading direction, page layout, page turn style; EPUB font, size and
  layout.

### The account menu

Your picture at the top right (at the bottom of the side bar) opens the account menu:
Downloads, Requests, Docs, Stats and Your Recap (and Podcasts, for editors, and Report a
problem, for admins), then a **System / Light / Dark** switch for this device, then
**Settings** and **Admin** together, and **Log out** last. It works from the keyboard: the
arrow keys, Home and End move through it, Escape closes it.

### Side bar and top bar

With the side bar layout, the side bar has two sections:

- **Browse:** All and each media type that has something in it, each with how many titles it
  holds, then Live TV.
- **My libraries:** the libraries you make yourself, like "Movies to binge" or "Date night
  shows", each with how many titles it holds. The **+** beside the section's name makes a
  new one: one you fill yourself holds one kind of title (Movies, Shows, Anime, Read or
  Listen) or any kind (Mixed), and a smart library fills itself from rules you choose. Each library's **⋮** menu renames it, shows it on Home (or takes it
  off), or deletes it. Deleting a library deletes only the library, never the titles in it.
  A library opens on the Libraries page, and **All libraries** at the end of the section
  opens that page itself.

Click a section's name to fold it away; what you fold is saved to your account. On a phone
the same sections are in the menu at the top left. The counts only include what you can see.

**Settings → Appearance → Sidebar and top bar** puts the sections in your own order, hides
the ones you don't use, and picks which tabs the top bar keeps: All, each media type,
Libraries and Live TV. Tabs that don't fit go under **More**. **Use the default** goes back to
the admin's layout.

**Admin → Appearance → Sidebar and top bar** sets the layout everyone starts with. With
**People can change this** off, everyone gets the admin's layout; their own choices are kept
for when it's back on, and folding sections stays personal.

### Home

Above the titles on Home:

- **Search** narrows what you're browsing by title, author or series.
- **Sort** by title, date added, recently opened or release date. The button beside it flips
  the direction; each sort starts the natural way round (A to Z, or newest first).
- **Filters:** progress (not started, in progress, finished, skipped), genre, and when it was
  added (this week, this month, the last 3 months). For movies, **Movie collections** shows
  one card per collection or every film on its own. The button shows how many filters are
  set, and **Clear all** removes them.
- **Group by** Alphabetical, Creator, Disk folders or My libraries (the last two when the
  admin offers them and you use them; see Settings → Home & browsing).
- **View** (the button at the end) has the **card style** and the **poster size**.

Card styles:

| Style | Shows |
| --- | --- |
| **Poster** | Just the cover, so the most titles fit on screen |
| **Title** | The cover with the title underneath |
| **Detailed** | Cover, title, creator, length and progress on a card (the default) |
| **List** | One row per title: a small cover, the title, creator, year, length and progress |

The card style follows your account. Until you pick one you get the admin's default (Admin →
Appearance → Card style); when the admin turns off **People can change this**, the View menu
shows **Set by admin** and everyone gets the default. Continue rows never use the list style.

Search, sort, filters and grouping are kept in the page's address, so Back from a title
brings Home back as you left it, and a link opens it the same way. Home narrowed to
one media folder or one of your libraries shows it as a chip in the toolbar; remove the chip
to see everything again. Picking a media type does the same.

### Per user (Admin → Users → Edit, admins)

Name, role, content limit (and whether unrated titles are allowed), Kids account, access
expiry, whether it can be used away from home, resetting two-factor, and password reset. See
[Accounts and access](accounts-and-access.md).

### Admin → Network

| Setting | Default | What it does |
| --- | --- | --- |
| **Allow access from outside the home network** | off for new servers (chosen in the setup wizard); on for servers upgraded from before 1.4.0 | Off: only home and Tailscale addresses can sign in or use anything |
| **Tailscale devices count as home** | on | Off treats Tailscale addresses as outside |
| **Require two-factor away from home** | off | Sign-ins from outside need a two-factor code |

The page also shows where the device you're using connects from, whether Tailscale and
Funnel are reaching Plinthio (with the `.ts.net` address), a step-by-step Tailscale guide
that writes the `.env` lines for you, warns about a proxy that isn't trusted
(`TRUST_PROXY`), and lists recent sign-ins from outside. See
[Using Plinthio away from home](remote-access.md).
