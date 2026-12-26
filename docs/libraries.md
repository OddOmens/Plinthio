# Media folders

A media folder is a folder plus a type. The type decides which files are picked up and how
they're shown. You can have as many media folders as you like, including several of the
same type. Add them in **Admin → Media folders** (admins only). Plinthio only reads your
folders. It never renames, moves or writes into them.

Media folders aren't the same as **Libraries**. A library is one person's own collection,
like "Movies to binge" or "Date night shows", which they make, rename and delete
themselves on the **Libraries** page. Nobody else sees it, and it never changes a media
folder. See [Together](together.md).

## Types and formats

| Type | Picks up | Shown as |
| --- | --- | --- |
| Audiobooks | `.m4b` `.mp3` `.m4a` `.flac` `.aac` `.ogg` | Audiobooks, played in the app's audio player |
| Manga | `.cbz` `.zip` `.cbr` `.rar` `.cb7` `.7z` | Manga, read right-to-left by default |
| Podcasts | `.mp3` `.m4a` and other audio | Podcast episodes, newest first. Follow shows on the **Podcasts** page; see [Podcasts](#podcasts) |
| Books | `.epub` `.pdf` `.mobi` `.azw` `.azw3` `.fb2`, plus audiobook and comic files | Books. EPUBs open in the book reader; PDFs and comic archives open in the page reader, left-to-right |
| Movies | `.mp4` `.mkv` `.webm` `.avi` `.mov` | Movies, grouped into collections where TMDB has one |
| Shows | the same video formats | TV shows, by season and episode |
| Anime | the same video formats | Anime, laid out like shows |
| Music | `.flac` `.mp3` `.m4a` `.aac` `.ogg` `.opus` `.wav` `.aiff` `.alac` `.wma` `.wv` `.ape` | Albums, artists and songs on the **Music** pages; see [Music](#music) |

Comic archives are identified by their contents, not their extension. A `.cbr` that's
really a zip, which is very common, opens fine. Pages inside archives are sorted naturally
(`2.jpg` before `10.jpg`) and `__MACOSX` junk is ignored.

## Laying out folders

Plinthio follows the common media-server naming conventions, so a folder already laid out
for another server usually needs no changes. None of them are strictly required, but
following them gets the grouping right first time.

### Manga and comics

```text
Manga/
  One Piece/
    One Piece v01.cbz
    One Piece v02.cbz
  Standalone One-Shot.cbz
```

- **Series:** the folder, when it holds more than one archive or the file has a number.
  A `<Series>` in `ComicInfo.xml` always wins.
- **Volume number:** from the file name (`v01`, `Vol 1`, `Volume 1.5`, `ch 12`, `#3`), else
  ComicInfo's `<Number>`.
- **From `ComicInfo.xml`:** `<Title>`, `<Writer>`, and `<Manga>` (`YesAndRightToLeft` sets
  right-to-left, anything else left-to-right). `<AgeRating>` seeds the series' age rating.
- **Cover:** the first page.

### Books and PDFs

- **EPUB:** the book's own metadata gives the title, authors, cover, description,
  publisher, publication date, language, ISBN, subjects (shown as genres), and the series
  with the book's number in it. Both Calibre's way of writing these (`calibre:series`) and
  EPUB 3's (`belongs-to-collection`) are read. A series repeated in the title, as in
  *Before They Are Hanged (The First Law)*, is dropped from the title.
- **Calibre libraries:** a `metadata.opf` next to the book (Calibre's library folders have
  one) wins over what's inside the file, so edits made in Calibre come through. It's only
  used when the folder holds one book (in any number of formats).
- **Series:** when a book names its series but not its number, a number at the start of its
  folder or file name is used (`02. Before They Are Hanged/`). Volumes that spell the series
  differently, such as *First Law* and *The First Law*, are put together under one name.
- **PDF:** the page count, and the title and author when the PDF names them. The cover is a
  `cover.jpg`/`folder.jpg` next to it, else its first page. Pages are rendered on the server
  when first read and then cached.

- **MOBI, AZW, AZW3 and FB2:** title, author, description, publisher, language, ISBN and
  cover are read from the file. They open in the book reader through an EPUB copy made by
  Calibre's `ebook-convert` (kept in the data folder's `cache/converted/`). Without Calibre
  installed they can still be downloaded. The Docker image doesn't include Calibre; on a bare-metal
  install, put `ebook-convert` on the `PATH` or set `EBOOK_CONVERT_PATH`.
- **Calibre custom columns** (`#mycolumn`) in `metadata.opf` show on the title page.
  When Calibre rewrites `metadata.opf`, the next scan takes its fields again, so changes made
  in Calibre arrive without a full rescan.

A rescan only fills fields that are empty, so your edits and metadata matches stay. Books
added before Plinthio read all of this get their empty fields filled on the next scan.


### Audiobooks

One file per book works best (`.m4b` with chapters). Title, author and series come from the
file's tags: album becomes the series when it differs from the title. Embedded artwork, or a
`cover`/`folder`/`poster`/`front` image in the folder, becomes the cover.

```text
Audiobooks/
  Joe Abercrombie/
    01. The Blade Itself/
      The Blade Itself.m4b
  Susan Cain/
    Quiet/
      Quiet-Part01.mp3
      Quiet-Part02.mp3
      ...
```

**Books in parts.** Files in one folder that share an album tag (or have none) and whose titles
or file names match once part numbers are removed (`Part 1`, `CD2`, `Chapter 12`, `03`) are
one book. It's named after the album tag, or the folder when there's none, and has a chapter
for each part, named from the part's title tag. Parts are ordered by disc and track number,
then by file name.

Plinthio joins the parts into one file in its data folder (`joined/`), so every app plays one
file with chapters. Your files are never changed. MP3 parts are joined into one MP3 and
matching AAC parts into an `.m4b`, both without converting, which takes seconds; anything else
is converted to AAC. The joined file is made again when a part is added, removed or changed,
and removed an hour after its book is gone. It takes about as much space as the parts.

Books of a series kept in one folder, each with its own title, stay separate books.

### Podcasts

Add a media folder of the **Podcasts** type, then follow shows on the **Podcasts** page (the
Podcasts tab on Home, **Manage podcasts**). Paste a show's RSS feed address: Plinthio
makes a folder for it in the media folder, saves its artwork, and downloads the newest episodes
(3 unless you choose otherwise; older ones are listed and can be downloaded any time). It
checks every feed for new episodes every six hours and downloads them when **Download new
episodes automatically** is on. Unfollowing stops the checks; downloaded episodes stay.

Audio files you put in a podcasts media folder yourself, one folder per show, are picked up too.
Feeds on private network addresses are refused unless `PODCAST_ALLOW_PRIVATE_HOSTS=true`.

### Music

Add a media folder of the **Music** type pointing at your music folder. Any layout works; the usual
one is a folder per artist with a folder per album:

```
Music/
  Nova/
    Skyline (2021)/
      CD1/01 - Dawn.flac
      CD2/01 - Dusk.flac
      cover.jpg
  Compilations/Summer Mix/01 - Song.mp3
```

- **Tags come first.** Title, artist, album artist, album, track and disc numbers, year,
  genres, composer, MusicBrainz ids and ReplayGain are read from each file. Without tags, the
  file name (`03 - Title`) and the album folder are used.
- **Albums** are grouped by album artist and album name, so two albums called *Greatest Hits*
  stay apart, and `CD1`/`CD2` folders make one album. An album with several main artists
  and no album artist, or one tagged as a compilation, is filed under **Various Artists**.
- **Artists:** a song's own artists are split on `;`, `/`, `feat.`, `ft.` and `featuring`
  (never on `&` or `,`, which belong to names like *Simon & Garfunkel*). Album artists get a
  page with their albums, and featured artists list the albums they **appear on**.
- **Covers:** art embedded in a file is used, or a `cover.jpg`, `folder.jpg` or `front.jpg`
  in the album folder (or its parent, for disc folders). Songs without art show their
  album's.
- **Playing:** files play as they are when the browser or device can play them (MP3, AAC,
  FLAC, Opus, Vorbis, WAV). Anything else (WMA, APE, WavPack, ALAC in a browser) is
  converted to AAC once and kept. Apps can ask for a lower bitrate on mobile data.
- **Plays:** a song counts as played once half of it, or four minutes, has been heard, the
  usual scrobbling rule. Skipping ahead doesn't count. Plays show in **Stats** and **Recap**
  (top songs, artists, albums and genres) and drive *Your most played* and *Rediscover* on the
  Music home page. Songs aren't "finished" titles, so they don't change those counts.
- **Instant Mix:** from any song, album, artist or genre, a shuffled mix of songs that share
  its artists and genres, a few per album at most.

Songs are kept off the other shelves (Home, search, Continue); they live on the Music pages.

### Movies

```text
Movies/
  Blade Runner (1982)/
    Blade Runner (1982).mkv
    Featurettes/
      Designing the Future.mkv
    Blade Runner-trailer.mp4
  Arrival (2016).mp4
```

- **Title and year:** from the file name, with scene junk (`1080p`, `x264`, release groups)
  stripped.
- **Collections:** with a TMDB key, films are grouped into their TMDB collection (Shrek,
  Star Wars…) once the server has **two or more** of it. Browsing Movies has a
  **Collections / All movies** switch.
- **Extras:** see below.
- **Poster:** a `poster.jpg`/`cover.jpg`/`folder.jpg` in the film's folder, else TMDB (with
  a key), else a frame from about 20% into the film.
