# Reading apps

Plinthio works with three kinds of outside reader. All of them sign in with your
**username** and a **Plinthio API key as the password**. Make keys in **Settings → Apps & API
keys**, where the **Reading apps** card shows the exact address for your server. Make one key
per app, so deleting a key signs out just that app.

Everything the web app hides from you — content limits, Kids Mode, hidden titles, missing
files — is hidden in these apps too.

The apps need to reach the server. At home that's its LAN address. Away from home, see
[Using Plinthio away from home](remote-access.md).

## Mihon (Android)

Mihon, and other Tachiyomi forks, read Plinthio through their **Komga** extension. Plinthio
answers the parts of Komga's API that the extension and Mihon's Komga tracker use.

### Set up

1. In Mihon: **Browse → Extensions**, install **Komga**. It's in the Keiyoushi repository,
   so add that first if you haven't.
2. Open the extension's settings (the cog next to it):
   - **Address:** your Plinthio address, e.g. `https://media.example.com` or
     `http://192.168.1.20:8088`. No `/api` on the end.
   - **Username:** your Plinthio username.
   - **Password:** an API key. Alternatively leave username and password empty and put the
     key in **API key**.
3. Restart Mihon if it asks, then browse the source.
4. To sync what you read: **Settings → Tracking → Komga**, turn it on. Open a series in your
   Mihon library → **Tracking → Komga** to link it; Mihon links Komga series automatically.

### What you get

- Your comic, manga and PDF series, with covers, descriptions, genres, tags, authors,
  status and reading direction.
- **Latest** is sorted by last change. Search, and filters for library (each media folder
  is one), status, genre, tag, publisher, author and read status, all work.
- The extension's **Books** mode lists single volumes. Plinthio's **Libraries** aren't offered as
  Komga read lists or collections; those filters are empty.
- Pages stream one by one. PDFs arrive as images rendered by the server.
- EPUBs aren't offered, because the Komga extension can't read them. Use KOReader or the web
  reader.

### What syncs

Mihon's tracker works in chapters. When you finish a chapter in Mihon, it tells Plinthio
"read up to N", and every volume numbered N or lower is marked read in Plinthio. When Mihon
refreshes tracking, it reads back how far you've got in Plinthio. The count only moves
forward: marking something unread in Mihon doesn't unmark it in Plinthio. Page positions
within a volume don't sync; Komga's tracker doesn't carry them.

### How the sign-in works

The extension sends HTTP Basic credentials, or `X-API-Key`. Plinthio then sets a session
cookie tied to that API key, which Mihon's tracker uses because it sends no credentials of
its own. The cookie lasts 30 days and is renewed on use. Deleting the key ends it at once.

## KOReader (Kobo, Kindle, PocketBook, Android, Linux)

Plinthio is a KOReader **progress sync** server. KOReader keeps your place in each book on
Plinthio, so other KOReader devices, and Plinthio itself, can pick it up.

### Set up

1. Open any book in KOReader, then **Tools (🔧) → Progress sync → Custom sync server**, and
   enter `https://your-server/api/kosync` (the address from the Reading Apps card).
2. **Register / Login → Login.** Don't choose Register: accounts are made in Plinthio, and
   it refuses registration. Enter your Plinthio username, and an API key as the password.
3. Optionally, in the same menu, turn on automatic sync and choose what happens when another
   device is ahead.

Keep **Document matching** on its default, **Binary**. Filename matching works too, but
breaks if the file is renamed.

### What syncs

KOReader identifies a book by a fingerprint of the file. When that matches a book on the
server, the position also moves Plinthio's progress:

| Book | KOReader → Plinthio | Plinthio → KOReader |
| --- | --- | --- |
| PDF, CBZ and other comics | page and percentage | the page, when Plinthio's is newer |
| EPUB | percentage (the web reader opens at that point) | only positions from other KOReader devices |

EPUB positions can't go from Plinthio to KOReader because KOReader records EPUB positions in
its own format (XPointers), which Plinthio can't produce.

Books Plinthio doesn't have (sideloaded onto the e-reader) still sync between your KOReader
devices through Plinthio, like any kosync server.

To read the same file, download it from Plinthio (OPDS works well, see below) or copy it
across. A different copy of the "same" book, such as another edition, has a different
fingerprint and syncs separately.

### Keys

KOReader sends an MD5 of the password rather than the password, so it needs a key made on
Plinthio 1.0.0 or later. Older keys are rejected; make a new one.

## OPDS readers

Any OPDS reader can browse and download: Chunky, Panels, KyBook, Moon+ Reader, KOReader's
own OPDS browser and others.

- **Catalog address:** `https://your-server/api/opds`
- Username and an API key as the password.
- Comics and manga support **OPDS-PSE page streaming**: readers fetch pages one at a time
  instead of the whole archive. PDFs stream page by page as rendered images.

OPDS is read-only: readers don't send progress back. Use KOReader sync or Mihon's tracker for
that.

## Kobo (built-in sync)

A Kobo e-reader can sync with Plinthio directly: books arrive over Wi-Fi, and reading
progress goes both ways. No Kobo account or cable is needed after setup.

