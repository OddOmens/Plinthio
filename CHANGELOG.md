# Changelog

All notable changes to Plinthio. Versions follow [Semantic Versioning](https://semver.org):
**major** (2.0.0) may need you to change something when upgrading, **minor** (1.1.0) adds
features, **patch** (1.0.1) only fixes bugs. Every upgrade backs up your database first.

Each release's section here becomes its GitHub Release notes and the "What's new" link in
the admin update banner. Add entries under **Unreleased** as you go.

## [Unreleased]

### Added
- **Choose what each account can see.** Admin → Users → Edit → **What they can see** sets, for each media folder, everything, everything except some series, shows or titles, only some, or nothing, and whether media folders added later show. A series or show counts whole, episodes added later included. It applies everywhere, like a content limit, and the person's own hiding still works on top: they can hide more and bring it back, but never reach what you left out. See [What each account can see](docs/accounts-and-access.md#what-each-account-can-see).
- **A wiki.** The documentation is now also on the [GitHub wiki](https://github.com/OddOmens/Plinthio/wiki), with a sidebar, a "where to start" page and every release record. It's rebuilt from `docs/` whenever the docs change, so it's never out of date, and pull requests that touch the docs now check that every link in them still works.
- **Music.** A new **Music** media folder type, and a **Music** tab with Home (played recently, your most played, new albums, your artists, songs to rediscover), Albums, Artists, Songs and Genres, album and artist pages, and search. Tags are read from the files (FLAC, MP3, AAC, Opus, Vorbis, WAV, AIFF, ALAC, WMA, WavPack, APE): albums are grouped by album artist across disc folders, compilations go under Various Artists, and featured artists list what they appear on. The player has a queue (play next, add, reorder), shuffle, repeat, Instant Mix from any song, album, artist or genre, and lock-screen controls; files play as they are, or are converted to AAC once when the device can't play them. See [Music](docs/libraries.md#music).
- **Music in Stats and Recap.** A song counts as played once half of it, or four minutes, has been heard. Stats has a **Music** module (time, plays, songs, artists and albums, and the top songs, artists, albums and genres), and *Everything played* groups music by album or artist. Recap has two new cards: your soundtrack (time, plays, the song on repeat, top songs) and your top artists and album. The iPhone, iPad and Mac app plays Plinthio music and shows Recap too.
- **Seek anywhere in a converted video.** A conversion is listed whole from the start, and jumping ahead starts converting from there instead of waiting for it to catch up. Parts already converted are reused.
- **4K and HDR conversions.** With a hardware encoder, conversions add 1440p and 2160p for 4K sources. HDR10, HLG and Dolby Vision are tone mapped to SDR when converted, so they no longer look washed out.
- **Surround sound for the apps.** Apps say which audio their device plays: Dolby Digital and Dolby Digital Plus are passed through untouched, and DTS or TrueHD becomes 5.1 AAC instead of stereo. Each audio track is judged on its own, so a DTS second track no longer plays as the first track's codec.
- **Blu-ray and DVD subtitles.** Picture subtitles (PGS, VobSub, DVB) are listed with **in picture**, and the server draws the chosen one into the video.
- **Playback speed for video**, 0.5× to 2×, in the player's settings menu.
- **Collections from Plinthio.** Hand-picked films and shows for the season: Christmas, Halloween, Thanksgiving, Valentine's Day and Summer nights each show as a row on Home in their season, and Family movie night and Best Picture winners are there all year. Titles the server has play straight away; the rest are suggestions, greyed out, with **Request** and **Add to library**. All of them are on the Libraries page and at `/collections`, and **Save as library** makes your own copy. Kids Mode and content-limited accounts only see what's on the server. Admins switch the feature, the suggestions or each collection in Admin → Features. Needs a TMDB key. See [Collections from Plinthio](docs/together.md#collections-from-plinthio).
- **Add what you've watched or read elsewhere.** Admins and editors can add a film, show or book the server doesn't have as history: **Libraries → Add watched or read**, or **Watched it** / **Read it** on a title in a library. It's marked finished, shown greyed out like an offloaded title, and taken over by the real file if it's ever added. A show gets every aired episode from TMDB. See [Titles you've watched or read elsewhere](docs/libraries.md#titles-youve-watched-or-read-elsewhere).

### Changed
- **Adding to a library is one search.** **Add titles** finds titles on the server as you type, then titles outside it, each with **Add** or **Added** (tap again to take it out). A long library has **Find in this library**, and **Select** removes several titles at once. A title in a library that the server keeps as history now shows **Offloaded** instead of **Not on the server**.

### Fixed
- Posters of offloaded titles didn't load on their page, in libraries or in collections.

## [1.18.0] - 2026-12-24

### Added
- **Import from other apps.** Settings → Sync & history → **Import from another app** brings your history over from other reading apps and e-readers, reading and comic servers, film and anime trackers, and media servers. Bring finished books, films and episodes with the date of every read or watch, reading progress and resume points, reading time, ratings on any scale (turned into half stars), want-to-read lists and watchlists, highlights with their notes, bookmarks, and collections, shelves and lists as libraries. Each app shows the steps for its export files, or reads its server directly with an address and a key or your sign-in, used for that one import and never kept; trackers can also be read by username. A preview shows what will be added, what's already here and what has no match before anything is saved. Titles match exactly by the ids, ISBNs, file fingerprints or file names the other app keeps, then by title in any script. Highlights are placed at the same passage in your EPUB, so they show in the reader straight away. Importing again adds nothing twice, nothing is removed, and your own ratings and progress that is further along are kept. Your welcome steps offer the import as well, and it can be skipped. See [Importing from other apps](docs/sync-apps.md#importing-from-other-apps).
- **Servers people may import from** (Admin → Features): servers on your local network can only be imported from by admins, unless they are listed here.

### Changed
- **Libraries are yours.** Libraries are now the collections each person makes, like "Movies to binge" or "Date night shows": make one with **+** in the side bar or on the Libraries page, choose whether it holds one kind of title or any kind, and rename, delete or show it on Home from its menu. A title's page has **Add to library**. The folders an admin adds are now called **media folders** everywhere, and the side bar's "You" section is gone. See [Libraries](docs/together.md#libraries).
- **Lists, smart lists and folders are one feature: libraries.** One Libraries page shows them all, with filters for each kind of media and a search. Every library opens in the same view, and one **Add to library** picker (on cards and title pages) replaces the separate list and folder buttons. A library can mix movies, shows and books, keep its own order and hold titles that aren't on the server yet. Existing lists and folders keep their titles and order.
- **Shelves are now Home.** Settings → Shelves is **Home & browsing**, and its shelf views are **Ways to browse**. Searches and messages that meant the whole server no longer say "library" (the search box just says **Search**), and the setup steps use sentence case.

### Fixed
- The **My libraries** way to browse on Home left out titles that were only in a library made on the Libraries page, and counted one library too many. Each library's count now matches the cards it shows, so a series counts once.
- A Kobo can sync a library for reading made on the Libraries page, or a smart library for any media, and the OPDS reading lists feed has every library for reading.
- A library's count in the side bar includes offloaded titles for every kind of library, as the library's page shows them.
- A library's menu in the side bar opens below the whole row, and from the keyboard it starts on its first item. Confirmation questions start on Cancel when the action can't be undone, and return to where you were.
- Library cards with a cover that fails to load show the placeholder instead of a broken image.
- With **Require two-factor away from home** on, an account without two-factor signing in from outside only heard "Invalid username or password", even with the right password. That answer now says an account may also need two-factor or be limited to the home network (it is still the same for every refused sign-in from outside, so it confirms nothing). The real reason is kept in the sign-in history and shown in Admin → Activity and in your own Settings → Sign-ins & history. Admin → Network lists the accounts two-factor turns away, Admin → Users marks them, and their first-run welcome offers to set two-factor up.

## [1.17.0] - 2026-12-24

### Added
- **A new editor for titles and series.** Editing details opens a larger editor with tabs for details, people, description, tags, artwork and identifying a title from a provider. It loads the current details before anything can be changed, saves only what you changed, and stays open showing "Saved". Choosing a match shows the current and incoming details side by side, so you pick which fields to take. Posters you upload, paste or pick are previewed and written when you save. Each episode or volume has its own **Edit details**, and Admin → Metadata can edit several selected titles at once. See [Editing details](docs/libraries.md#editing-details).
- **Edits stay put.** Every field someone saves is locked, so scans, automatic matching, title cleanup, Calibre edits and film collections leave it alone, and an uploaded or chosen poster is never replaced automatically. Each field shows a lock you can open again. If someone else saved the same title after you opened it, Plinthio says so and lets you reload instead of overwriting their change.
- **Colour themes.** The six themes from the iOS app: Midnight, Graphite, Black (for OLED screens), Ocean, Dusk and Mocha, each with a light version (Snow, Fog, Paper, Sky, Lavender, Sand). Pick one in Settings → Appearance; it's saved on each device.
- **Find a setting.** Settings and Admin have a search that finds a setting by name or by what it does (try "subtitles", "2fa" or "tmdb"), takes you to it and highlights it. Admins also see matches from the other page.
- **A side bar with more in it.** In the side bar layout, sections for your media types, libraries, lists and collections show how many titles each holds, and fold away. Settings → Appearance → Navigation lets you reorder or hide sections and choose which tabs the top bar shows; admins can set the starting layout for everyone and decide whether people may change it.
- **Shelf toolbar.** Every shelf has its own search, a sort with an up/down direction, and a Filters panel for progress, genre, date added and film collections. Search, sort and filters stay in the address, so Back from a title returns to the shelf as you left it.
- **Card styles.** The View button on the shelf switches between posters only, posters with titles, detailed cards (as before) and a list. Your choice follows your account; admins can set the default and lock it.
- **Your devices.** Settings → Devices lists every browser, app and TV signed in to your account, where it is (at home, on Tailscale or away), when it signed in and when it was last used. Rename a device, sign one out, or sign out all the others. Admins see each person's devices in Admin → Users and can sign one out. Devices signed in before this update appear after they next renew their sign-in; nobody is signed out by the update. See [Your devices](docs/accounts-and-access.md#your-devices).
- **Link a device** in the account menu opens the page where you enter the code a TV or other device shows when you sign it in.
- Admin → Metadata lists titles 100 at a time with **Load more**, sorts by title, date added or last edit, and marks chosen posters and locked fields.

### Changed
- **The account menu** puts a System / Light / Dark switch first, then Settings and Admin together, and works from the keyboard.
- **Settings → Appearance and Admin → Appearance** are grouped by topic (theme, layout, text, playback, language) and say which settings follow your account and which stay on this device.
- Downloads, Requests and Stats now have the app's navigation.
- Titles sort without regard to upper or lower case.

### Fixed
- Saving from Admin → Metadata could clear most of a title's details, because the editor opened before it had loaded them.
- Saving a series copied one episode's description, date and people onto every episode, and cleared age ratings and languages.
- A rescan of a changed or upgraded file could put back the old title and remove or replace a poster that had been uploaded.
- An uploaded poster could be swapped for a provider's poster within the hour.
- Uploading a poster closed the editor and dropped what you had typed.
- Removing a film from its collection was undone the next time its page opened.
- Searching from any page other than Home lost what you typed.
- Covers on Stats and Recap, and in the editor, could keep showing an old poster after it was changed.
- A failed poster download during a save was reported as a success.

## [1.16.0] - 2026-12-21

### Added
- **Plinthio Server for macOS and Windows.** Run the Plinthio server on a Mac (Apple silicon) or a Windows PC with nothing else to install: no Docker and no command line. It's the same server, with Node.js, ffmpeg, poppler and 7-Zip inside the app, and it lives in the menu bar or system tray with a small window for its addresses, the port, starting at login, the data folder and the log. It restarts the server if it stops, and every device in the home uses it like any other Plinthio server. Installers are attached to each release from now on. See [Plinthio Server for macOS and Windows](docs/server-app.md).
- **Hardware transcoding with Apple VideoToolbox and AMD AMF,** for the Mac and Windows app. On Windows, NVIDIA and Intel QuickSync are found as well.
- **Folder picking that suits the computer.** Browse follows the server's own kind of paths (`C:\Media\Books` on Windows) and lists the drives above a drive's top folder. The update notice and folder hints explain the app's way when the server runs in it.

### Fixed
- **Replacing an original with its converted copy** (Admin → Playback) did nothing for a library inside a linked folder, or reached through a short Windows folder name. It works there now.

## [1.15.0] - 2026-12-21

### Added
- **Smart lists.** A list can fill itself from rules: unread fantasy under ten hours, manga added this month, audiobooks narrated by someone you like, books with no audiobook yet. Combine rules on type, progress, author, narrator, series, genre, publisher, language, format, library, your rating, length, pages, release year, when it was added or opened, and other lists; sort, shuffle, cap it, or keep one title per series. It updates by itself. **New smart list** is under the lists on any tab. See [Smart libraries](docs/together.md#smart-libraries).
- **Lists on Home.** **Show on Home** on any list or smart list puts it on your Home page as a row.
- **Read and listen to the same book.** When the library has both the ebook and the audiobook of a title, Plinthio links them, and **Listen** / **Read the ebook** carries your place from one to the other. Editors can link or unlink editions by hand. See [Reading and listening to the same book](docs/reading-and-listening.md#reading-and-listening-to-the-same-book).
- **Up Next.** Queue audiobooks and podcast episodes; when one ends the next starts. The queue is in Now Playing and follows your account.
- **Fix an audiobook's chapters.** Editors can type chapters in, or take Audible's (by search or ASIN, with a shift for a different intro). The file isn't changed.
- **Podcasts.** A new **Podcasts** library type: follow shows by their feed, and new episodes download by themselves every six hours. See [Podcasts](docs/libraries.md#podcasts).
- **MOBI, AZW3 and FB2 books.** Their metadata and covers are read, and they open in the book reader (and go to a Kobo) when Calibre's `ebook-convert` is installed (`EBOOK_CONVERT_PATH`).
- **Calibre libraries stay in step.** Changes made in Calibre are picked up on the next scan, and Calibre's custom columns show on the title page.
- **Kobo sync.** Point a Kobo e-reader at Plinthio and books and reading progress sync over Wi-Fi, with no Kobo account. Send everything, or one list. See [Kobo](docs/sync-apps.md#kobo-built-in-sync).
- **Hardcover sync, and Goodreads/StoryGraph import and export.** In **Settings → Sync & history**: send finished books and ratings to Hardcover, import a Goodreads or StoryGraph CSV (finished dates, ratings, and a Want to Read list), and download your history in the same format.
- **A yearly reading goal**, in **Settings → Sync & history** and on Stats, with how far ahead or behind you are.
- **Faster and slower listening:** audiobook speed now goes from 0.5× to 4×.
- **Error codes** P115, P204–P206, P313, P314, P405, P406 and P508–P510 for the new features.

### Fixed
- **Text size.** Large and Extra large are gentler steps (17px and 18px text instead of 18px and 20px), and settings tiles, Stats, Admin → Health, Live TV and the library and activity lists no longer let words run out of their boxes at the bigger sizes.

### Security
- Updated libraries, including a new major version of the one that sets the server's security headers. The headers Plinthio sends are unchanged, and nothing needs doing when you upgrade.

## [1.14.0] - 2026-12-08

### Added
- **Hide a whole series, or everything by an author.** If someone else on the server loves a series you don't want to see, open the ⋯ menu on its card (or the buttons on its page) and choose **Hide Series** or **Hide Author**. It works for every kind of media: book, audiobook and manga series and authors, TV shows and their creators, anime and their studios, movie collections and directors. Everything in it disappears from your shelves, search, Continue and reading apps, in every library, Books and Audiobooks alike, and titles added later stay hidden. Only your account changes; **Settings → Hidden** lists what you've hidden and brings it back. To see only some kinds of media, switch whole libraries off on the same page. Apps can sync all of this from `GET /api/hidden`. See [Hiding titles and libraries](docs/accounts-and-access.md#hiding-titles-and-media-folders).

## [1.13.0] - 2026-12-06

### Added
- **Recap and stats: how much you've watched, listened to and read.** Plinthio now keeps a play history: hours watched, hours listened, reading time and pages, and every title finished (finishing one again counts again). **Your Recap** (account menu) tells your year as animated full-screen cards that move on by themselves (press and hold, or the pause button, to stop): total time, your most-watched, most-played and most-read, top genres, biggest month and day, longest streak, what you went back to, and the whole server's total. **Stats** (account menu, also in Settings) shows any year, month or all time with charts and top lists, and **Admin → Stats** shows the whole server and each person's totals. Only playing forward counts, so seeking and skipping ahead don't, and audiobook time is your time at the speed you listen. The app's players, the TV app, KOReader and Mihon all count. **Compare with others** (off by default) shares your totals, never your titles, with others who turn it on. On the first start, Plinthio estimates earlier history from saved progress and viewing sessions, marked as estimated. See [Recap and stats](docs/together.md#recap-and-stats).
- **Stats is a dashboard you can arrange.** Pick any day, month, year, date range or all time, or a quick pick (Today, Last 7 days, Last 30 days, This month, This year), and step back and forth with the arrows; click a bar or a day in a chart to open it. **Customize** shows, hides and reorders the modules (overview, time by day or month, every day, by type, highlights, time of day, day of the week, each top list, played again, everything played, the whole server, the comparison), saved to your account. New modules: by type, highlights (current and longest streak, biggest day, first play) and day of the week.
- **Everything played: your history as a list** (Stats and Admin → Stats). Every title in a year, month or all time with its time, pages, finishes, days played and last played, sortable by any column, searchable, filterable by type, and groupable by series, author, genre or type (admins also by person). **Download CSV** saves the whole list.

### Fixed
- **Dropdowns look the same everywhere and are readable in both themes.** With the app in dark mode on a light system (or the other way round), a dropdown's open list could show light text on a light background, and date fields had a dark calendar icon on a dark field. Lists and date pickers now follow the app's theme, and every dropdown has the same shape, arrow and spacing.
- **Recap plays smoothly.** The cards were redrawn on every animation frame to move the progress bar, which made Recap lag on phones and slower computers; now only the bar moves. The background is lighter to draw, and the next card's covers load ahead.

## [1.12.0] - 2026-12-03

### Added
- **A TV can be signed in with a code instead of a password.** The Plinthio app on a TV shows an eight-character code. Open **Settings → Apps & API keys → Sign in on a TV** (or the `/link` page the TV names) on a phone or computer where you're already signed in, enter the code, and approve: the TV is signed in as you without anyone typing a password with the remote. A code works once and for ten minutes. The page names the device and says whether it's on your home network, and a TV outside the home is held to the same rules as signing in from there. Only a signed-in session can approve a code, never an API key. Needs a version of the TV app that offers it. See [Signing in and sessions](docs/accounts-and-access.md#signing-in-and-sessions).
- **Error code P114:** the sign-in code is not right, or has expired.

### Fixed
- **Security updates:** two packages the server is built with (`tar` and `minimatch`) are on versions with known problems fixed. Neither handled anything sent to a running server, so no server was exposed.
- **An audiobook split into parts is one book.** A folder of parts, such as `Quiet-Part01.mp3` to `Quiet-Part09.mp3` or one file per chapter, showed up as a series with every part as its own book, and each had to be started by hand. Plinthio now lists it as one book, named after the parts' album tag (or their folder), with a chapter for each part, and it plays straight through in the app, on the lock screen and in offline downloads. Parts belong together when their titles or file names match once the part numbers are taken out; separate books kept in one folder stay separate. Plinthio joins the parts into one file in its own data folder (`joined/`) and never changes your files. MP3 and AAC parts are joined as they are, in seconds; other formats are converted to AAC. Listening progress saved on one part doesn't carry over to the joined book. See [Audiobooks](docs/libraries.md#audiobooks).

## [1.11.0] - 2026-11-24

### Added
- **Subtitles can start switched on** (Admin → Playback, and Settings → Appearance). An admin sets whether videos start with subtitles and in which language: each person's own, or one for everyone. Each person can follow that, or choose Off or On with their own language, and their choice wins. Before, subtitles had to be switched on from the player's menu for every video. A video without subtitles in that language starts without them. See [Subtitles by default](docs/video.md#subtitles-by-default).
- **Plinthio asks before an anime episode plays in a language you don't have set.** When an episode's audio isn't in your language and no subtitles are about to show, you choose to play it with subtitles, in your language if the file has that audio, or as it is. The answer is kept for the rest of the series on that device. Nothing is asked when the file doesn't say what language it's in.
- **Audio and subtitle tracks are listed by language name**, such as "Japanese" rather than `jpn`, in your own language.
- **Requests are marked as added by themselves.** After each library scan, a request whose title is now in the library becomes **Added** without anyone pressing a button. Before, someone had to notice the title had arrived and mark the request by hand. A movie or show is found by its TMDB id where the library knows it, otherwise by name (and for a movie, the year). Each request is only marked this way once, so one a reviewer moves back is left alone. See [Requests that handle themselves](docs/together.md#requests-that-handle-themselves).
- **Requests can be approved automatically** (Admin → Features → Requests). Choose **Admins and editors** to have their own requests approved as they make them, or **Everyone** to approve every request. An approved movie or show goes on to Seerr when that's set up, so a request can go from asked to on its way with nobody reviewing it. Accounts with Kids Mode or an age rating limit always wait for a reviewer. Off by default.
- **More ways to make Plinthio look right on each device** (Settings → Appearance → This device). Like text size, these are kept on the device, so a phone, a computer and a TV can each have their own, and an admin can't lock them.
  - **Light or dark: Match device.** Follows the device's own light or dark setting as it changes. Before, light or dark could only be switched by hand.
  - **Font.** The device's own font (as before), a serif, Atkinson Hyperlegible (letters drawn to be hard to mix up, for low vision) or OpenDyslexic. The two named fonts ship with Plinthio, so nothing is fetched from another site, and a device only downloads one when it's chosen.
  - **Poster size.** Compact fits more posters in a row and Large fewer.
  - **Reduce motion.** Things appear instead of sliding, fading or zooming. Plinthio now also does this fully when the device asks for reduced motion; before, only a few animations stopped.
- **Home rows** (Settings → Shelves). Switch Continue watching, Continue reading and listening, and the Live TV favourites row on or off, and put them in your own order. This follows your account to every device.
- **Text size** (Settings → Appearance). Choose Small, Default, Large or Extra large, and text, buttons and spacing all get bigger or smaller together. Before, the only way to change the size was the browser's own zoom, which an installed app on a phone doesn't have. The size is kept on each device rather than on your account, so a phone and a computer can each have their own, and it applies on the sign-in page too. An admin can't lock it.
- **Accepted requests can be sent to a Seerr server.** Add your Seerr address and API key in Admin → Features → Requests, and when an admin or editor presses **Approve · Send to Seerr** on a film, show or anime request, Plinthio asks Seerr for that title (a show with all its seasons). Before, accepting a request only changed its status, and someone had to add the title elsewhere by hand. The review queue shows **Sent to Seerr**, **Already in Seerr**, or why it couldn't be sent, with **Send again**; a failure never undoes the approval. Books, manga, audiobooks and titles not found on TMDB stay in Plinthio's queue. The API key is checked before it's saved, kept on the server and never shown again. Off until you set it up. See [Sending accepted requests to Seerr](docs/together.md#sending-accepted-requests-to-seerr).
- **Error code P507:** Plinthio could not connect to the Seerr server.
- **Films and shows are identified by the ids your files already carry.** A tag in a folder or file name (`{tmdb-603}`, `{imdb-tt0133093}`, `{tvdb-81189}`, or the `[tmdbid-603]` and `[tmdbid=603]` spellings) and an `.nfo` beside a film or in a show's folder (`movie.nfo`, `<file name>.nfo`, `tvshow.nfo`) now say exactly which title a file is. Before, every title was found by searching TMDB for its name, which could pick the wrong one when two share a name. With an id, the poster, cast and crew come from that exact title; with only an IMDb or TVDB id, the TMDB one is looked up from it. Ids are read when a file is added and again whenever its tags or `.nfo` change, so a match you make by hand afterwards is kept. Libraries without tags or `.nfo` files work as before. See [Ids in names and .nfo files](docs/libraries.md#ids-in-names-and-nfo-files).
- **Lists know a title is in your library even when its name is spelled differently on disk.** A title added to a list from TMDB is matched to your library by its TMDB id first, and by name only when the library doesn't know the id.
- **AV1, VP9 and VP8 video plays on devices that can't decode it.** Most Apple devices can't decode AV1 (only iPhone 15 Pro, M3 Macs and later can), and none decode VP9 or VP8. Apps can now tell the server which video codecs their device plays (`?videoCodecs=h264,hevc`), and the server converts anything else to H.264 as it streams instead of sending it untouched. The web app does the same in browsers that can't play AV1.
- **Converted copies** (Admin → Playback). The server can convert a video once, in the background, and play that copy on devices that need it, so nothing has to be converted while you watch. The copy is H.264, which everything plays. Queue a whole library from Admin → Playback, or press **Convert** on a film's page (**Convert all** on a series, for admins). Copies are kept in the data folder (`compat/`), never in a library, so each title still appears once. Conversions run one at a time, in a queue that survives restarts, and pause while someone is watching something the server is converting live.
  - **What gets a copy:** anything that isn't already 8-bit H.264 or HEVC. That is AV1, VP9 and VP8, and also 10-bit H.264 and older formats such as MPEG-2, MPEG-4 (Xvid, DivX), VC-1 and WMV, which no browser plays. Interlaced video is deinterlaced.
  - **Quality and largest size:** Balanced (the default) looks good on any screen at about 4–8 GB for a 1080p film; High quality is hard to tell from the original and about half as big again; Smaller files saves about a third. Copies keep the video's own size unless you set a largest size of 1080p or 720p, which makes 4K videos far smaller. Nothing is ever enlarged.
  - **Size limit:** copies stop being made once they add up to the limit you set (50 GB by default).
  - **Who can ask:** admins, or everyone if you allow it.
  - **New videos, automatically (off by default):** with **Convert new videos automatically** on, each library scan queues the new files that need a copy, so anything added later is ready for every device without you doing anything.
  - **Replace the original (off by default):** a finished copy can take the original's place in your library, and the original file is deleted. The title keeps its progress, ratings and artwork. This is the only thing in Plinthio that changes your media files, and it needs the media folder to be writable.
  - **When one fails:** the list says why, with an error code, and **Try the failed ones again** puts them back in the queue. If the graphics chip can't do a conversion, the server does it on the CPU instead of failing.
  - **In the log:** Admin → Logs records each conversion starting and finishing (with both file sizes), every failure with its code, each original that was replaced, and who switched replacing originals on or off.
- **Error codes for converting:** P310 (the video needs no copy), P311 (the size limit for copies was reached) and P312 (only admins can convert on this server).

### Changed
- **The review queue's buttons say what they do.** **Accept · Pending add** is now **Approve** (or **Approve · Send to Seerr** when the request will go to a connected Seerr server), and **Accept · Added** is now **Mark as added**. A request's status reads **Approved** or **Added**. What the buttons do hasn't changed.
- **The server's output says who made each request.** Each request line in `docker logs plinthio` now starts with the visitor's address and ends with their browser or app, for example `203.0.113.7 GET /api/items 200 4.1 ms - 512 "Mozilla/5.0 …"`. Before, the line had no address, so a scan or a run of wrong passwords from the internet couldn't be traced, and a log watcher that blocks repeat offenders had nothing to act on. Behind a reverse proxy this is the visitor's own address when `TRUST_PROXY` covers the proxy (the Tailscale and public add-ons set it for you). The lines are no longer coloured.

### Fixed
- **Choosing another audio track works on videos that play without converting.** For a file the browser plays as it is, picking a different audio track in the player's menu reloaded the same sound. The player now gets that track from the server.
- **Tick boxes are no longer squeezed to a sliver.** A tick box beside a long description, such as the three in Admin → Network, was drawn only a few pixels wide and was hard to see or hit. Tick boxes and radio buttons now keep their size everywhere.
- **Id tags no longer end up in titles.** A film in a folder such as `Arrival (2016) {tmdb-329865}` was titled with the tag, and a number inside a tag could be taken for the release year. Tags are now left out of titles and series names, and titles and series that already have one are tidied on the next scan. A series keeps its settings and Kids Mode entry when its name is tidied.
- **Saved positions survive the history-table upgrade, and damaged ones are repaired.** An earlier upgrade copied the clock time (for example `20:44:06`) into each saved video and audio position instead of the seconds, so resuming started from the wrong place. The upgrade now copies the real value, and on start the server rebuilds any damaged position from the saved percentage and the runtime, to within 1%. Books and comics keep their saved page.

### Security
A second review of the server and web app. Nothing here needs action when you upgrade, but **if you use KOReader sync and a copy of your database or backups may have been read by someone else, delete and re-make your KOReader API keys** (see the first point).

Sign-in and accounts:
- **The key KOReader sync checks is no longer stored as is.** The database kept the exact value KOReader sends, so a copy of the database or a backup was enough to sign in to sync as that key's owner. It now keeps a one-way hash of it, and existing keys are converted when the server starts; KOReader keeps working without changes. Backups and the pre-upgrade copy made before this version still hold the old values, which stay valid until the key is deleted.
- **Wrong two-factor codes are held back when turning two-factor off or making new backup codes.** A right password used to reset the count, so the limit of ten wrong codes never took effect there. Codes now have a count of their own that only a right code clears.
- **Turning on two-factor respects the hold** after too many wrong codes, for right codes as well as wrong ones, and a setup that isn't finished within 15 minutes has to be started again.
- **An API key can't reset its own owner's password or two-factor.** The admin reset routes need a signed-in admin and refuse your own account; change your own in Settings → Security, which asks for your password and a code.
- **An editor with a content limit can no longer edit the library**, since editors can change age ratings. Admin → Users refuses the combination, as it already did for Kids Mode.
- **Watch-party streams end when an account is deleted, expires, is signed out everywhere, or is restricted**, and members are re-checked every 30 seconds.

Content limits and hidden titles:
- **Extras follow their film.** Extras of a film that is hidden or above someone's content limit were still listed and playable; they now count as hidden too, and no longer appear in the folder list for anyone.
- **Subtitles belong to the video with the longest matching name**, so "Film.Unrated.en.srt" beside "Film.mkv" and "Film.Unrated.mkv" is only offered with the unrated cut.
- **The OPDS catalogue only lists libraries with something the account may see.**
- **"Add to list" no longer confirms that a hidden title exists**; it answers the same as for a title that doesn't.

Smaller fixes:
- **Editors no longer see the full path of files on the server**, only the folder inside the library. Searching by path in Admin → Metadata is for admins.
- **Folder artwork and `metadata.opf` are only read from inside a library**, like the media itself; a symlink leading elsewhere is skipped.
- **Text from a request or a file can't start a new line in the server's output,** so nobody can add a fake line to the request log, signed in or not.
- **Admin → Network's reverse-proxy hint only shows addresses on this machine or the home network,** and says that any device can send forwarding headers: check it against your proxy's own address before copying it into `TRUST_PROXY`. It clears after a day.
- **Rendered PDF pages are cleaned out of the cache** like other cached media, instead of being kept forever.
- **Signing in as someone else on the same browser clears the previous person's downloads**, even when their session had already expired.
- **Scanner requests get "not found" instead of the app.** Bots ask every public server for files such as `/.env`, `/.git/config`, `/wp-login.php` and `/info.php`. Plinthio has none of these and never exposed anything, but it answered with the app's own page and a success code, which made the server look like a hit and hid the scan among normal traffic. These now return 404.

## [1.10.0] - 2026-11-10

### Fixed
- **Pages no longer get stuck, show the wrong thing, or say "empty" when something failed.** A pass over every loading, saving and error state in the web app:
  - **Failed loads say so.** The shelf, list pages, requests, folder and bookmark pop-ups, Live TV guide and search, Logs, Activity, Kids Mode and Hidden titles used to show "nothing here" when they couldn't load. They now say they couldn't load; the shelf, Live TV and manga reader also get a Try again button. A manga volume whose pages can't be loaded says so instead of showing a broken page. Book search skips a chapter it can't read instead of reporting "No matches".
  - **Quick clicks land on the right thing.** Switching titles, channels, lists, filters or tabs quickly could show the previous one's answer: another title's details, another channel's name or error, the wrong list, or the last person's activity. Only the newest answer is shown now.
  - **No more doubles.** Double-clicking or pressing Enter twice no longer creates two folders, lists, bookmarks or highlights, removes an entry twice, or scans a library twice.
  - **The title page no longer goes blank after every action.** Marking an episode watched, closing the reader or applying metadata used to reload the whole page and lose your place; it now updates in place.
  - **Grouped shelves can't freeze the tab.** Switching to Creator or Disk folder view while another page was loading could hang the browser.
  - **Audiobooks resume where you left them.** Starting another book before the first had loaded could start it at the first one's position, or save it as position 0.
  - **Saves that overlap keep both changes.** Changing two settings quickly, where one save failed, no longer undoes the other. The admin Backups page no longer saves default settings if it couldn't load the real ones. Opening Libraries no longer saves the automatic-scan settings and flashes "Saved".
  - **Setup can be finished after a hiccup.** If a step after creating the account failed, trying again was refused with "already set up".
  - **Leaving a reader ends its session.** Closing a reader or player quickly could leave it showing as "viewing" in Admin → Activity forever, and leaving a book with the browser's Back kept it working in the background.
  - Smaller fixes to stale errors and "Saved" messages, spinners stopping early, and timers left running.

### Changed
- **Subtitles inside a video load instantly the second time.** They are extracted once and kept, at most two extractions run at a time, and one stops if you leave. Subtitle files over 8 MB are not read.
- **Direct streams have limits too:** three per account and eight across the server (`REMUX_LIMIT`). The converted-video cache now has a size budget (`HLS_CACHE_MAX_GB`, 40 GB); the longest-unused copies go first.
- **"Sign out of all devices" also revokes your API keys,** and changing your password offers to. Reading apps signed in with a key need a new one afterwards.

### Security
A full review of the server, the web app, the Docker files and the release pipeline. **Three things may need action when you upgrade:**
- **Tailscale and public-address add-ons: re-download the add-on files and recreate the containers** (Away from home → Upgrading the add-ons in the docs). With the old Tailscale add-on file, any device on your tailnet could reach Plinthio around the HTTPS front door, where it was counted as a home device and could fake its address. Both add-ons now run in their own container network, Plinthio believes only their exact addresses, and the public-address proxy's control API is off. Your Tailscale sign-in and certificates are kept.
- **Behind your own reverse proxy, set `TRUST_PROXY` to the proxy's address.** Without it every visitor used to look like a home device, so home-only access and two-factor away from home did nothing, and a new server could be set up by a stranger. Visitors arriving through a proxy Plinthio wasn't told to trust are now treated as away from home.
- **Symlinks in a library are followed only into a library folder.** A link such as `book.epub -> /config/jwt.secret` used to be catalogued and served. Links that lead elsewhere are now skipped and logged; if you link to a separate media folder on purpose, name it in `SYMLINK_ALLOWED_ROOTS`.

Sign-in and accounts:
- **Making an API key and turning on two-factor ask for your password.** API keys can no longer change the password or sign the account out everywhere, and wrong passwords on those forms are limited per account.
- **Wrong two-factor codes are limited per account,** not only per address, and repeated failures show in Admin → Logs.
- **"Require two-factor away from home" also applies to sessions started at home.**
- **From outside, a refused sign-in no longer reveals whether the password was right.** The real reason is in the sign-in history.
- **Other websites can't call the API from a browser** unless `CORS_ORIGIN` names them (it used to default to any site), and can't attempt sign-ins from a page opened on your home network.
- **First-time setup only runs when the server is opened by its IP address or a home-network name.**
- **Backups copied to a second folder no longer include the server's sign-in key** unless you turn that on in Admin → Backups. Anyone who could read that folder could have signed in as an admin. The page warns if an older copy is still there; without the key, a restore asks everyone to sign in and set up two-factor again.
- **Mistyped usernames (often a password in the wrong box) are no longer kept in full** in the sign-in history.

What accounts can see:
- **Titles hidden from everyone no longer leak through their ids,** and intro/credits markers of a hidden title aren't readable.
- **Kids Mode and content-limited accounts** see only libraries that have something for them, can't read settings of series they can't see, and never get adult results from outside searches. Kids Mode accounts can't be editors or search outside the library; outside searches are rate limited per account.
- **Reading apps no longer see the server's full file paths** unless the account is an admin.
- **Avatars aren't served to the internet from a home-only server.**
- **Media links are read-only,** and the script policy for casting is narrowed to the files it needs.

Files and media:
- **`.cb7`/`.7z` comics are opened with the system's current 7-Zip** instead of a bundled 2016 build, and are checked before unpacking: oversized archives, archives containing links, and files that aren't really 7z are refused. Installs without Docker need the `7zip` package.
- **Many requests for the same video at once can no longer slip past the conversion limit** and leave conversions running.
- **Video tools only read local files,** and files that are really playlists or scripts are no longer added to a library or converted.
- **Crafted files can no longer stall or crash the server:** a malformed Live TV playlist (which is also retried after an hour instead of at every restart), oversized EPUB metadata, hostile book descriptions and ComicInfo files, PDFs claiming absurd page counts, and very large programme guides are all bounded.
- **A Live TV playlist on your network can't point the relay at the server itself** under another name for localhost.
- **Progress, bookmarks, highlights and preferences have size limits** and are only kept for titles that exist.
- **The HTTPS certificate learns new addresses only from signed-in visits,** and re-issuing it no longer pauses the server.

Packaging:
- **The container drops every root capability it doesn't need** and can't gain privileges after start.
- **Release images carry a signed build record and a contents list.** Check one with `gh attestation verify oci://ghcr.io/oddomens/plinthio:<tag> --owner OddOmens`. The release pipeline's jobs each get only the permissions they need, every build step is pinned to an exact commit, and only commits on `main` can be released.

## [1.9.0] - 2026-11-06

### Added
- **Half-star ratings.** Rate anything from ½ to 5 stars in half steps: click the left half of a star for a half star, or use the arrow keys. Ratings you've already given are kept.

### Fixed
- **Back returns to the shelf you left.** Pressing Back (or the category in the breadcrumb) on a title page now goes back to the category you were browsing, such as Shows, instead of your default shelf or a category from earlier. The shelf's address now includes the category you pick.
- **A card's ⋮ menu is no longer hidden behind the next row.** On the Home shelf, the menu of a card in Continue Watching was drawn under the Continue row below it.
- **Quick changes to your stars all save.** Changing a rating again while the first change was still saving was lost, and arrow keys stopped after one step.
- **Bookmark times are shown in your time zone.** The Bookmarks list read the server's times as local time, so they were off by your distance from UTC.
- **Video preview thumbnails are cleaned up.** The seek-bar preview sheets were never removed from the cache; ones unused for 30 days now are.

### Changed
- **Leaner code, same behaviour.** About 1,200 lines of repeated code removed: one shared error handler for server routes, one helper each for settings, database upgrades, item ids and ffprobe, one pop-up menu component for cards, and 18 unused translation keys.

### Security
- **Video conversions are capped.** Each account runs at most two at once (starting a third stops its oldest, as switching quality does), and the server at most four (`TRANSCODE_LIMIT`), so one account can no longer start enough conversions to stall the server for everyone. Watch parties share one conversion and are never cut off by this.
- **An API key can't be turned into a sign-in.** `POST /api/auth/refresh` and making or listing API keys now need a real sign-in. Before, a key copied out of a reading app could be exchanged for a full session that skipped two-factor and the away-from-home sign-in rules.
- **Turning on two-factor signs out every other session.** The device that turned it on stays signed in.
- **Wrong passwords from outside are limited per account,** as well as per address: after 10 in 15 minutes from outside, that account waits. Sign-ins from home are never held back, so nobody on the internet can lock the household out.
- **Live TV playlists from the internet can't reach your home network.** Only a playlist loaded from your own network may have channels on it, and only one served from the same machine may use localhost.
- **Cover downloads check every redirect,** so a metadata provider's link can't send the server to an address on your network, and an oversized image is stopped while downloading.
- **First-run setup can't be done from another website.** Before an admin exists, a page on another site opened at home could have sent the setup request.
- **Kids Mode and age limits also cover hiding a title.** A restricted account could hide a title above its limit by id and then read its details under Hidden.
- **Comic archives:** a page that would unpack to more than 256 MB is refused, and a `.cb7` can't point a page at another file with a symlink.
- **Docker images built from a checkout leave out local data.** A `.dockerignore` keeps a development database, secrets and add-on state out of images built locally. Published images never had them.
- Sign-in tokens are only accepted when signed with HS256, and an unusual `sort` value no longer causes a server error.

## [1.8.0] - 2026-10-30

### Added
- **Ignore missing metadata.** Home videos and other titles with nothing to find online no longer have to sit in the "No poster" and "No synopsis" lists forever. In Admin → Metadata, select titles and **Ignore Missing Info**, or switch on a whole library under **Home videos** (titles added later included). They're left out of those lists and counts there and in Health, and the **Ignored** filter brings them back.

### Fixed
- **A renamed file is no longer listed twice.** After a file or folder was renamed, the next scan added the file a second time, so it showed up twice and Health reported duplicates and volume clashes that were really one file. Scans now find the file's existing entry, and upgrading folds the doubled entries back into one, keeping watch progress, ratings and bookmarks.
- **Health's duplicates and clashes only compare files that are there.** A missing file's old entry is listed as missing, not also as a duplicate of the file under its new name.
- **Title cleanup cleans titles, and only titles that need it.** It used to rebuild titles from file names, so it offered "Bluey - S01E01" in place of a matched episode's name and kept flagging titles like "Blade Runner 2049" it could never change. It now tidies a title as it stands: dots, release tags, [ids], years in brackets and the "｜ channel ｜ pitch" tail video downloads carry. Matched and edited titles are left alone, and new scans name files cleanly to begin with.

## [1.7.0] - 2026-10-29

### Added
- **Hide whole libraries, or kids content, from yourself** (Settings → Hidden). Each library has a switch, so one person can keep just Movies and another Movies and Shows, while the Kids Movies and Kids Shows libraries stay for the kids. A **Kids content** switch hides every kids-safe library and every series or title added to Kids Mode. It changes only your own account, and applies everywhere: shelves, search, Continue, lists, direct links and the reading apps.
- **Much better book details.** EPUBs now bring in their description, publisher, publication date, language, ISBN, subjects and series with the book's number, not just the title and author. Calibre's `metadata.opf` next to a book is read too, and wins, so your Calibre edits come through. A series repeated in the title ("Before They Are Hanged (The First Law)") is dropped, and the same series spelled two ways ("First Law" and "The First Law") is put together. Books already in your library are filled in on the next scan; only empty fields are filled, so your edits stay.
- **ISBN, language and series number for books.** Edit Metadata has fields for them, the title page shows the ISBN and language, and they're passed on to reading apps over OPDS and the Komga API.
- **Optional Google Books key** (Admin → Metadata). Google Books' keyless allowance is shared with everyone and often runs out during the day; a free key of your own gives your server its own. Also settable as `GOOGLE_BOOKS_API_KEY`.
- **Audiobooks are matched online**, on Audible (with details from Audnexus): narrators, series and number, blurb, publisher, genres, language and cover, keeping what the file's tags already say. Edit Metadata shows narrators as narrators.
- **More free metadata sources.** AniList for manga and anime, TVmaze for shows and anime (every episode's title, date, summary and still, with no TMDB key needed), and Comic Vine for Western comics (with a free key, in Admin → Metadata; each issue gets its own cover). Edit Metadata searches every source at once; Auto Match uses the first with a result.
- **Switch off any metadata source** (Admin → Metadata → Sources): TMDB, TVmaze, AniList, MangaDex, Comic Vine, Open Library, Google Books and Audible each have a switch, all on to start with, and say whether they need a key. A source that's off is never contacted, for searches, matching, covers, cast or ratings. Turn off Google Books to use Open Library alone, without the note about Google's allowance.
- **Book search says when Google Books is missing.** When Google's daily allowance has run out (or it rejects your key, or can't be reached), Edit Metadata says so above the results, instead of looking as if Google had nothing. After a refusal Google is left alone for 15 minutes, so searches don't wait on it; adding a key takes effect at once.
- **Open Library results are real editions.** Each result is one edition, in the book's language (or yours), with that edition's ISBN, publisher and cover shown together, and the description is loaded for the top results so it can be picked too. A cover that won't load shows the placeholder instead of a broken image.

### Changed
- **Newer foundations:** the server now runs on Express 5 and the web app is built with Vite 8, with the latest minor updates of the other libraries. Nothing changes in how Plinthio looks or works.

### Fixed
- **Book covers show in Edit Metadata's search.** Most Open Library covers pass through archive.org on their way, and the browser was told not to load images from there, so they came up blank. Google Books covers served from Google's image servers were blocked the same way.
- **Edit Metadata lists the books first.** Summaries, study guides and box sets that share a book's title now come after the book itself, instead of mixed in among its editions.
- **Shelf filters stay readable in the dark theme.** Once a filter (status, genre, added, sort) was set, opening it again showed white text on a white list.
- **Edit Metadata on a single title edits that title.** On the page of a film or a book that isn't in a series, it opened the series editor, and saving gave the title a series named after itself.
- **EPUB covers are found in books made by Calibre** and other tools that list the cover image differently. Many such books showed a placeholder.
- **Matching a book finds the right one.** It searches by ISBN when the book has one, otherwise by title and author, skips summaries and study guides, and leaves a book alone when nothing matches well enough, instead of taking the first result. A match fills in what's missing and keeps what the book's own file says. It only takes a publisher from the edition the book's own ISBN names, and never stores an ISBN it guessed, since a title match could be any printing. Picking a Google Books cover saves the full-size image, not the thumbnail.
- **Backup downloads no longer hang** when the backup file can't be read; you get an error instead of a download that never starts.

## [1.6.1] - 2026-10-24

### Changed
- **Plinthio is now open source** under the GNU Affero General Public License v3.0 (AGPL-3.0), replacing the noncommercial license. You can use, change and share it for any purpose. If you share a modified version, or run one for other people over a network, you must offer them its source code under the same license. See the License section of the README.

### Fixed
- **Security updates:** three libraries Plinthio uses (`body-parser`, `multer` and `undici`) are updated to versions with published security fixes.

## [1.6.0] - 2026-10-23

### Added
- **Live TV.** Live channels with a programme guide, next to your library. Off until an admin turns it on in Admin → Live TV. Add ready-made public lists by country, language or category in one click (adult channels are never added), or your own M3U playlist with an XMLTV guide, including one on your home network. Watch from a channel list with what's on now and next, or a guide grid; the player has channel up/down, picture-in-picture and fullscreen. Kids accounts see only the channels you allow. Streams and logos play through your server, which only fetches the links it signed and never reaches into your network for a public list. See `docs/live-tv.md`.
- **Choose which channels to show.** Admin → Live TV → Choose what to show hides whole categories, languages, countries or stream hosts at once, with counts and search. These are rules, not deletions, so they still apply after every list reload. Region-locked channels and one third-party redirect service are hidden to start with; **Always show** keeps a single channel a filter would hide. Before the first public list, admins confirm once that they're responsible for what they add.
- **Line-ups and channel numbers.** Admins can make their own sets of channels (*News*, *Sport*, *For the kids*…), shown to viewers as tabs, in the order you choose, and allow a whole line-up for kids. Give any channel its own number, name or logo; channel up/down and typing a number in the player follow your numbers. These survive list reloads.
- **Dead channels are found for you.** A light background check (network only, nothing is played or decoded) looks at about 20 channels every 10 minutes. Channels that fail twice in a row are marked Offline and hidden from viewers until they work again. Admin → Live TV → Channel health shows how many are working.
- **Favourites and more for each viewer.** Star channels to get a Favourites tab and a **Live now** row on Home. Recent channels and a last-channel button (`L`), **Hide for me** for channels or whole groups, search across channels and programmes, and **Tonight** / **Tomorrow** jumps in the guide. These are per account and change nothing for anyone else.

### Fixed
- **Security updates:** two libraries Plinthio uses (`follow-redirects` and `ip-address`) are updated to versions with published security fixes.

## [1.5.0] - 2026-10-22

### Added
- **Plinthio now speaks 11 languages:** English, German, Spanish, French, Italian, Dutch, Polish, Brazilian Portuguese, Japanese, Korean and Simplified Chinese. Pick a language in Settings → Appearance → Language; it's saved to your account and follows you to every device. **Automatic** (the default) uses your browser's language. The sign-in page and the setup wizard have a language switch too, so you can choose before you have an account. Dates, numbers and sizes are written the local way, and messages from the server (errors such as a wrong password, and confirmations) are translated too, as is the error-code reference on the Docs page. Want to help with a translation? See `docs/translating.md`.
- **Default language for the server.** Admin → Appearance → Default language sets the language for everyone who hasn't chosen their own (Automatic, the default, follows each person's browser). The language picked in the setup wizard becomes the default.
- **Scan at set times.** Automatic scanning can now run at one or more times each day (server time zone) instead of only every so often. A time missed while the server was off is made up once when it's back.
- **Movie and show details with no setup.** The Docker images now come with a TMDB key built in, so posters, descriptions, cast, world ratings and missing films in a collection work on a new server straight away. Admin → Metadata shows which key is in use; paste your own to use it instead, and **Use built-in key** goes back. A key in `TMDB_API_KEY` still wins over the built-in one. If TMDB ever stops accepting the built-in key, the server says it needs a key, as before.

### Changed
- **Running without Docker now needs Node.js 22 or newer** (was 20.17). The audio metadata library needs it, and Node 20 no longer gets security fixes. Docker installs already run Node 24 and aren't affected.
- **The schedule and the folder watcher are now separate switches.** You can watch folders without a schedule, or schedule without watching. If you turned automatic scanning off before, the watcher stays off.
- Turning automatic scanning off entirely now says so in Admin → Libraries, with a reminder to press Scan for new media.

### Fixed
- **Shows in season folders no longer split into one "show" per season.** A file with no `S01E05` in its name, such as `Bumble Nums/Season 02/03 - Title.mp4`, was filed under a show called "Season 02". It now belongs to "Bumble Nums", and the leading number in a season folder is read as the episode number. Rescan the library to fix existing shows.
- **Episode numbers are no longer found inside other words.** A YouTube id like `[6a6x0WQn_ic]` in a filename was read as season 6, episode 0, and "Sleep 3" as an episode.

## [1.4.2] - 2026-10-07

### Changed
- **Sharper stills and banners for titles without a poster match.** Titles that have no TMDB match use a frame from the video as their artwork. Those frames were only 480–600 px wide, so large cards and banners (Continue Watching, Recently Added, the native apps' big cards) looked soft. New frames and episode stills are 1280 px wide, and frames grabbed by earlier versions are redone on the next library scan. Covers can also be requested at 1280 px (`/api/media/cover/<id>?w=1280`), and the pause screen now uses the sharper size it was always asking for.

## [1.4.1] - 2026-10-07

### Fixed
- **Poster metadata syncing and artwork reliability:**
  - Expanded the cover download allowlist to permit Google Books redirects (`lh*.googleusercontent.com`), MangaDex (`uploads.mangadex.org`), and TMDB (`image.tmdb.org`, `tmdb.org`, `themoviedb.org`), preventing cover download failures on external redirects.
  - Normalized all remote cover downloads through `sharp` to produce standardized, high-quality JPEGs while validating image buffers directly in memory.
  - Fixed bulk and series metadata edits so picked poster artwork can be saved and applied across all volumes and episodes in a single optimized request (`POST /metadata/apply-series`).
  - Provisional video frame covers (`cover_source = 'frame'`) are now correctly recognized as missing official artwork in Admin filters and are automatically upgraded to official posters during Auto Match without requiring manual cover overwrites.
- **Granular metadata synchronization across media types:**
  - **TV Shows & Anime:** Auto-matching now syncs at the episode level. It queries TMDB season and episode data to set specific episode names, overviews, air dates, and episode still captures, rather than overwriting episode titles with the show name.
  - **Manga:** Auto-matching preserves volume numbers and volume titles (e.g. `Series, Vol. X`) while fetching authentic per-volume cover artwork from MangaDex.
  - **Movies:** Syncs movie titles, overviews, release dates, cast/crew credits, TMDB ratings, and official posters.
- **Tailscale no longer goes offline when Plinthio restarts.** The Tailscale add-ons now restart along with Plinthio instead of keeping a dead network connection, so your tailnet and Funnel links come back by themselves after an update or rebuild.

## [1.4.0] - 2026-10-02

### Added
- **A new ebook reader that gets out of the way.** Tap the middle of the page to bring up the controls and tap again to hide them; tap the edges or swipe to turn pages. The chapter and your progress sit along the bottom; tap the progress to show percent, pages left in the chapter, location, or nothing.
- **Highlights in five colours, with notes.** Select text in an EPUB to highlight it yellow, green, blue, pink or orange, or to add a note. Tap a highlight to recolour it, edit its note, copy it or remove it. Highlights are kept with downloaded books for reading offline.
- **Copy backups to a second place.** Admin → Backups → *Also copy backups to*: browse to a folder on another drive, a NAS share or a synced cloud folder, test it (it warns if it's on the same disk as the server), and every backup is copied there, along with profile pictures, covers, the sign-in key and the HTTPS certificates. It keeps its own number of backups, shows when it last copied or why it couldn't, and retries until it can. Docker installs can mount another drive at `/backups` (see the comment in `docker-compose.yml`).
- **The Notebook:** a book's contents, bookmarks and highlights in one place (highlights can be filtered by colour), each a tap away from its page.
- **One-tap bookmarks:** the ribbon at the top right bookmarks the page you're on, and shows when a page is already bookmarked.
- **More ways to read:** six page colours (Auto, White, Sepia, Green, Gray, Black), the book's own font or Serif, Sans, Readable and Mono, text from 12 to 34 px, line spacing, margins, alignment, and two columns on wide screens or always one.

### Changed
- **Settings and Admin, rebuilt.** Both are now grouped sections in a sidebar, and on a phone a list you tap into, like a phone's own settings. Admin's long Server Config page is split into **Appearance**, **Features**, **Playback** and **Backups**, alongside **Overview** (version, updates and totals), **Libraries** (now with automatic scanning), **Health**, **Metadata** (now with the TMDB key), **Kids Mode** (its own section, with a switch per library), **Users**, **Activity**, **Network** and **Logs**. Settings has **Profile**, **Security**, **Appearance**, **Shelves**, **Hidden titles**, **Activity** and **Apps & API keys**. Settings now save as you change them, with "Saved" beside them, instead of Save buttons and pop-ups; only backups and custom CSS still have Save. Each person's row in Users opens one editor for everything about the account, including role, quick +1 day/week/month access and delete. Old links (`?tab=settings`, `?tab=account` and so on) still land in the right place.
- **Automatic backups are on by default** (daily, keeping the newest 7) on any server where they were never set. A server where an admin turned them off keeps them off. Backups hold everyone's bookmarks, highlights, notes and reader settings along with everything else in the database.
- **Pre-upgrade backups are no longer deleted by the backup schedule.** They used to count against the same "keep the newest N" limit, so a week of daily backups removed them; the newest five are now always kept.
- **Signing in as someone else on the same browser** clears what the previous account left on the device (downloads, queued offline progress, the manga reader's remembered series), even when that account's session had simply expired.
- **Reader settings follow you, not the book or the device.** Everything you set in the ebook reader applies to every book you read, on all your devices. In the manga reader, single or two-page spreads and the direction you pick for each series are now saved to your account too (they were kept on one device only; settings from before carry over).
- **Switching shelves is smoother.** Picking a category, filter or sort order fades the new shelf in instead of flashing a grid of placeholders first, and an empty category no longer blinks. Categories you've already opened show instantly and refresh quietly behind the scenes.
- **Faster page loads.** The app's files are now cached by the browser between visits (they were rechecked every time), and the title page is fetched in the background while you browse the shelf, so the first tap on a title opens it without waiting.
- **Shelf filters on a phone** sit in a tidy two-column grid instead of being squeezed into blank boxes, the Collections / All movies switch gets its own row, and the shelf views (A–Z, Author, Disk, Custom) share the row evenly instead of scrolling off the edge.
- **No more zooming in when you tap a text box on an iPhone.** The search bar, settings and admin fields, and the bookmark form were all small enough that iOS zoomed the page in on tap and left it there.
- **A title's ⋯ menu on the shelf** opens as a sheet from the bottom on a phone. From a card in the left column it used to open partly off the screen.
- **The category bar on a phone** fades at the edge when more categories are hidden off to the side, and scrolls the one you've picked into view.
- **The reader's top bar on a phone** has a solid background, so its buttons stay readable over a white page, and its buttons are easier to tap. Rating stars everywhere, the title page's back button, and the volume filter tabs are easier to tap too.
- **A series' volumes on a phone:** the All / Not Started / In Progress / Completed tabs are one filter button that opens them in a sheet, and it sits in one row with the order button and the grid/list switch, all the same size.
- **Volume and chapter cards on a phone** show the Read button plus a "⋯" that opens every action (mark as read, skip, bookmarks, download, rate), labelled, in a sheet from the bottom of the screen. The row of small icons used to spill out of the card. On wider screens the icons get their own row under the Read button.

### Fixed
- Reading the backup settings or listing backups in Admin counted against the backup rate limit (6 per 15 minutes), so simply using the page could lock out **Back up now**. Only making, downloading and copying backups count now (12 per 15 minutes).
- The Docs' storage overview listed paths from an old layout (`/app/data/plinthio.db`); it now shows `/config`.
- The ebook reader's font, size and page colour choices didn't reach the book's text, and were forgotten each time a book was closed.
- Progress through a book that hadn't been opened before often showed 0% until it was reopened.
- **The shelf grew endlessly while scrolling** once it had more than 16 cards (most visibly Movies with "All movies" on), so you could never reach the bottom.
- The Movies, Shows and Anime shelves were headed "All Media".
- In the bookmarks window on a phone, the title box ran past the edge of the window.
- While a video was still being prepared, the skip buttons on a phone covered the "Converting for your browser…" message.
- Series cards on a phone no longer break "18/32 watched" across two lines.

## [1.3.1] - 2026-09-30

### Added
- **Twice the accent colours:** red, orange, lime, teal, blue, purple, fuchsia and pink join the original eight, everywhere an accent is picked (setup, onboarding, Settings and Admin).

### Changed
- **Settings → Appearance.** Your own accent colour, navigation layout, page width and pause screen now have their own tab, with the same tiles as the admin's settings and a live preview of your choices. Each shows what's in effect for you; anything the admin has locked shows the server's choice, marked "Set by your admin".
- **Settings → Shelves** (media categories, shelf views, and which shelf to start on) saves as you go, with no Save button. Movies, TV shows and anime can now be the shelf you start on.
- **Admin → Server Config → Look & feel:** each default (accent, layout, page width, pause screen) has its own "Users can change" switch, with one "Let people personalize" switch above them, in place of the separate User Personalization card.
- The live preview shows the accent colour being chosen, even when your own accent is different, and now shows page width too: the shelf is drawn on a big screen, so Contained visibly centres the page while Full width fills it. Hovering an option previews it before you pick.

### Fixed
- **Turning Funnel on or off now takes effect.** Changing `TS_FUNNEL` while the Tailscale add-on is already running needs `docker compose up -d --force-recreate`; the add-on file, the Tailscale guide and docs/remote-access.md now say so, and troubleshooting shows how to check with `tailscale funnel status`.

## [1.3.0] - 2026-09-29

### Added
- **Two-factor sign-in, optional.** Anyone can turn it on in Settings → Security (it's also offered in onboarding and at the end of setup): scan a QR code with an authenticator app, confirm a code, and save ten single-use backup codes. Signing in then asks for the 6-digit code after the password. Admins can reset it for someone who lost their phone.
- **Choose who can use Plinthio away from home.** Admin → Network: allow access from outside the home network or not, count Tailscale devices as home, and optionally require two-factor for sign-ins from outside. Per person, in Admin → Users: whether they can use it away from home. It's checked on every request, including the reading apps, and the page shows where the device you're using is connecting from, so you can check it from a phone on mobile data.
- **Tailscale, guided.** The setup wizard and Admin → Network walk you through Tailscale step by step, with links to the right pages and the exact lines to paste, for private use or a public Funnel link. Admin → Network then shows when Tailscale and Funnel are working, and at which address.
- **Your own look, if the admin allows it.** Everyone can pick their own accent colour, navigation layout, page width and video pause screen in Settings, each with a "Server default" choice. Admins decide what people can change (Admin → Server Config → User Personalization) and set the defaults.
- **A link for friends, with no domain.** With the Tailscale add-on, `TS_FUNNEL=true` opens its `https://….ts.net` address to anyone through Tailscale Funnel: friends just open the link in a browser, with nothing to install and no router changes. Tailscale limits Funnel's bandwidth, so it suits reading and listening best.
- **A web address for guests.** An optional `docker-compose.public.yml` add-on runs Caddy in front of Plinthio for a public address like `https://media.yourdomain.com` with a real, automatically renewed certificate. Guests need only a browser. It can be used together with the Tailscale add-on.
- **Using Plinthio away from home, the guide** (docs/remote-access.md): Tailscale, a web address, how to check your internet connection allows it, who can use it from where, and keeping it safe.
- **Offload titles and keep their history.** Short on space? Delete the files for, say, the five seasons of a show you've finished, and keep them as history: they stay on the title page, greyed, with everyone's progress and ratings, but leave the shelves, search and Continue Watching. In Admin → Health → Missing files choose **Keep as history**, or offload first from the title page's **Keep as History** and then delete the files. If the files come back, even re-downloaded under a different name, the title is restored with its history.
- **Watchlists for things you don't have.** A film missing from a collection has an **Add to list** button next to **Request**, and any list can hold titles found by searching, whether the server has them or not.
- **Tailscale add-on for Docker.** An optional `docker-compose.tailscale.yml` gives Plinthio a trusted `https://plinthio.<your-tailnet>.ts.net` address that works at home and away, with no certificate to install on phones (each device just needs the Tailscale app) and no router changes. It runs Tailscale next to Plinthio, so nothing needs installing on the server either. Plain `http://<server>:8088` keeps working. See docs/setup.md → HTTPS.

### Changed
- **The setup wizard is full screen**, with bigger text and a new step, "Where will you use Plinthio?": at home only, with Tailscale, or also from the internet. New servers start home-only; servers updated from an earlier version keep working from outside as before, and Admin → Network is where to close that off.
- **Only failed sign-ins count toward the sign-in limit**, so a household behind one address never locks itself out, while guessing still stops after ten tries.
- **Easy to tell apart:** titles you had and offloaded keep their colour, dimmed, with an **Offloaded** badge; titles the server never had go grey with a dashed outline and **Not in library**.
- **Lists are in the top bar**, after the media types (and at the end of the sidebar), instead of the account menu.
- **Lists look like the shelf:** each list is a card with its first covers, and a list's titles are a poster grid with the same header and width as the rest of the app.
- **Library Health groups missing files** by film, series or season, each with **Keep as history** or **Remove for good**. "Remove all" never removes offloaded titles.
- **Setting up HTTPS now starts with Tailscale.** Docs → PWA Mobile App Setup, Docs → Remote Access & Tailscale and the setup wizard recommend Tailscale first. Plinthio's own certificate is still there as the alternative for a home network without Tailscale.

### Fixed
- **Mistyping your password or a code in a form no longer signs you out.** Wrong answers used to look like an expired session to the app.
- **The Tailscale guide in Docs** told people to open `http://…:8088` over Tailscale and implied it was already set up. It now has the actual steps for the server and for each device, over HTTPS.

## [1.2.0] - 2026-09-29

### Added
- **Built-in HTTPS.** The Docker image now also serves HTTPS on port 8443, with a certificate from its own local certificate authority. Install that CA once per device (Docs → PWA Mobile App Setup has a download button and steps for iPhone, Android and desktop) and the "not secure" warning goes away, and the installed app gets offline reading, which browsers only allow over HTTPS. The certificate picks up the address your devices use by itself, and the setup wizard points new installs to it. The CA can only sign for private addresses and local names. Plain HTTP on 8088 keeps working. Bring your own certificate by putting `cert.pem` and `key.pem` in `/config/ssl`.
- **Sharper, lighter manga pages on phones.** The reader asks for pages at the size your screen shows them, instead of full-resolution scans of several MB each: much less data and memory, and faster page turns. Zooming in swaps to the full-size original. Downloads keep full size.
- **Reader settings are remembered.** One- or two-page spread, and scroll mode per series, are remembered on each device; the fade or flip page turn follows you to every device.
- **Faster page turns.** The reader loads the next three pages ahead (and the one behind), plus the next volume's first page near the end.
- **Report a problem.** Admins get a link (in the account menu and on Docs → Troubleshooting) that opens a GitHub bug report with the version and browser filled in.
- **Title page actions on phones** sit in a labelled "⋯" menu beside the main button, instead of a row of icons you had to guess at.

### Changed
- **Updated libraries**, including the one that sets the server's security headers. Behind a reverse proxy that serves HTTPS, browsers are now told to stick to HTTPS for a year instead of six months; with Plinthio's own HTTPS (the Docker default) that header isn't sent at all, so the plain-HTTP address keeps working.

### Fixed
- **The setup wizard stopped at step 5.** Continue did nothing on the Household step, so a new server couldn't finish setup from the wizard.
- **Swiping went the wrong way in right-to-left manga.** Swiping right now turns to the next page, as tapping the left side already did.
- **"Read Again" opened a finished volume or book on its last page.** It now starts from the beginning.
- **Downloads silently missing over http://.** The Download button now explains that downloads need HTTPS and how to set it up, instead of not appearing.
- **The manga reader reloading on phones in scroll mode.** Scroll mode loaded every page of a volume at full size at once, which ran phones out of memory until the browser reloaded the page. Now only the pages around the one you're reading are kept in memory. A swipe past the top of the reader also no longer pull-to-refreshes the page behind it.
- **The page slider and buttons in scroll mode.** The slider, previous/next buttons and arrow keys now scroll to that page, the page counter follows what's on screen, reopening resumes at your page, and progress saves as you scroll instead of only when you close the reader.
- **Title page on phones.** The Continue button stays on one line, an unrated title no longer shows an empty server rating, and the series badge and progress line are easier to read.

## [1.1.0] - 2026-09-28

### Added
- **Backdrops on title pages.** Movies and shows open under their TMDB backdrop with the title's logo on it. On a wide screen at full width, the poster sits over the backdrop and the details, episodes and cast line up beside it.
- **Full-width pages.** Pages now use the whole screen, and big displays get more posters in a row (nine across at 1920px) instead of five oversized ones. Anyone who prefers the old centred layout can pick **Contained** in Settings → Preferences → Page Width. It's per person, so a TV and a laptop can differ.
- **Opening sequence.** Admins can switch on a short Plinthio clip that plays full-screen before movies and episodes when someone presses Play, like a streaming service's intro, and the title starts the moment it ends. Replace it with your own 1–10 second MP4, or limit it to movies or shows. Off by default, always skippable, and never when resuming, before autoplayed next episodes, trailers or watch parties. Admin → Server Config → Opening Sequence.
- **Live preview in Admin → Server Config.** Theme, navigation layout, ratings, movie collections, watch parties, pause screen, server name and sign-in notice now sit beside a preview of the shelf, a title page, the sign-in screen and the player. It updates as you change each setting, and hovering a pause screen style previews it before you pick it. It uses your own movies' posters when the server has some.

### Changed
- **A new sign-in page**: the logo, a welcome and the sign-in card in one centred column over soft, slowly shifting colour, with the admin's notice at the top of the card and a show-password button. It uses no online services and shows nothing from your library before someone signs in, and it stays still for anyone who has reduced motion turned on.
- **A new logo**, in the app, on the sign-in and setup screens, and as the icon when you install Plinthio on a phone or desktop. Android gets a properly padded version so the launcher doesn't crop it.
- **Seasons as posters.** A show's or anime's seasons are picked from a row of posters (each season's own art from TMDB, or the show's poster) with a check on finished seasons, instead of plain "Season 1, Season 2" buttons.
- **Movie collections as posters.** A collection's page shows its films as a poster grid, like the shelf, instead of an episode-style list. Hover a poster to play it straight away.
- **A film always opens its own page.** With the shelf on "All movies", in Continue Watching and anywhere else a single film appears, clicking Shrek 2 opens Shrek 2 rather than the Shrek collection. Its page links to the rest of the collection.
- **Pause screens fill the screen.** Details and Cinematic are sized to the player, so the poster, title and details are large on a TV or a big monitor instead of sitting small in one corner. Bedtime's clock scales the same way.
- **Updated libraries** on the server (password hashing, file types, 7z archives, settings loading) and in the app (state management, icons), plus the build and release tooling. Nothing to do when upgrading: existing passwords keep working. `.m4b` audiobooks are now served with the correct audio type.

### Security
- **File uploads** (avatars, cover art, the opening sequence) use an updated upload library that fixes several ways a crafted request could tie up or crash the server.

### Fixed
- **A show no longer splits in two when its files spell its name differently.** Episodes from different release groups ("Farming Life in Another World" and "Farming.Life.In.Another.World") are now one show, named after its folder, with any series settings or Kids Mode entry carried over. Existing splits merge on the next scan.
- **Server name and sign-in notice save as you type**, like the other appearance settings, and the notice has a button to remove it. Before, they only saved with the button under Custom CSS, so clearing the notice could look done without being saved.
- The sign-in notice set in Server Branding now actually appears on the sign-in page, and the sign-in page greets people with the server's name.

## [1.0.0] - 2026-09-27

### Added
- **Offline downloads** for books, comics/manga and audiobooks, with a Downloads page that works with no connection. Progress made offline syncs when you're back online.
- **Library Health** (Admin → Health): unreachable libraries, missing files, likely duplicates, clashing volume numbers, titles missing art or metadata, unrated titles and recent transcode failures.
- **Parental controls**: a per-user content limit (Everyone / Teen / Mature) with an option to hide unrated titles, enforced everywhere including direct links. Titles can now be rated individually as well as per series.
- **Search and filters**: search covers descriptions, genres, cast and publishers; filter by progress, genre and date added; sort by title, newest, recently opened or release date. Search inside EPUBs (Ctrl+F).
- **Audiobook chapters**: chapter list, previous/next chapter (including lock-screen and headphone buttons), per-book playback speed that follows you across devices, "end of chapter" sleep timer with a countdown and fade-out.
- **One shelf for every media type.** Four views everywhere, and every one of them shows one card per series — a show, a manga, a book or audiobook series, a movie collection — plus standalone titles, never loose volumes or episodes: **Alphabetical**, **Creator** (labelled Author, Director or Studio to suit what you're browsing), **Disk Folders** and **Custom Folders**. Admins can turn off Disk Folders and Custom Folders for everyone; Alphabetical and Creator are always there. In Disk Folders a show split into season folders appears once, under the show's folder.
- **Every title opens a detail page first** — the series page with its volumes, episodes or books, or the title's own page — and you read, listen or watch from there. Series (shows, manga, collections like Star Wars) list their episodes or volumes; a single title — a movie, a standalone book or audiobook — gets a simple page with its details and one play/read button instead of a one-row list. The page speaks the right language for each type (Episodes and "Start Watching · S1 · E1", Books and "Start Listening", Volumes and "Continue Reading · Page 42") and opens the right reader or player. Old `/manga/…` links redirect.
- **Ratings**: give anything 1–5 stars from its page (a series page rates one volume or episode at a time). Next to your stars: the server-wide average and, for movies, shows and anime, TMDB's score (with a TMDB key). Your rating shows as a badge on cards. Admin → Server Config → Ratings turns personal, community and world ratings on or off; a switched-off rating isn't sent at all.
- **Extras** — trailers, featurettes, behind-the-scenes, deleted scenes — are recognised by the usual folder names (`Extras/`, `Featurettes/`, `Behind The Scenes/`…) and suffixes (`-trailer`), and for movies by sitting in a film's own folder (subfolders, or loose clips much smaller than the film). They're kept off the shelf and out of search and Continue, and listed in an **Extras** row on the film's (or show's) page. A folder that really holds several full-length films isn't collapsed.
- **Movie collections, both ways**: the Movies shelf has a **Collections / All movies** switch (Star Wars as one card, or every film). Clicking a film in a collection opens the film's own page, with a "More in Star Wars" row and a link back to the whole collection.
- **Error codes**: every error now shows a Plinthio code (P###) documented in Docs → Error Codes and `docs/error-codes.md`. Video playback no longer fails with a misleading "Conversion failed": the player reports the real cause and renews expired media links automatically.
- **Skipped volumes** for manga: skip volumes you've already covered — say you watched the anime — one at a time or "everything through Vol N". Skipped volumes count toward series progress, "Continue" and the reader's next-volume jump step over them, and they're left out of "Download unread". Your read history isn't changed, and opening a skipped volume un-skips it. The shelf's Status filter has a Skipped option.
- **Lists** (replacing Read Lists), grouped into Movies, Shows, Anime, Read and Listen. A list can mix library items with titles found through TMDB, MangaDex, Google Books and Open Library, in one reorderable order; searched titles show "In library" when you already have them. Existing read lists move to the Read tab, and `/read-lists` redirects there.
- **Media requests**: anyone can request a title from search or a list (one open request per title across users). Admins and editors get a review queue (accept as pending/added, reject, add a note), requesters can withdraw pending requests, and the user menu shows a pending count.
- **Update notifications**: admins see a dismissible banner when a new version is released.
- Automatic database backup before a new version's first start.
- **New title pages for movies and shows.** One hero with the poster, year · runtime · rating, tagline, full overview and Genres / Director / Writers / Studios / Network rows (no more second "About" block). A **Cast & Crew** row (photos, characters and jobs), and one Media Info panel. Shows and anime list their episodes **by season** (specials last) with a still from each episode, its own synopsis, and mark-season-watched; "Start Watching" begins at S1E1, not a special. Movie collections (Shrek, Star Wars…) list their films in release order the same way, and films are grouped into their collection automatically (with a TMDB key) once the library has two or more of it. A collection also lists the films the server doesn't have — greyed out, with a **Request** button (or "Coming 2027" for one not out yet) — on its page and in each film's "More in…" row, never on the Movies shelf; Admin → Server Config → Movie Collections turns this off. Cast, crew and studios come from TMDB the first time a page opens (with a TMDB key) and are cached; episode stills are small frames grabbed on first view and cached, two at a time at most.
- **Bigger posters and text.** Shelf and series grids show up to five posters a row instead of six (roughly a quarter larger), and the whole type scale is a notch larger (body text 13/15px instead of 12/14px).
- Multi-architecture images (x86-64 and ARM) published to `ghcr.io/oddomens/plinthio`.
- **Watch parties**: watch a movie or show together with people in other places, in sync. Start one with **Watch Together** on any movie or show and share the invite link (or its six-letter code) with anyone who has an account on the server. Play, pause and seeking stay in step for everyone; if someone's connection stalls, the party waits for them; the next episode starts for everyone together. The host decides whether only they or everyone controls playback, and can end the party for all. Includes a member list and chat. Content limits still apply — nobody can join, or be moved to, something their account can't open. Off by default: turn on under Admin → Server Config → Watch Parties, or while setting up a new server. Friends outside your home network need to be able to reach the server.
- Signing in now returns you to the page you were trying to open (an invite link, say) instead of the home page.
- **Pause screens** for movies and shows, chosen by an admin (Admin → Server Config → Pause Screen). After a couple of seconds paused: **Details** (the default — poster, title, tagline, synopsis, director and cast, time left and when it ends), **Cinematic** (a full-screen title card over the dimmed picture with cast photos and TMDB facts: original title and language, budget and box office, studio, music, keywords), **Bedtime** (a dim clock, when it ends and, for a show, when the rest of the season would) or **Simple** (just the controls). Moving the mouse or touching the screen hides it.
- **Skip buttons** in the video player, back and forward, on desktop and touch screens. Each person picks their own jumps — 5s, 10s, 15s, 30s, 1m or 5m — from the player's settings (or right-click a skip button), and they follow them to every device. The arrow keys use the same amounts. Defaults: back 10s, forward 30s.
- **Mihon**: browse and read your comics, manga and PDFs in Mihon (and other Tachiyomi forks) with its **Komga** extension — point it at your Plinthio address and sign in with your username and an API key. Turn on Komga under Mihon's Tracking and chapters you read there are marked read in Plinthio (and Plinthio's read status shows in Mihon). Kids Mode and content limits apply.
- **KOReader progress sync**: set Plinthio as KOReader's custom sync server (`/api/kosync`, username + API key). Your place in PDFs and comics syncs both ways; for EPUBs KOReader devices sync with each other and Plinthio shows how far through you are, and the web reader opens at that point. Settings → API Keys → Reading Apps has the addresses and steps. API keys made before 1.0.0 need re-creating for KOReader.
- **PDFs open in the page reader** instead of a new browser tab: page by page, with double-page spreads, zoom, bookmarks, progress and offline downloads, the same as a comic. The server renders each page once and caches it, so PDFs also work over OPDS and in sync apps. A PDF's first page becomes its cover when its folder has none, and PDFs already in the library get a page count on the next scan. Needs poppler, which the Docker image includes (error P308 if it's missing on a bare-metal install).
- **Mark read up to here**: marking a volume, book or episode finished offers to mark the unfinished ones before it too (one tap, or ignore it). Episodes skip specials unless you're marking a special.
- **Kids Mode**: mark an account as a kids account (Admin → Users → Edit) and it sees only what an admin or editor has made kids-safe — whole libraries (the **Kids** button on each library in Admin → Libraries) or single series and titles (the **Kids** button on their page). Everything else is hidden everywhere: shelves, search, Continue, lists, direct links, files, watch parties and sync apps. Admin → Libraries lists the series and titles in Kids Mode. Admins can't be kids accounts; the content limit still applies on top.

### Changed
- Media links now use a short-lived, media-only token; the session token is never put in a URL.
- A Content-Security-Policy is enabled by default (set `CSP=off` or `CSP=report-only` to diagnose).
- Faster first load: readers, players and admin pages load on demand (main bundle 1.2 MB → 275 KB).
- **Documentation**: a full guide in `docs/` — setup, configuration, every feature, reading apps, troubleshooting, the API and how the code fits together.
- **Missing files are kept until an admin removes them**, for every media type. A title whose file disappears (a drive that didn't mount, a folder being reorganised) is hidden from everyone but keeps its progress, ratings, bookmarks and list entries, and comes back by itself when the file returns. Admin → Health lists them with a **Remove from catalog** button. Previously a rescan deleted them straight away.
- Pinch-zoom is allowed across the app; the paged manga reader keeps its own zoom and pan.
- The Google Cast SDK only loads in Chromium browsers, and only when a video is opened.
- Server errors and absolute file paths are only shown to admins.
- Same-named series in different libraries or media types are kept separate.
- Install is pull-based: `docker/docker-compose.yml` uses the published image; building from source moved to `docker/docker-compose.build.yml`.
- The Docker image runs on **Node.js 24 LTS and Debian 13** (was Node.js 20, which no longer gets security fixes).
- `docker stop` and updates stop Plinthio cleanly in about a second (database closed properly) instead of waiting 10 seconds and force-killing it.
- Starting the container no longer re-owns every cached file in `config/`, which slowed each start on big libraries. The container also runs as a fixed user (`user:` / `--user`) when you set one; otherwise `PUID`/`PGID` apply as before.
- Covers, pages and other media are cached only by your browser, never by a shared proxy in between.
- GPU passthrough (`/dev/dri`) is now opt-in in `docker-compose.yml`, so the default file starts on machines without a GPU. **Intel/AMD hardware transcoding users: uncomment the `devices:`/`group_add:` lines when upgrading.**

### Security
- Updated libraries with published vulnerabilities: a crafted comic archive could exhaust the server's memory, a malformed audio file could hang a library scan, and the EPUB reader's XML parser had injection and denial-of-service bugs.
- The setup wizard can't be completed twice at once: two people submitting it at the same moment could otherwise both create an admin account.

### Fixed
- Setup no longer fails part-way (admin created, the rest missing) when two extra accounts in the wizard share a name; the repeat is skipped.
- A server error that nothing was waiting for could stop the whole server; it's now logged and the server keeps running.
- WebM videos play directly again instead of always being remuxed (the file type check didn't recognise how WebM files report themselves).
- EPUB books failed to open.
- Saving metadata from the shelf erased description, themes, publisher and status.
- Closing the audio player left audio playing with no controls.
- Scanning a library whose drive was unmounted deleted its whole catalog.
- A book file removed from disk could crash the server when opened.
- Seeking audio/video past the end of the file, or with a suffix range, hung or errored.
- Hidden items showed up in "Continue" and could be opened by id.
- Zero-padding on players, readers and several screens on devices without a notch; controls on iPhone overlapped the notch in the EPUB reader.
- Several Tailwind size classes silently produced no CSS (tiny search box and tabs on phones).
- The tablet header hid the Movies and Anime tabs; filters and Library Health rows were cramped on phones.
- PWA install icons were missing.
- Very short video clips got no frame cover (the grab was sought past their end).
- Admin → Metadata: **Find Metadata** for a selection failed on anything but a few titles — one request for the whole batch outlasted the app's 15s limit. It now matches title by title with a progress bar and a Stop button, and results show on each row. Single **Auto Match** reports inline instead of in a pop-up, so you can run several back to back. A missing TMDB key (P400) or a type with no metadata source now says so plainly instead of "Something went wrong", and covers are credited to the provider they came from (not always "TMDB").
- Video (HLS) playback was refused by the server because the player also sent the media token as an Authorization header.
- Links to a filtered shelf (`/?type=…`, e.g. from breadcrumbs) were overridden by the startup default category.
- The sign-in rate limiter counted the calls every page load makes, so a household behind one IP could be locked out after a few dozen reloads; only real sign-in attempts count now.
- One viewer closing a video stopped the stream for everyone else watching the same title.
- Login response time revealed which usernames exist; usernames are now validated.
