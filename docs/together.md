# Together: watch parties, libraries, requests and ratings

## Watch parties

Watch a movie or show with people in other places, in sync. Watch parties are **off** until
an admin turns them on in **Admin → Features → Watch parties** (or in the setup
wizard).

### Using them

1. On any movie or episode, press **Watch Together**.
2. Share the invite link, or the six-letter code. Codes avoid 0/O and 1/I/L so they can be
   read out loud.
3. Anyone with an account on the server opens the link, signs in if needed, and joins.
   Signing in returns them to the party.

In a party:

- **Play, pause and seeking** stay in step for everyone. Each person streams from the
  server as they would alone; only the playback state is shared.
- **Who's in control:** the host chooses **host only** (the default) or **everyone**. Guests
  without control can still pause for themselves, and are put back in step.
- **Buffering:** if someone's connection stalls, the party waits for them, for up to 15
  seconds.
- **Next episode:** starts for everyone together.
- **Chat** and a member list. The last 50 messages are kept.
- **End party:** the host ends it for everyone.

### Limits and behaviour

- Up to 20 parties at once, with 20 people each.
- Parties live in the server's memory. A restart ends them, and the host shares a new link.
- A party everyone has left is kept for a minute, so a refresh or dropped connection can
  rejoin.
- **Content limits and Kids Mode still apply.** Nobody can join something their account
  can't open, and the host can't move the party to something a member can't watch (P603,
  P604).
- Turning watch parties off ends every party in progress.
- Friends outside your home network need to reach the server. See
  [Using Plinthio away from home](remote-access.md).

Error codes P600–P605 cover parties; see [Error codes](error-codes.md).

## Libraries