1. In **Settings → Sync & history → Kobo**, name the device and press **Add Kobo**. Copy the
   address it shows (it's shown once, and works like a password).
2. Connect the Kobo to a computer and open `.kobo/Kobo/Kobo eReader.conf`. In the
   `[OneStoreServices]` section, set `api_endpoint=` to that address.
3. Eject the Kobo and tap **Sync**.

By default every EPUB you can see is sent; choose one of your libraries for reading, or a
smart library for any media, under **Books to send** to send only the books in it. MOBI, AZW3 and FB2 books are sent
too when the server has Calibre's `ebook-convert`. **Send everything again** makes the next
sync start over. Removing a book on the Kobo takes it off that device's list. Removing the
device here stops it syncing. The Kobo store isn't available on a Kobo pointed at Plinthio.

## Hardcover, Goodreads and StoryGraph

- **Hardcover:** paste your API token (hardcover.app → Settings → API access) in
  **Settings → Sync & history**. Books with an ISBN that you finish or are reading, and your
  ratings, are sent every few hours, or now with **Sync now**.
- **Import:** Goodreads' and StoryGraph's CSV exports can be imported there. Plinthio shows
  what matches titles on the server first, then marks those books finished (dated as in the export),
  sets your ratings, and puts your to-read shelf in a **Want to Read** list.
- **Export:** **Download CSV** saves your books, audiobooks and manga in Goodreads' layout,
  which Goodreads, StoryGraph and Hardcover import.

## Importing from other apps

**Settings → Sync & history → Import from another app** (also offered once, when you first sign
in) brings your history over from another app: from the files it exports, from its server
(with an address and an API key or your sign-in), or from a tracker by your username. The apps
are grouped the same way as on the card:

| Kind of app | Apps | How |
| --- | --- | --- |
| Reading | [BookOrbit](#bookorbit), [KOReader](#koreader), [Readwise](#readwise), [Kindle](#kindle), [Kobo](#kobo) | Export files |
| Reading servers | [Audiobookshelf](#audiobookshelf), [calibre and Calibre-Web](#calibre-and-calibre-web), [Kavita](#kavita), [Komga](#komga) | The server, or its files |
| Trackers | [MyAnimeList (and Kitsu)](#myanimelist-and-kitsu), [AniList](#anilist), [Letterboxd](#letterboxd), [IMDb](#imdb), [Trakt](#trakt) | Export files, or your AniList username |
| Video servers | [Jellyfin and Emby](#jellyfin-and-emby), [Plex](#plex) | The server |

Every import works the same way:

- A preview shows, for each kind, what will be added, what is already here, where yours is
  kept, and what has no match on this server, with those titles listed. Nothing is saved until
  you choose **Import**. A preview is kept for a day, or until you start another.
- Only your own account changes, and only titles you can see count (content limits, Kids Mode
  and hidden titles apply).
- Nothing is deleted or un-finished, your own ratings stay, progress moves only forward, and
  importing again adds nothing twice. Something you delete after importing isn't brought back.
- Books match by KOReader's file fingerprint or ISBN, then by the file's last folder and name
  (when both servers read the same media folder), then by series and number, then by title and
  author, in any script. A title with more than one possible match is left alone and listed.
- Films and shows match by their TMDB, IMDb or TVDB ids when the other app has them, episodes
  by season and episode number, anime also by AniList or MyAnimeList id, and otherwise by title
  and year. A rating on a whole show goes on its first episode, since Plinthio rates each entry.
  Titles on a watchlist go to a **Watchlist** library, including ones not on the server yet.
- Highlights are added to **EPUB** books, placed where the other app's position points when
  the text there matches, else by their text, which has to be unique in the book (or in the
  chapter of the same name). The preview lists the ones that couldn't be placed.
- Collections, shelves and lists become libraries for any media. You name each one in the
  preview; one left without a name isn't made.
- A server address and its key or password are used for that import only and aren't kept. A
  server on your local network can only be reached by an admin, or once an admin lists it under
  **Admin → Features → Servers people may import from**.


### BookOrbit

**Settings → Sync & history → Import from another app** brings over what you kept in
BookOrbit: highlights and their notes, what you've finished (with the dates of each read),
what you're reading and how far, ratings (half stars kept), your want-to-read books and
your collections. It changes only your own account.

1. In BookOrbit, download any of these. Each one is optional; bring the ones you want.
   - **Highlights:** **Annotations** → **Export** → **JSON**. That covers every book you can
     open; a book's **Highlights** tab exports just that book. CSV works as well. The Markdown
     export works too, but it has no positions, so its highlights are placed by their text
     alone.
   - **Status, progress and ratings:** open a library in **table view**, then **Export
     Metadata**. Choose all matching books, CSV or JSON, the **canonical** columns, and tick
     **Include personal data** (without it the reading columns are empty). Leave file paths
     off.
   - **Past reads:** **Reading history** → **Export** → CSV or JSON, for all time. Each
     completed (or skimmed) read becomes a dated finish, so last year's books count toward last
     year.
   - **Collections:** open a collection in table view and use **Export Metadata** the same way.
     Each of these files becomes one of your libraries. Name it in the preview (each is shown
     with its file's name), or rename the file to the collection's name before choosing it.
2. In Plinthio, choose **BookOrbit**, then **Choose files** and pick all of them at once (up to
   6 files of 16 MB each).
3. The preview shows, for each kind, what will be added, what is already here, where your own
   is kept, and what has no match on this server, with those titles listed. Nothing is saved
   until you choose **Import**. A preview is kept for a day, or until you choose files again.

What happens to each:

| From BookOrbit | In Plinthio |
| --- | --- |
| Read, skimmed | Marked finished, unless you've started it again here since the last finish there. Each read's date is a finish in your history |
| Reading, re-reading, on hold | Progress, when it's further along and more recent than yours here |
| Want to read | The **Want to Read** list (books and comics) or **Want to Listen** (audiobooks). Titles not on the server are kept on the list to find later |
| Rating | Your rating, unless you already rated the title here |
| Collection | A library for any media with those titles, including ones not on the server |
| Highlight | A highlight in the EPUB, with its note and the nearest of the reader's colours |
| Abandoned, unread | Left alone |

Titles are matched by ISBN, then by title and author, among the titles you can see (content
limits, Kids Mode and hidden titles apply). When BookOrbit says a book was an audiobook, the
audiobook is matched rather than the ebook. A title with more than one possible match is left
alone and listed.

Highlights are added to **EPUB** books. Each one is placed where BookOrbit's position points
when the text there matches, which needs the same edition. Otherwise it is found by its text,
which has to be unique in the book (or in the chapter of the same name). Highlights KOReader
sent to BookOrbit are placed with KOReader's position. The preview lists the ones that couldn't
be placed: page notes on comics and PDFs, text this server's copy doesn't have, or a passage
that appears more than once.

Importing again is safe: nothing is added twice, nothing is deleted or un-finished, and a
highlight or read you delete after importing isn't brought back. BookOrbit's highlights export
stops at 5,000 rows without saying so; the preview warns when a file has exactly that many,
and exporting the busiest books from their Highlights tab fills the gap.

Not imported yet: bookmarks, journal entries, exact positions inside a book or audiobook, and
collections' order. BookOrbit only offers those through its API.

### KOReader

**Settings → Sync & history → Import from another app → KOReader** brings over what KOReader
kept on your e-reader: the books you finished (with the day of each read), how far you got,
your reading time, ratings, highlights with their notes, and page bookmarks. It changes only
your own account, and it works whether or not you used Plinthio's KOReader sync.

1. Connect the e-reader to your computer (or open its storage on Android) and copy either or
   both of these. Each is optional.
   - **Reading statistics:** `statistics.sqlite3` in KOReader's settings folder:
     `koreader/settings/` on most devices, `.adds/koreader/settings/` on a Kobo. It's there
     when the **Reading statistics** plugin is on (it is by default). It has every book you
     opened, when you last read it, where you were, and the time spent on each page.
   - **Book settings:** KOReader keeps a `.sdr` folder beside each book
     (`Title.sdr/metadata.epub.lua`) with its highlights, notes, bookmarks, status
     (Reading, On hold, Finished), rating and position. Zip the folder that holds your books
     and choose the ZIP: only the `.sdr` folders are read, the books themselves are skipped.
     If KOReader is set to keep book metadata in its own folder, zip
     `koreader/docsettings/` or `koreader/hashdocsettings/` instead. A single
     `metadata.epub.lua` works too.
2. In Plinthio, choose **KOReader**, then **Choose files** and pick both at once (up to 6 files
   of 128 MB each). If your books folder zips larger than that, copy just the `.sdr` folders
   into a new folder and zip that.
3. Check the preview, then choose **Import**.

What happens to each:

| From KOReader | In Plinthio |
| --- | --- |
| Finished (book status) | Marked finished, dated the day you marked it, unless you've started it again here since |
| Reached the last page (statistics) | A finished read on that day, when at least half the book was read. A book you put **On hold** isn't counted |
| Reading, and where you were | Progress, when it's further along and more recent than yours here. PDFs and comics keep the page |
| Reading time | Your reading time per hour, in Stats and Recap, as KOReader measured it |
| Rating (1–5 stars) | Your rating, unless you already rated the book here |
| Highlight, note | A highlight in the EPUB, with its note and the nearest of the reader's colours |
| Page bookmark | A bookmark on that page in PDFs and comics |
| On hold | Left alone, apart from the position |

Books are matched by KOReader's file fingerprint first (the same one KOReader sync uses), then
by the file's name and folder, series and number, and title and author, among the titles you
can see (content limits, Kids Mode and hidden titles apply).

Highlights are placed where KOReader's position points when the text there matches, which
needs the same edition; otherwise they're found by their text. Highlights in PDFs, and
bookmarks in EPUBs, can't be placed yet and are listed in the preview.

Importing again is safe: nothing is added twice, and nothing is deleted or un-finished.

Not imported: highlights older KOReader versions (before 2014) kept only outside the
bookmark list, vocabulary builder words, and the book's notes file.

### Readwise

**Readwise** brings over the highlights and notes Readwise collected from Kindle, Apple Books,
Kobo, Instapaper and other apps, so one file covers all of them.

1. On readwise.io, open **readwise.io/export** and choose **CSV**. A file in Readwise's own
   import layout (Highlight, Title, Author, Note, Date) works too.
2. In Plinthio, choose **Readwise**, then **Choose files** and pick the CSV (up to 16 MB).
3. Check the preview, then choose **Import**.

Highlights are grouped by book title and author and added to **EPUB** books that contain
their text; the text has to be unique in the book. The same passage listed twice (Readwise can
re-import a Kindle highlight) is added once. Highlights from articles, tweets and books not on
this server are listed in the preview. Notes made only of Readwise tags (`.h1`, `.tag`) aren't
kept as notes. Readwise's own positions (Kindle locations, page numbers) aren't used, since
they don't point into this server's copy.

### Kindle

Brings over the highlights, notes and bookmarks you made on a Kindle e-reader.

**What to upload:** `My Clippings.txt`. Connect the Kindle to a computer with a USB cable, open the Kindle drive, then the `documents` folder. Files from more than one Kindle can be uploaded together; the same highlight in both is added once.

**What comes over**

| From the clippings file | Becomes |
|---|---|
| Highlight | A highlight on the EPUB copy of that book, when its text is found in the book |
| Note | The note of the highlight it was written on. A note on no highlight becomes a bookmark with that note. |
| Bookmark | A bookmark on a PDF or comic of that book, at the same page |

Books are matched by title and author as the Kindle shows them.

**Limits**

- The file has no reading progress, finished books or ratings, so none are imported.
- Kindle never removes anything from this file. A highlight you changed on the device appears twice; only the latest version is imported. A highlight you deleted on the device is still in the file and is imported too.
- Highlights are placed by their text alone. Text that isn't in your copy of the book (another edition or translation), or that appears more than once in it, is listed under "can't place" in the preview.
- Kindle positions (locations) don't exist in EPUB files, so bookmarks only land on books that have pages (PDFs and comics).
- Some publishers limit how much can be copied out of a book. Past that limit the Kindle writes a placeholder instead of the text; those entries are skipped and the preview says so.
- The device writes dates in its own language and clock time with no time zone. English, German, French, Spanish, Italian, Portuguese, Dutch, Japanese and Chinese dates are read; the server's time zone is assumed.
- Kindle apps on phones and computers don't write this file. Only e-readers do.

### Kobo

Brings over your reading from a Kobo e-reader: what you finished and when, what you're reading and how far you got, ratings, collections, and highlights with their notes.

**What to upload:** `KoboReader.sqlite`, the e-reader's own database.

1. Connect the Kobo to a computer with a USB cable.
2. Make the computer show hidden files (on a Mac, press Cmd+Shift+. in Finder; on Windows, View → Show → Hidden items). The folder you need starts with a dot.
3. Open the `KOBOeReader` drive, then the `.kobo` folder, and choose `KoboReader.sqlite`.

Plinthio only reads a private copy of the file, which it deletes afterwards. Nothing on the e-reader changes.

**What comes over**

| On the Kobo | Becomes |
|---|---|
| Finished | Finished, with the date it was finished when the e-reader recorded one |
| Reading, with the percent read | Your progress, unless you're further along here or read it here more recently |
| Star rating | Your rating, unless you've already rated the book here |
| Collections | Libraries with the same names |
| Highlights and notes | Highlights on the EPUB copy of the book, when their text is found in it |

Books are matched by ISBN, then by title and author. A sideloaded book whose file name and folder are the same here also matches by its file. Books you never opened, rated or added to a collection are left out.

**Limits**

- Bookmarks (dog-ears) aren't imported: Kobo stores them as positions in its own converted copy of the book, which don't exist in your EPUB.
- Handwritten markup (on stylus models) isn't imported.
- Highlights are placed by their text, using the chapter name when the passage appears more than once. Text that isn't in your copy of the book is listed under "can't place".
- Older firmware doesn't record when a book was finished; those books are marked finished without a date.
- Books you read through the Kobo app on a phone or computer are only included if they synced to this e-reader.
- The file can be large (up to 128 MB is accepted).

### Audiobookshelf

Brings in your listening history from Audiobookshelf, either straight from the server or from one of its backups.

**What comes across**

| From Audiobookshelf | In Plinthio |
|---|---|
| Where you stopped in an audiobook (seconds) | Your resume point, if it's further along and newer than the one here |
| Finished, with the day you finished | Marked finished, and the finish counts in that year's Recap |
| Ebook progress (the built-in ebook reader) | Your place in the EPUB, as a percentage |
| Audio bookmarks (time and title) | Bookmarks in the audiobook |
| Podcast episode progress and finishes | The same, for the episode in your podcasts library |
| Collections and your playlists | Libraries. You name each one in the preview, or clear the name to skip it |

Audiobookshelf has no ratings or "want to read", so there's nothing to bring for those. Listening time per day isn't imported.

Books are matched by ISBN first. Next comes the file: when both servers read the same media folder, even mounted at different places, the last folder and the file name are enough. Last are series and number, then title and author. An ebook and an audiobook of the same book stay apart.

**From the server**

1. Choose **Audiobookshelf**, then **Server**.
2. Enter the address you open Audiobookshelf at, with its port (for example `http://192.168.1.10:13378`). A server under a path, such as `https://example.org/audiobookshelf`, works too.
3. Sign in one of two ways:
   - **API key.** On Audiobookshelf 2.26 and later, an admin opens **Settings → API Keys**, creates a key for your user and copies it. On older versions, an admin finds your API token on your user's page under **Settings → Users**.
   - **Username and password**, your Audiobookshelf ones. Plinthio signs out again when the import is done.
4. Check the preview, then confirm.

Only the signed-in account's history is read. The key or password is used for this import and isn't stored. A server on your home network can only be reached by an admin, unless an admin has added it under Admin → Features → Servers people may import from.

**From a backup**

Use this when the Audiobookshelf server is already gone.

1. In Audiobookshelf, open **Settings → Backups** and download a backup. It's a `.audiobookshelf` file.
2. In Plinthio, choose **Audiobookshelf**, then **Export files**, and pick that file.

Backups from Audiobookshelf 2.3 onwards work. Earlier ones used a different format. A backup can be at most 128 MB, and it includes every cover. If yours is bigger, choose `absdatabase.sqlite` from the server's config folder instead: it holds the same history without the covers.

A backup holds every account on that server. Plinthio takes only the account with the same username as yours, or the only account that has any history. If there are several accounts and none has your username, nothing is imported; use the server import instead, signed in as yourself.

**Limits**

- A book that has since been removed from Audiobookshelf is still found from its listening sessions when you import from the server. With a backup, its progress is left out, and the preview says so.
- An audiobook in several files is one title in both apps, and its position counts across all the parts.
- Items you can't see in Plinthio (hidden, above your content limit, or in a library you can't open) aren't matched.

### calibre and Calibre-Web

Brings over your reading from a calibre library, and from Calibre-Web or Calibre-Web Automated if you read through one: what you finished and when, what you're reading and how far you got, ratings, tags and shelves, and the highlights you made in calibre's e-book viewer.

It's under **Reading servers** as **Calibre / Calibre-Web**, and takes database files, not a server address.

**What to upload**

| You use | Upload |
|---|---|
| calibre on a computer | `metadata.db` from your calibre library |
| Calibre-Web or Calibre-Web Automated | `app.db` from its config folder **and** `metadata.db` from the library it serves, together in one import |

- `metadata.db` is in the top folder of the calibre library. In calibre, select any book and press **O** (Open containing folder): the library folder is two levels up. Close calibre first so the file is up to date.
- `app.db` is in Calibre-Web's config folder. With Docker it's the folder mounted at `/config`. Calibre-Web Automated keeps it in the same place, with the same tables.
- `app.db` names books only by calibre's own numbers, which is why the library's `metadata.db` has to come with it. Upload the `metadata.db` of the one library Calibre-Web serves: with two libraries the numbers can't be told apart, and the preview says `app.db` was left out.
- Each file can be up to 128 MB. Plinthio reads a private, read-only copy and deletes it afterwards. From `app.db` it reads only account names and reading data, never passwords, e-mail addresses or Kobo tokens.

**What comes over**

| From | Becomes |
|---|---|
| A yes/no custom column named `#read` (or `#is_read`, `#have_read`, `#finished`, `#completed`) | Finished |
| A date custom column named `#date_read` (or `#read_date`, `#date_finished`, `#finished`, `#date_completed`) | Finished, on that day (one past read in Recap) |
| A number column named `#percent_read` (or `#progress`, `#reading_progress`) | In progress at that percent; 100 counts as finished |
| calibre's rating (0–5 stars, half stars included) | Your rating |
| Tags | Libraries, one per tag, named in the preview |
| Highlights from calibre's e-book viewer (calibre 5 or later), with notes and colours | Highlights on the EPUB copy of that book, when the text is found in it |
| Calibre-Web: Read / Unread | Finished, dated the day it was marked read |
| Calibre-Web: In progress, with Kobo sync's percent | In progress at that percent |
| Calibre-Web: shelves | Libraries, one per shelf. A shelf and a tag with the same name become one library. |
| Calibre-Web: Archived Books | A library named "Archived Books" |

If Calibre-Web was set to keep the read status in a calibre custom column (Admin → Edit Basic Configuration → Feature Configuration), that column is used, whatever its name.

Books are matched by ISBN, then by file when Plinthio scans the same calibre folder (the book's folder and file name, so the two servers can mount it at different places), then by series and number, then by title and author.

**Limits**

- Only books with something to bring are imported: never-opened, unrated, untagged books are skipped.
- A library with more than 30 tags (usually genres from downloaded metadata) doesn't turn tags into libraries; the preview says so. Shelves still come over.
- `app.db` holds every Calibre-Web account's reading. When only one account has any, that one is imported. When several do, none of it is, and the preview says so; ratings, tags and highlights from `metadata.db` still come over. The built-in Guest account is never used.
- Highlights from calibre's content server are taken when one person (or nobody signed in) made them. With several signed-in readers, only the viewer's and the signed-out ones come over, and the preview says so.
- Highlights are placed by their text. Text that isn't in your copy of the book, or appears more than once, is listed under "can't place". Underlines and strike-throughs become yellow highlights; calibre's red and purple become pink.
- calibre viewer bookmarks, Calibre-Web's web-reader position and Kobo reading time aren't imported: their positions belong to the other app's copy of the file.
- calibre's rating is whatever is in the Rating column. If you let calibre download ratings with metadata, those are the store's ratings, not yours.
- Calibre-Web keeps no finish dates, only when the status last changed, so a book marked read in a batch shows every book finished that day.

### Kavita

**Settings → Sync & history → Import from another app → Reading servers → Kavita** reads your
history straight from your Kavita server: every chapter or volume you finished, where you are
in the ones you started, your series ratings (half stars kept), your **Want to Read** series,
and your own reading lists and collections. It changes only your own Plinthio account, and it
needs Kavita 0.7.8 or later.

1. In Kavita, open **User Settings → Manage Auth Keys** and create a key. On versions before
   0.8.9, copy the **API key** from **User Settings → 3rd Party Clients** instead. Use the key
   of your own Kavita account: the import brings what that account read.
2. In Plinthio, choose **Kavita**, enter the address you open Kavita at (for example
   `http://192.168.1.10:5000`, including any path such as `/kavita` behind a reverse proxy),
   paste the key and choose **Preview**.
3. The preview shows what will be added, what is already here, where yours is kept and what
   has no match. Your reading lists and collections are listed as libraries: name each one, or
   leave a name empty to skip it. Nothing is saved until you choose **Import**.

| From Kavita | In Plinthio |
| --- | --- |
| A chapter or volume read to its last page | Marked finished, on the day it was last read |
| A chapter or volume started | Progress: the same page for comics and PDFs, the same share of the book for EPUBs, when it's further along and more recent than yours here |
| Series rating | Your rating on the series' first volume (or first chapter), unless you already rated it here |
| Want to Read | The **Want to Read** list, on the series' first volume |
| Your reading lists | A library each, with the chapters on the list |
| Your collections | A library each, with every volume of its series |

Titles are matched by KOReader's file fingerprint or ISBN when Kavita has them, then by the
file's folder and name (when both servers read the same media folder), then by series and
volume or chapter number, then by title and author.

Limits:

- Kavita keeps no date for finishing a chapter, so the date is the last time it was read. A
  chapter read twice counts once.
- Reading lists other people promoted, bookmarks, annotations and reading time aren't imported.
- The key is used for this import only and isn't kept. The Kavita server must be one this
  account may reach (see "Importing from another app" above).
- A very large library stops asking about list and collection series once it reaches the
  import's request limit; what you read is asked about first, and the preview says when some
  were left out.

### Komga

Apps written for Komga work with Plinthio's Komga-compatible API (`/api/v1`).

**Settings → Sync & history → Import from another app → Reading servers → Komga** reads your
history straight from your Komga server: every book you finished (with the date Komga
recorded), where you are in the books you started, and the read lists and collections you
can see. It changes only your own Plinthio account, and it needs Komga 1.19 or later.

1. Choose how to sign in:
   - **API key** (Komga 1.20 or later): in Komga, open **Account Settings → API Keys**,
     generate a key and copy it. Komga shows it only once.
   - **Username and password**: the email and password you sign in to Komga with. Plinthio
     signs in once, uses that session for the import and signs out at the end.
2. In Plinthio, choose **Komga**, enter the address you open Komga at (for example
   `http://192.168.1.10:25600`), then the key or the email and password, and choose
   **Preview**.
3. The preview works as for Kavita: name each read list and collection, or leave a name empty
   to skip it, then choose **Import**.

| From Komga | In Plinthio |
| --- | --- |
| Read | Marked finished, on the day Komga recorded |
| In progress | Progress: the same page for comics and PDFs, the same share of the book for EPUBs, when it's further along and more recent than yours here |
| Read list | A library with its books |
| Collection | A library with every book of its series |

Titles are matched by ISBN, then by the file's folder and name (when both servers read the
same media folder), then by series and book number, then by title and author.

Limits:

- Komga has no ratings or want-to-read list, so there are none to bring. It keeps one read
  date per book, so a book read twice counts once.
- Read lists and collections in Komga are shared by everyone on that server; each one you can
  see is offered as a library, and you can skip any by leaving its name empty.
- The key or password is used for this import only and isn't kept.

### MyAnimeList (and Kitsu)

**What comes across:** your anime list and your manga list. For anime: which episodes you've watched, your score, the day you finished a series, and Plan to Watch. For manga: how many volumes you've read, your score, and Plan to Read.

**What to download:**

1. Signed in on myanimelist.net, open `myanimelist.net/panel.php?go=export`.
2. Choose **Anime List** and select **Export My List**, then do the same with **Manga List**.
3. In Plinthio, go to **Settings → Sync & history → Import from another app**, choose Trackers, then MyAnimeList, and choose both files at once. Each one is an `.xml.gz` file; there's no need to unpack it (an unpacked `.xml` works too).

**Kitsu:** in Kitsu's settings, export your library as a MyAnimeList XML file and choose that file under MyAnimeList.

**How titles are found:**

- A show whose metadata was matched on AniList carries its AniList and MyAnimeList ids, so it's found by id. Any other show is found by its title.
- MyAnimeList's export names each title in romaji ("Shingeki no Kyojin"). If your folder uses the English name, it's only found once the show has been matched on AniList, or by importing with AniList by username instead, which also brings the English and native titles.
- MyAnimeList has one entry per season. An entry whose title ends in a season number ("… Season 2", "… 2nd Season") marks that season of the show. Other sequel names (a subtitle, "Part 2", a cour) aren't found by title and are listed as not found.
- Episodes are counted from the first: 12 episodes watched of a first season marks episodes 1 to 12. A completed series marks as many episodes as it has, not the seasons after it.
- Films are marked watched with the day you finished them. OVAs and specials are found by their own title only.
- Manga is matched by series name: reading 5 volumes marks volumes 1 to 5 of that series as read, and the score goes on volume 1. A completed series with no volume count marks all of the series' volumes MyAnimeList knows about.

**Limits:**

- Rewatch counts aren't imported, since MyAnimeList has no dates for them. Only the finish day is kept, on the last episode watched.
- Chapters can't be placed in volumes, so a manga you've tracked only by chapter isn't marked. The preview says when that happens.
- Dropped titles keep the episodes you watched; nothing else is stored for them.
- Plan to Watch titles go on your Watchlist, including ones that aren't on the server yet.
- Up to 6 files of 16 MB each per import.

### AniList

**What comes across:** your public anime and manga lists. For anime: episodes watched, score, the day you finished, and Planning. For manga and light novels: volumes read, score, and Planning. Your custom lists become libraries.

**What to enter:** your AniList username, under **Settings → Sync & history → Import from another app** → Trackers → AniList. It's the name in your profile's address: `anilist.co/user/YourName`.

**Your list must be public.** Plinthio reads it through AniList's public API without signing in, so a private profile looks like one that doesn't exist. Either make it public for the import, or export it as XML in AniList's list settings and import that file under MyAnimeList.

**How titles are found:** as for MyAnimeList, with two improvements: AniList gives the English, romaji and native titles plus alternative names, and every entry carries its AniList id, so a show matched on AniList to that same entry is always found. Light novels go to book series and manga to manga series where the server has both.

**Limits:**

- Scores are taken on AniList's 100-point scale, whatever scale you use there, and turned into half stars.
- A finish date needs a day: one with only a month or year isn't recorded as a watch.
- Manga tracked only by chapter isn't marked, as for MyAnimeList.
- AniList limits how often it can be asked. If it's busy, wait a few minutes and try again.
- Only your username is sent to AniList. Nothing is written back to your AniList account.

### Letterboxd

Brings over the films you logged on Letterboxd: what you watched and when, your ratings, your watchlist and your lists.

**What to upload:** the ZIP from Letterboxd's data export. On letterboxd.com, open **Settings**, then the **Data** tab, and choose **Export your data**. The ZIP downloads straight away. You can also upload single files from it, such as `diary.csv` or one list from the `lists` folder. Each file in the ZIP may unpack to 16 MB, far more than an export holds.

**What comes over**

| In the export | Becomes |
|---|---|
| `diary.csv` | Watched, with one past watch per diary entry on its watched date (rewatches included) |
| `watched.csv` | Watched, without a date for films that have no diary entry |
| `ratings.csv` | Your rating, unless you've already rated the film here. A rating that's only in the diary is used when the film has none in `ratings.csv`. |
| `watchlist.csv` | Your Watchlist. A film that isn't on this server stays on it, to look out for. |
| `lists/*.csv` | One library per list, named after the list. You can rename it in the preview. |

**Limits**

- Letterboxd's export has no TMDB or IMDb ids, so films are matched by title and year (a year either side is allowed, since release years differ by country). A film whose title here differs from Letterboxd's, for example one named in another language, isn't found and is listed in the preview.
- Two diary entries for the same film on the same day count as one watch, because the diary has dates without times.
- Likes, reviews, comments and what's under `deleted/` and `orphaned/` aren't imported.
- A film that's both watched and on the watchlist is marked watched only.
- Letterboxd only holds films, so nothing is matched against shows or anime.

### IMDb

Brings over your IMDb ratings, your watchlist and your lists. Every row carries the title's IMDb id, so films and shows match exactly when this server knows their IMDb id.

**What to upload:** one or more CSV files from IMDb, all at once.

1. Ratings: on imdb.com, open **Your ratings** and choose **Export**.
2. Watchlist: open your **Watchlist** and choose **Export**.
3. Lists: open a list and choose **Export**.
4. IMDb prepares the files in the background. Download them from **Your exports** once they're ready.

**What comes over**

| In the file | Becomes |
|---|---|
| A rated film | Watched (without a date) and your rating, unless you've already rated it here |
| A rated series | Your rating, on its first episode. The series isn't marked watched. |
| Watchlist | Your Watchlist. A title that isn't on this server stays on it, to look out for. |
| A list | A library. It's named after the file, which IMDb names after the list; a file still called `ls…` gets a default name you can change in the preview. |

**Limits**

- IMDb has no watch history, so no watch dates come over. A rating counts as having watched a film.
- Ratings of single episodes are left out, and the preview says so: IMDb's export gives the episode's own id, not its show's.
- Video games, podcasts and music videos are skipped.
- A title this server has no IMDb id for is matched by its title and year instead, using IMDb's English title.
- The watchlist file is recognised by its name (`WATCHLIST.csv`). Renamed, it's imported as a list.

### Trakt

Brings over your Trakt history: every film and episode you watched with the date and time, ratings of films, shows, seasons and episodes, paused playback, your watchlist and your lists.

**What to upload:** the ZIP from Trakt's data export. On trakt.tv, open **Settings**, then **Data**, and start an export. Trakt emails a link when it's ready; download the ZIP and upload it here. Single JSON files from it work too. Up to 32 MB is accepted, and each file in the ZIP may unpack to 32 MB.

**What comes over**

| In the export | Becomes |
|---|---|
| Watch history (`watched-history-*.json`) | Watched, with one past watch per play, at its time |
| Watched films and shows (`watched-movies-*.json`, `watched-shows.json`) | Watched. A film or episode with no play in the history keeps its last watch date. |
| Ratings (`ratings-*.json`) | Your rating (Trakt's 1–10 as half stars), unless you've already rated it here. A show's or season's rating goes on its first episode. |
| Paused playback (`watched-playback.json`) | A resume point, unless you're further along here or watched it here more recently |
| Watchlist (`lists-watchlist.json`) | Your Watchlist. A title that isn't on this server stays on it, by its TMDB id. A listed season or episode puts its show on the watchlist. |
| Lists and favourites (`lists-list-*.json`, `lists-favorites.json`) | One library per list, named as on Trakt when `lists-lists.json` is in the upload |

Films and shows are matched by their TMDB, IMDb and TVDB ids, then by title and year. Episodes are matched by season and episode number.

**Limits**

- Trakt doesn't document its export files. Plinthio recognises each file by what's in it, and only tells the watchlist, favourites and custom lists apart by their file names.
- Collections, comments, notes, hidden items, likes and your profile aren't imported.
- Trakt has no AniList or MyAnimeList ids, so anime matches by its TMDB or TVDB id, or its title.
- A resume point is a percentage, so it lands at the same share of your copy here.
- A film that's both watched and on the watchlist is marked watched only.
- Trakt's API (signing in instead of uploading) isn't supported: each server would need its own registered Trakt app.

### Jellyfin and Emby

Plinthio reads your history straight from your Jellyfin or Emby server. Nothing is downloaded or uploaded.

**What comes across**
- Every film and episode you played, marked watched on the day you last played it. These servers keep only the last play, so a film you watched three times arrives as one dated watch.
- Films and episodes you started, with the point where you stopped. Plinthio takes a resume point only when it's further along than the one it already has.
- Your ratings of films, shows and episodes, if you set any, turned into half stars.
- Favourite films and shows, as a library. You name it in the preview; one left without a name isn't made.

**How it matches**
- Films and shows match by their TMDB, IMDb or TVDB ids, plus the AniList id if Jellyfin's AniList plugin set one. When there's no id, they match by title and year.
- Episodes match by their show plus their season and episode numbers. An episode with no numbers (some extras and specials) is left out, and the preview says so.
- For the best results, both servers should have fetched metadata for your library.

**What to enter**
1. The address you open Jellyfin or Emby at, for example `http://192.168.1.10:8096`. If Emby only answers under `/emby`, Plinthio finds it there.
2. Sign in with your own username and password on that server. Plinthio reads only your history. It signs in as a separate device named "Plinthio Import" and signs out again when the import is done.
3. As an admin, you can use an API key instead and enter the username whose history to import. In Jellyfin, create the key under **Dashboard → API Keys**. In Emby, create it under **Settings → Advanced → API Keys**.

The password or key is used only for this import. It isn't stored.

**Limits**
- Watch history comes from the server's played flags and last-played dates. Older plays of the same title have no dates.
- Collections and playlists aren't read.
- Only an admin can reach a server on your local network, unless an admin adds it under **Admin → Features → Servers people may import from**.

### Plex

Plinthio reads your history from your own Plex Media Server, using your X-Plex-Token.

**What comes across**
- Every film and episode in your film and show libraries that you played, marked watched on the day you last played it. Plex keeps only the last play.
- Films and episodes you started, with the point where you stopped.
- Your ratings of films, shows and episodes, turned into half stars.

**How it matches**
- Films and shows match by the TMDB, IMDb and TVDB ids Plex's agents give them. This works with the current Plex agents, the older legacy agents, and the TVDB ids from the HAMA anime agent. When there's no id, they match by title and year.
- Episodes match by their show plus their season and episode numbers. Episodes with no numbers, such as some date-based shows, are left out, and the preview says so.

**What to enter**
1. Your server's own address, for example `http://192.168.1.10:32400`.
2. Your X-Plex-Token. To find it, open any film in Plex Web, choose **⋯ → Get Info → View XML**, and copy what follows `X-Plex-Token=` in the address bar.

The token is used only for this import. It isn't stored, and it goes in a request header, never in an address.

**Limits**
- A token belongs to one account. Everyone in a Plex Home imports with their own token. A server owner's token reads the owner's history, not other users'.
- History kept only on plex.tv (other servers, streaming) and the Plex watchlist aren't on your server, so they can't be read.
- Music, photo and other libraries are skipped. Collections and playlists aren't read.
- The local-network rule for Jellyfin and Emby applies here too.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Mihon "HTTP 401" | Wrong username or key, or the key was deleted. Make a new key |
| Mihon shows nothing | The account can't see any comic, manga or PDF media folders (check content limits and Kids Mode), or the address has `/api` on the end |
| Mihon tracking doesn't update Plinthio | Tracking → Komga isn't on, or the series isn't linked. Tracking only records finished chapters |
| KOReader "Unauthorized" | The key was made before 1.0.0, you chose Register, or the username is wrong |
| KOReader syncs between devices but Plinthio's progress doesn't move | The file on the e-reader differs from the one in the library. Download it from Plinthio so the fingerprint matches |
| OPDS reader never asks for a password | Use `/api/opds`, not the web address. Some readers need the credentials entered in the catalog's settings |
