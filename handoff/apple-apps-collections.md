# Apple apps: Collections, library search and titles watched elsewhere

What the iPhone, iPad, Mac and Apple TV app needs for the server changes on branch
`feat/collections-lists` (PR #125). Nothing here is required: the current app keeps working
against the new server. Each part below is what it takes to show the new features in the app.

The web app has all of it, so it is the reference for how each part should look and behave
(`frontend/src/components/featured/`, `frontend/src/components/libraries/`,
`frontend/src/views/FeaturedView.vue`, `frontend/src/views/ListsView.vue`).

All routes are under `/api` with the usual `Authorization: Bearer <token>`.

## What already works with no app update

- **Saved collections.** `POST /featured/:id/save` makes an ordinary library, so the app lists it
  like any other.
- **Titles added as watched or read.** They are ordinary offloaded titles (`offloaded_at` set,
  no file), finished for the person who added them. The app shows them however it shows
  offloaded titles today.
- **Posters of offloaded titles.** `GET /media/cover/:id` used to answer 404 for an offloaded
  title; it now serves the poster. Video, audio, book files and streams of offloaded titles are
  still refused.

## Check this first: library entries can now match offloaded titles

`GET /collections/:id` gives each outside entry (a title in a library that isn't on the server)
a `library_item` when the server has that title. That match now includes titles kept as history,
and `library_item` has a new field:

```json
"library_item": { "id": "…", "title": "Elf", "offloaded": true }
```

If the app treats any `library_item` as playable, it will offer Play on these, and the server
will refuse the stream. Treat `offloaded: true` like an offloaded title: show it greyed out with
an "Offloaded" label and open its title page, but don't offer Play. A copy on the server always
wins over one kept as history, so `offloaded: false` still means it plays.

## 1. Collections from Plinthio

Hand-picked films and shows (Christmas, Halloween, Thanksgiving, Valentine's Day, Summer nights in
their season; Family movie night and Best Picture winners all year). Titles on the server come
first and play; the rest are suggestions to request or add to a library.

### Routes

| Route | Who | What |
| --- | --- | --- |
| `GET /featured` | any account | Every collection that's on, in-season ones first, each with its first four entries: `{ enabled, collections: [Collection] }`. `enabled: false` when an admin turned the feature off |
| `GET /featured/home?limit=20` | any account | The collections in season, for a Home row each: `{ collections: [Collection] }`. `limit` caps entries (1–60, default 20). Empty out of season |
| `GET /featured/:id` | any account | One whole collection: `{ collection: Collection }`. 404 if unknown or switched off |
| `POST /featured/:id/save` `{ "name": "Christmas" }` | any account | Copies it into a new library of theirs. 201 `{ collection }` (the new library row) |
| `GET/PUT /featured/settings` | admin | The switches (`enabled`, `suggestions`, `off: [ids]`). The app can leave this to the web |

### Collection

```json
{
  "id": "christmas",
  "icon": "gift",
  "seasonal": true,
  "inSeason": true,
  "season": { "start": "2026-11-15", "end": "2026-12-31" },
  "ownedCount": 12,
  "suggestionCount": 28,
  "entries": [Entry]
}
```

- `id` is stable: `christmas`, `halloween`, `thanksgiving`, `valentines`, `summer`, `family`,
  `best-picture`. More may come; show an unknown id with a fallback icon.
- The name isn't in the response. Use the id to look up the app's own translated name; the web
  names are in `frontend/src/locales/<lang>/featured.json` under `names`.
- `icon` names a Lucide icon (`gift`, `ghost`, `utensils`, `heart`, `sun`, `popcorn`, `award`). Map to
  SF Symbols, falling back to a sparkle.
- `season` is null for the all-year ones. Out of season it is the next run, for "Back on 15 Nov".

### Entry

```json
{
  "position": 3,
  "kind": "movie",
  "tmdbId": 10719,
  "title": "Elf",
  "releaseDate": "2003-10-09",
  "overview": "…",
  "posterUrl": "https://image.tmdb.org/t/p/w342/…",
  "item": null,
  "requestStatus": "pending"
}
```

- `kind` is `movie` or `show`.
- **On the server:** `item` is set and has `id`, `title`, `series`, `library_id`,
  `media_type`, `cover_path`, `updated_at`, `offloaded_at` and `is_finished`. Open the title (a
  show opens its series) and use the server's poster. If `offloaded_at` is set, show it the same
  way as an offloaded title.
- **Suggestion:** `item` is null and `requestStatus` is the newest request's status for that title
  (the same values the Requests page already handles), or null if nobody asked. Show `posterUrl` greyed out, like
  a film missing from a collection, with:
  - **Request**, which goes through the same request flow as other outside titles: `source: "tmdb"`,
    `externalId: tmdbId`, `mediaType: kind === "show" ? "show" : "movie"`.
  - **Add to library**, using the existing `POST /collections/:id/external`.
- Kids Mode and accounts with an age limit get no suggestions, only titles on the server. The
  server already does this; the app has nothing to check.
- A collection with no entries for this person is left out of `GET /featured`.

### Where it shows in the web app

- **Home:** one row per in-season collection, from `/featured/home`. People can move or hide it with
  the other Home rows. The row id is `featured` in `preferences.homeRows.order` and
  `preferences.homeRows.hidden`. If the app reads `homeRows`, it should skip ids it doesn't know.
- **Libraries:** a strip of collection cards at the top, from `/featured`, with "See all".
- **Collection page:** `/featured/:id`, with Save as library.

## 2. Adding to and removing from libraries

The server didn't change here; the web app just got easier to use. All of this uses existing routes:

- **One search box** shows titles on the server (`GET /items?search=`) and outside titles below
  them (the metadata search the app already uses). Each result has **Add** / **Added**, and
  tapping again removes it:
  - Server titles: `POST /collections/:id/items` `{ itemId }` / `DELETE /collections/:id/items/:itemId`.
  - Outside titles: `POST /collections/:id/external` / `DELETE /collections/:id/external/:entryId`.
  - `GET /collections/for-external?source=&externalId=&mediaType=` gives `in_collection` and
    `entry_id`, so a result can show Added.
- **Find in this library** filters the open library on the device.
- **Select** removes several titles, using the same DELETE calls one after another.

## 3. Titles watched or read elsewhere

Admins and editors can add a film, show or book the server doesn't have, as history. It becomes an
offloaded title with no file, marked finished for them. No play history is written, so Stats and
Recap don't count it. A show gets one row per aired episode (from TMDB, without specials). If the
real file is added later, the scan takes the row over and keeps the history.

| Route | Who | What |
| --- | --- | --- |
| `GET /tracked/kinds` | editor | `{ kinds: [{ mediaType, ready }] }`. `ready` is false when the server has no media folder of that kind; grey that kind out |
| `POST /tracked` | editor | Adds it. 201 `{ created: true, count, item }`, or 200 `{ created: false, … }` when the server already had the title (it is only marked finished). 409 when there's no media folder of its kind, or no TMDB key for a show |

Body:

```json
{
  "mediaType": "movie",
  "source": "tmdb",
  "externalId": "10719",
  "title": "Elf",
  "releaseDate": "2003-10-09",
  "overview": "…",
  "coverUrl": "https://image.tmdb.org/t/p/w342/…",
  "listId": "optional library id",
  "replaceEntryId": "optional outside entry id in that library"
}
```

- Fill it from an outside search result, the same way as `POST /collections/:id/external`.
  `author` is for books.
- `listId` also puts it in one of the person's libraries.
- `replaceEntryId` swaps that library's outside entry for the new title, in the same place.
  This is how the web app's **Watched it** / **Read it** button works on an entry not on the
  server.
- Wording in the web app: "Watched it" for films and shows, "Read it" for books, and "Add watched
  or read" for the button on Libraries.
- Only show these to admins and editors; anyone else gets 403.

## Not changed

Sign-in, playback, progress sync, requests, `/api/hidden` and the existing library routes behave
as before. Every response change is additive.