- **Ids:** an id tag in the folder or file name, or an `.nfo` beside the film, says exactly
  which film it is. See [Ids in names and .nfo files](#ids-in-names-and-nfo-files).

### Shows and anime

```text
Shows/
  Severance/
    Season 01/
      Severance - S01E01 - Good News About Hell.mkv
    Season 02/
      Severance - S02E01.mkv
    Specials/
      Severance - S00E01.mkv
```

- **Episode numbers:** `S01E02`, `1x02`, `Ep 02` or `Episode 2` in the file name.
  Specials are season 0 and listed last.
- **Series:** the show name in the file name, else the folder.
- A show split into season folders appears once, under the show.
- **Ids:** an id tag on the show's folder, or a `tvshow.nfo` in it, says exactly which show
  it is. See [Ids in names and .nfo files](#ids-in-names-and-nfo-files).
- Episode stills are grabbed from the video (about 30% in) the first time the list shows
  them, two at a time at most, then cached.

### Ids in names and .nfo files

Without an id, a film or show is identified by searching TMDB for its title, which can pick
the wrong one when two share a name (a remake, a film and a show). If your files already
say which title they are, Plinthio reads that and never guesses.

```text
Movies/
  The Matrix (1999) {tmdb-603}/
    The Matrix (1999).mkv
  Arrival (2016)/
    Arrival (2016) [imdbid-tt2543164].mkv
    movie.nfo
Shows/
  Breaking Bad {tvdb-81189}/
    tvshow.nfo
    Season 01/
      Breaking Bad - S01E01.mkv
```

- **Tags:** `{tmdb-603}`, `{imdb-tt0133093}` and `{tvdb-81189}`, in curly or square
  brackets, also written `[tmdbid-603]` or `[tmdbid=603]`. A film's tag goes on its folder or
  its file; a show's goes on the show folder. Tags never appear in the title.
- **`.nfo` files:** `<file name>.nfo` or `movie.nfo` beside a film, and `tvshow.nfo` in a
  show's folder. Plinthio reads the ids from them (`<uniqueid type="tmdb">`, `<tmdbid>`,
  `<imdbid>`, `<tvdbid>`, or a link to the title's TMDB or IMDb page) and nothing else. An
  episode's own `.nfo` is ignored, and so is a `movie.nfo` in the media folder's top folder.
- A tag wins over an `.nfo` when both give the same kind of id.
- **What ids do:** the poster, cast and crew come from that exact title, a film is found in
  its collection, and a title in someone's library shows as on the server even when its name
  on disk is spelled differently. With only an IMDb or TVDB id, the TMDB one is looked up from it the
  first time it's needed (with a TMDB key).
- **When they're read:** when a file is added, and again whenever its tags or `.nfo` change.
  A match you make by hand afterwards is kept; scans don't put the file's id back until the
  tags or `.nfo` change again.

### Extras

Trailers, featurettes and the like are kept out of browsing, out of search and out of
Continue. They're listed in an **Extras** row on their film's or show's page. A video counts
as an extra when it is:

- in a folder named `Extras`, `Featurettes`, `Behind The Scenes`, `Making Of`,
  `Deleted Scenes`, `Interviews`, `Scenes`, `Shorts`, `Trailers`, `Bonus Features`,
  `Special Features` or `Other`, or
- named with a suffix: `-trailer`, `-featurette`, `-behindthescenes`, `-deleted`,
  `-interview`, `-scene`, `-short`, `-other` or `-extra`, or
- (movies only) in a subfolder of a film's own folder, or a loose file next to the film that
  is less than 40% of its size.

A folder holding several full-length films isn't collapsed. They stay films.

## Scanning

- **When:** on adding a media folder; on **Scan**; every 60 minutes by default; and about
  30 seconds after the file watcher sees a change. Admins set this in **Admin → Media folders →
  Automatic scanning**: the schedule (every 15 minutes to a day, or at one or more set times
  each day in the server's time zone) and the file watcher are separate switches, so either
  can be on without the other. With both off, media folders only scan when you press **Scan**.
  The schedule is the dependable one for network shares, which often send no change events.
  A set time missed while the server was off is made up once when it's back.
- **Unchanged files** (same path and size) are skipped, so rescans are quick.
- **Moved files:** a file with the same name and size that turns up in another folder is the
  same title, so progress, ratings, bookmarks and library entries follow it. A renamed file
  counts as a new title, and the old name goes missing (see below).
- **Artwork pass:** every scan retries titles that still have no cover, so adding a TMDB key
  later fills in posters without a rescan from scratch.
- **Safety:** if a media folder is missing (P200), or is suddenly empty while the catalog
  has titles in it (P201, usually an unmounted drive), the scan stops rather than treating
  everything as gone.
- **Symlinks** are followed when they lead into a media folder (the same one or another).
  A link to anywhere else on the server is skipped and noted in **Admin → Logs**, and
  is refused if it's already in the catalog. If you keep media in a separate folder and link
  to it on purpose, add that folder as a media folder or name it in `SYMLINK_ALLOWED_ROOTS`
  (see [Configuration](configuration.md)).
- **Not really media:** a file with a video or audio extension that is actually a playlist
  or script is left out.

## Missing files

When a file disappears, its title is **kept but hidden from everyone**. Its progress,
ratings, bookmarks and library entries stay. This covers a drive that didn't mount, a share
that dropped, or a folder mid-reorganisation. If the file comes back, the title reappears on
the next scan with everything intact.

**Admin → Health → Missing files** lists them by film, book, series or season. For each,
choose:

- **Keep as history** if you deleted the files on purpose, to free space. The title becomes
  *offloaded* (see below).
- **Remove for good** once you're sure it's not coming back. This deletes it from the
  catalog along with its covers and thumbnails. Anything whose file has come back is kept.
  Reading progress and ratings are keyed to the title's id, so if exactly the same file is
  scanned again later they re-attach.

## Offloaded titles

When space runs short, you can remove files and keep the history: say you've watched five
seasons of a show and only want to keep the sixth on disk. Offloaded titles are:

- **Hidden** from Home, search, Continue Watching and the reading apps, like missing ones.
- **Shown on their title page**, greyed, with everyone's progress, ratings and watched
  marks. Their artwork keeps its colour, dimmed, with an **Offloaded** badge. Titles the
  server never had (a film missing from a collection, a library entry) go grey with a dashed
  outline and a **Not on the server** badge instead, so the two are easy to tell apart.
- **Not playable.** Opening one says it was offloaded. "Up next" skips them.
- **Restored by themselves** if the files come back. A re-download under a different
  file name counts too: a new file for the same show, season and episode (or a film with the
  same title) takes over the offloaded entry, so its history comes back with it.

Two ways to offload, both for admins:

1. **Delete the files first**, then in **Admin → Health → Missing files** choose **Keep as
   history** (or **Keep all as history**).
2. **Offload first**, from the title page's **Keep as History** action (the film, the season
   on screen, or a whole series), then delete the files. Until you do, Admin → Health lists
   them as still on disk.

**Admin → Health → Offloaded** lists everything kept as history, with **Undo** (it's back on
Home if the files are still there, or missing again if not) and **Remove for good**.
"Remove all" for missing files never removes offloaded titles.

### Titles you've watched or read elsewhere

A film, show or book the server never had (or that was deleted before Plinthio knew it) can
be added as history too, so it counts as watched or read. Admins and editors:

- **Libraries → Add watched or read** searches TMDB, Google Books and Open Library. Pick a
  result and tap **Watched it**, **Read it** or **Listened to it**.
- Inside a library, the same button is on outside search results and on posters marked
  **Not on the server**. The title takes that poster's place.

The title is added to the first media folder of its kind (a Movies folder for a film, a
Shows folder for a show), offloaded, and marked finished for you. A show gets every episode
that has aired, from TMDB (specials left out), so it needs a TMDB result. If the server
already has the title, or keeps it as history, it is only marked finished. Nothing goes into
Stats or Recap for it, since when you watched it isn't known. If its file is ever added, it
takes the entry over like any offloaded title.

## Metadata and artwork

Editors and admins fix a title's details from its page: **Edit details** edits the whole
title or series, and each volume and episode has its own **Edit details** (in its row, or in
its ⋯ sheet on a phone). **Admin → Metadata** lists every title on the server for work in bulk.

### Editing details

The editor has tabs for the details (title, series and number, release date, status, age
rating, language, publisher, ISBN), the people, the description, genres and themes, the
poster, and **Identify**, which searches the providers below. A title with no description
opens on **Identify**. Nothing is written until **Save**; the editor then stays open and says
**Saved**. Closing it with unsaved changes asks first. On a phone it fills the screen.

- **Only what you change is saved.** Editing a series, or several titles at once, changes
  just the fields you touch, on each of them. A field whose value differs between them shows
  *Mixed* and is left alone unless you type in it, so a series edit never copies one
  episode's synopsis or air date onto the rest. Renaming a series moves every entry, and the
  page follows the new name.
- **Locks.** Every field you save is locked for that title: scans, Auto Match, title cleanup
  and TMDB collections leave it as you set it, even when the file is replaced or retagged.
  The lock beside each field shows this. Click it to lock a field without changing it, or
  to save a change without locking it. A poster you upload, link or pick is locked the same
  way (Admin → Metadata marks it *Chosen*); **Remove lock** on the Artwork tab lets scans and
  matches replace it again.
- **Identify.** **Use all** takes everything the result has, except locked fields. **Use this
  match** lists each field beside its current value, ticked where yours is empty (or where
  the title looks unmatched), so you choose what to take. For a show it can also update each
  episode's title, synopsis and air date.
- **Poster.** Upload an image (or drop it on the poster), paste a link, or pick one from the
  search results. You see it before saving, and **Save** writes it.
- **Changed somewhere else.** If another person, device or a scan changed the title after
  you opened the editor, **Save** writes nothing and says so. **Reload** brings in their
  changes and keeps yours, to check and save again.
- **In bulk.** In **Admin → Metadata**, select titles and choose **Edit Details** to set
  genres, an age rating, a series, a poster or other details on all of them at once.
  **Identify** isn't offered there, since one match would be written over unrelated titles;
  match them one by one, or with **Auto Match**.

### Matching

| Media | Providers, in the order a match prefers them | Key |
| --- | --- | --- |
| Movies | TMDB | Built into release images |
| Shows | TMDB, TVmaze | TVmaze needs none |
| Anime | TMDB, AniList, TVmaze | AniList and TVmaze need none |
| Manga and comics | MangaDex, AniList, Comic Vine | Comic Vine needs a free key |
| Books | Google Books, Open Library | None; Google's is optional |
| Audiobooks | Audible (details from Audnexus) | None |

A search in the editor's **Identify** tab asks every source that's switched on and shows their results
together; **Auto Match** uses the first source with a result. Every source can be switched
off in **Admin → Metadata → Sources**. Without a TMDB key, shows and anime are still
matched (TVmaze has every episode's title, date, summary and still). Audiobooks are matched
like books: what the file's tags already say is kept, and narrators, series and number,
blurb, publisher, genres and cover are filled in. Audible's catalog is not an official API,
so it could change without notice.

**Admin → Metadata** opens on **Edit and match titles**: every title, a hundred at a time
(**Load more** for the rest), with what each is missing, *Chosen* on a poster picked by
hand, and how many of its fields are locked. **Sources** and **Home videos** are its other
tabs.

- **Auto Match** on a row matches that title and shows the result inline. You can click
  down a list without a pop-up in the way. Locked fields and chosen posters are kept.
- **Batch match** works through the selected titles in the browser, one at a time, with a
  running summary.
- **Clean titles** tidies titles that still look like file names: dots, release tags,
  [ids], a year in brackets, and the "｜ channel ｜ pitch" tail video downloads carry. It
  works from the title as it stands, so a title from a match or an edit is left alone, and
  a cleaned title isn't flagged again. Scans name new files this way to begin with.
- **Ignore missing info** stops the selected titles' missing poster and details being
  flagged, here and in Health: for home videos and anything else with nothing to find
  online. The **Ignored** filter lists them, to flag them again. **Home videos** switches it
  on for a whole media folder, including titles added later.
- **Books** are looked up by ISBN when the book has one, otherwise by title and author. A
  match fills in what's missing (blurb, language, cover) and keeps what the book's file
  already says; results that share too little with the title are not applied. The publisher
  and ISBN are only taken from a match made by the book's own ISBN, since a title match
  could be any edition. The editor has fields for the ISBN, the language and the book's
  number in its series. Its search shows each Open Library result as one edition (in
  the book's language, or yours) with that edition's ISBN, publisher and cover, and loads
  the description for the top results. Google Books works without a key, but its keyless
  allowance is shared with everyone and often runs out during the day; the search then says
  so, and a free key of your own in **Admin → Metadata → Sources → Google Books key** fixes it.
  Open Library needs nothing.
- **Poster upload:** any image up to 15 MB, for one title, a whole series or a selection.
- **Cast, crew, studios, tagline and TMDB facts** for movies and shows are fetched the first
  time a title page opens (with a key), and cached for 30 days.
- **Series settings** (title page, editors): display name, reading direction and age rating
  for a whole series.

Without a TMDB key, video still gets titles from file names and covers from folders or
frames. Metadata searches that need the key fail with P400.

## Health checks

**Admin → Health** checks the catalog and lists what needs attention:

- unreachable media folders (missing or unreadable)
- missing files (see above)
- likely duplicates (the same title, the same size, twice)
- clashing volume numbers in a series (two files claiming the same volume or episode)
- titles with no cover, no description or no author, unless their missing metadata is
  ignored (Admin → Metadata)
- titles with no age rating (relevant when content limits are in use)
- recent video conversion failures

Each list links to the titles, with a rescan or fix action where one applies.

Duplicates and clashes only compare files that are there: a missing title is listed once,
as missing, not also as the duplicate of its replacement under a new name. Clearing the
missing list (**Remove missing**) is how a renamed or re-downloaded file's old entry goes.
