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

## Coming from BookOrbit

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

## Coming from Komga

Apps written for Komga work with Plinthio's Komga-compatible API (`/api/v1`). To bring your
reading history from another server, export it as a Goodreads-style CSV and import it as
above.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Mihon "HTTP 401" | Wrong username or key, or the key was deleted. Make a new key |
| Mihon shows nothing | The account can't see any comic, manga or PDF media folders (check content limits and Kids Mode), or the address has `/api` on the end |
| Mihon tracking doesn't update Plinthio | Tracking → Komga isn't on, or the series isn't linked. Tracking only records finished chapters |
| KOReader "Unauthorized" | The key was made before 1.0.0, you chose Register, or the username is wrong |
| KOReader syncs between devices but Plinthio's progress doesn't move | The file on the e-reader differs from the one in the library. Download it from Plinthio so the fingerprint matches |
| OPDS reader never asks for a password | Use `/api/opds`, not the web address. Some readers need the credentials entered in the catalog's settings |