**Libraries** are your own collections, such as "Movies to binge" or "Date night shows".
Each person makes, renames and deletes their own, and nobody else sees them. They have
nothing to do with the media folders an admin adds in **Admin → Media folders**. The
Libraries page is in the top bar, after the media types, and in the side bar, which also
lists each of your libraries with how many titles it holds (see
[Configuration → Side bar and top bar](configuration.md#side-bar-and-top-bar)).

- Every library you have is on the one Libraries page, whatever kind it is and whichever app
  made it. The filters at the top (**All**, **Movies**, **Shows**, **Anime**, **Read**,
  **Listen**) show the libraries that hold that kind of title, or are kept to it, and the
  search box finds one by name. A smart library has a wand next to its name.
- **New library** (on the Libraries page, or the **+** in the side bar) asks for a name and,
  if you like, **Only this kind of media**, so it only takes movies, say. Leave that on
  **Any** for a library that takes anything. Tick **Smart library** to fill it from rules
  instead: the rules editor opens next with the name already in it.
- Open a library to **Rename**, **Delete** or **Show on Home** it. Deleting a library never
  removes titles from the server.
- Libraries show as cards with their first few covers, and a library's titles as a poster
  grid.
- **Add titles** opens one search box for both: titles **On the server** show first as you
  type, then titles **Not on the server** found on TMDB, MangaDex, Google Books and Open
  Library. Each says **Add** or **Added**; tap again to take it back out. Titles from outside
  make a library a **watchlist** for things the server doesn't have: they're grey with a
  dashed outline and **Not on the server**, and turn into normal posters (linking to their
  page) once the server has them.
- A library with more than a few titles has **Find in this library**. **Select** lets you tick
  several titles (or **Select all**) and **Remove** them at once. Nothing is deleted from the
  server.
- Admins and editors also get **Watched it** (or **Read it**, **Listened to it**) on titles
  that aren't on the server, in the search and on the library's posters. That adds the title
  as one you've watched or read; see [Titles you've watched or read elsewhere](libraries.md#titles-youve-watched-or-read-elsewhere).
- **Add to library…** in a title's menu, or **Add to library** on its page, lists
  every library the title can go in, ticked where it already is. Tap one to add or remove
  the title, or make a new library right there.
- A film missing from a collection has a **Library** button next to **Request**, which works
  the same way.
- Move titles earlier or later with the arrows on each poster.
- A searched title you don't have can be **requested** straight from the library.
- **Group by → My libraries** groups what you're browsing by the same libraries the side
  bar lists, with anything in none of the ones you fill yourself under "Not in a library".
- The page's address is `/lists` (`/libraries` and the old `/read-lists` lead there too). A
  library opens at `/lists?list=<id>`.
- The side bar, Home and the Libraries page follow a change made anywhere else straight away.

### Collections from Plinthio

Plinthio comes with collections of its own: **Christmas**, **Halloween**, **Thanksgiving**,
**Valentine's Day** and **Summer nights**, plus **Family movie night** and **Best Picture
winners** all year. Each is a hand-picked list of films and shows, whether the server has
them or not.

- **On Home in season.** Christmas shows as a row on Home from 15 November to 31 December,
  Halloween through October, and so on. Settings → Home & browsing → **Home rows** can move or
  hide the row (**Collections from Plinthio**). On the Movies or Shows tab, the row only shows
  that kind.
- **All of them** are at the top of the Libraries page and at `/collections`, with when each
  is on Home. Open one to see it whole, filtered to **On the server** or **Suggestions**.
- **Titles on the server** come first and open their page, with a tick once you've watched
  them. A film the server keeps as history shows **Offloaded**.
- **Suggestions** are the titles the server doesn't have: grey, with **Request** and
  **Library**, like a film missing from a collection.
- **Save as library** makes your own copy, to reorder and trim.
- Kids Mode accounts and accounts with a content limit only see titles already on the server,
  never suggestions.
- The titles come from TMDB, so the server needs a TMDB key. They're looked up once and kept
  for a month.

Admins choose in **Admin → Features → Collections from Plinthio**: the whole feature, whether
suggestions show, and each collection on or off.

New collections are welcome as pull requests: a list in
`backend/src/config/featuredCollections.js` and its name in every language.

### Smart libraries

A smart library fills itself from rules: type, progress, author, narrator, series, genre,
publisher, language, format, media folder, your rating, length, pages, release year, when it
was added or last opened, whether it has a linked edition, and whether it's in another of
your libraries. Match all of the rules or any of them, sort (including shuffle), cap the
number of titles, and keep one title per series (the next one to read). The editor shows
what matches as you type, and a smart library made for one kind of media starts with that
kind as its first rule. A smart library updates by itself as titles arrive and your progress
changes, can be on Home, and can choose what a Kobo receives. Open it and use **Edit rules**
to change them.

## Requests

Anyone can ask for a title the server doesn't have, from search results, a library, or a
collection's missing films.

- There's **one open request per title** across all users. Asking for something already
  requested says so (P503), or says it's been added (P504), rather than making a duplicate.
- **Editors and admins** get a review queue with three answers, and a note the requester
  sees:
  - **Approve:** yes, we'll get it. The request shows as **Approved** until the title is in
    the library. With a Seerr server connected, the button reads **Approve · Send to Seerr**
    on a movie or show, and pressing it asks Seerr for the title.
  - **Mark as added:** it's already in the library, so the request is done. Nothing is sent
    anywhere. A library scan does this for you when the title arrives (see below).
  - **Reject.**
- Requesters can withdraw a request while it's pending.
- The user menu shows how many requests are waiting for review.

### Requests that handle themselves

Two steps need no one to press anything.

**Accepting.** In **Admin → Features → Requests**, choose who has their requests accepted as
they make them:

- **Nobody** (the default): every request waits in the review queue.
- **Admins and editors:** their own requests are accepted on the spot.
- **Everyone:** every request is accepted on the spot. An account with Kids Mode or an age
  rating limit still waits for a reviewer.

A request accepted this way shows **Accepted automatically** in the review queue, and a movie
or show goes on to Seerr just as if a reviewer had pressed **Approve** (see
below). If the title is already in the library, the request is marked as added instead and
nothing is sent.

**Marking it added.** After every library scan, Plinthio checks open requests against the
library and marks a request **Added** once its title is there. This is always on.

- A movie or show is found by its TMDB id where the library knows it, otherwise by name. A
  movie's year must also match to within a year, so a remake doesn't count for the original.
- Books, manga and audiobooks are found by name.
- A request still waiting for review is marked too: the title is here, so there's nothing
  left to decide.
- Each request is only marked this way once. If a reviewer moves it back, later scans leave
  it alone.
- How soon it happens depends on when the library is next scanned (Admin → Libraries).

### Sending accepted requests to Seerr

If you run a [Seerr](https://github.com/seerr-team/seerr) server, Plinthio can pass accepted
requests on to it, so nobody has to add the title there by hand. Plinthio only tells Seerr
that the title was approved. It never searches for or downloads anything itself. Seerr is a
separate project with its own maintainers; Plinthio isn't affiliated with it.

**Set it up** in **Admin → Features → Requests**: the Seerr address (for example
`http://seerr:5055`) and its API key, found in Seerr's general settings. Plinthio checks
both before saving. The key is stored on the server and never shown again.

- **When it sends:** when an admin or editor presses **Approve · Send to Seerr**, or when a
  request is approved automatically. **Reject** and **Mark as added** (it's already in the
  library) send nothing.
- **What it sends:** the title's TMDB id. A show is requested with all its seasons. The
  request is made by the account the API key belongs to, so with the Seerr owner's key it
  is approved there straight away.
- **What stays in Plinthio:** books, manga and audiobooks, and any title found somewhere
  other than TMDB (TVmaze, AniList). They're handled in the review queue as before.
- **In the review queue:** each request shows **Sent to Seerr**, **Already in Seerr**, or why
  it couldn't be sent, with **Send again**. A failure never undoes the accept. Requests
  accepted before Seerr was set up get a **Send to Seerr** button.
- **The address** must be one the Plinthio server itself can reach. Inside Docker,
  `localhost` is the Plinthio container, so use the Seerr container's name on a shared
  network, or the machine's own address.
- Once the title arrives and the library is scanned, the request is marked **Added** by
  itself (see [Requests that handle themselves](#requests-that-handle-themselves)).

## Ratings

- **Your stars:** give any title 1–5 stars from its page. On a series page you rate one
  volume or episode at a time, chosen in the header. Your rating shows as a badge on cards.
- **Community:** the average of everyone on the server.
- **World:** TMDB's score for movies, shows and anime (needs a TMDB key). It's refreshed
  from time to time, not on every view.

Admins choose which of the three are shown in **Admin → Features → Ratings**. A
switched-off rating isn't sent by the API either, not just hidden.

## Recap and stats

Plinthio keeps a play history so you can see how much you've watched, listened to and read:
hours watched (movies, shows, anime), hours listened (audiobooks), reading time and pages
(books, manga, comics), and how many titles you finished, including a title finished again.

- **Recap** (account menu → **Your Recap**, or `/recap`) tells a year (or all time) as
  full-screen cards: total time, what you watched, listened to and read most, your top
  genres, your biggest month and day, your longest streak, what you finished more than once,
  and the whole server's total. Cards move on by themselves; press and hold (or the pause
  button, or Space) to stop, tap the left side to go back, or use the arrow keys. With
  reduced motion turned on in your system, cards wait for you and nothing animates.
- **Stats** (account menu → **Stats**, or `/stats`; also Settings → Stats, and You in the
  side bar) is a dashboard of the same figures for any day, month, year, date range or all
  time. Quick picks (Today, Last 7 days, Last 30 days, This month, This year, All time) and
  the arrows beside the date step through periods; clicking a bar or a day in a chart opens
  that month or day. The period stays in the address, so a reload or a shared link keeps it.
- **Customize** (on the Stats bar) shows, hides and reorders the modules: overview, time by
  day or month, every day, by type, highlights (streaks, biggest day, first play), time of
  day, day of the week, the top lists, titles played again, everything played, the whole
  server and the comparison. The eye on a module hides it too. The layout is saved to your
  account, so it's the same on every device; Admin → Stats keeps its own.
- **Admin → Stats** shows the whole server and every account's totals; pick a person to see
  their stats.
- **Everything played** (under the charts in both) lists every title in the period with its
  time, pages, finishes, days played and last played. Sort by any column, search, filter by
  type, or group by series, author, genre or type (and, for admins, by person). **Download
  CSV** saves the whole list for a spreadsheet.

### What counts

Every way of saving progress feeds it: the app's own players and readers, the TV app,
KOReader sync and Mihon. Only playing forward counts: a seek, a skip ahead or a jump to a page
far ahead isn't time spent. Audiobook time is divided by the speed you listen at, so it's
your time, not the book's. Reading time is the time between page turns, up to five minutes
each, so a reader left open doesn't count as hours. KOReader and Mihon don't send reading
time, so it's estimated from pages. **Mark as finished** and **mark read** buttons don't add
time, and only count as a finish when the title was at least half done. Play saved while
offline (downloads) counts when the connection returns, at the time it was played.

History starts when you update to the version with Recap. On that first start Plinthio
estimates the past from saved progress and older viewing sessions; those figures are marked
as estimated. A title finished before then without any viewing session (for example one
marked read) counts as finished, with no time.

### Who sees what

- Your own stats are yours. Other accounts never see your titles.
- Everyone sees **the whole server's** totals (hours, pages, finishes and how many people
  played something), with no names and no titles.
- **Compare with others** (Settings → Stats, off by default) shows your totals (hours and
  pages, never titles) to the others who turned it on, and theirs to you.
- Admins see every account's stats.

