# Accounts and access

## Roles

Roles are enforced by the server on every request, not only hidden in the app.

| | Viewer | Editor | Admin |
| --- | :-: | :-: | :-: |
| Read, watch, listen; progress, bookmarks, ratings, your own libraries | ✓ | ✓ | ✓ |
| Request titles; join watch parties (and start one, when parties are on) | ✓ | ✓ | ✓ |
| Hide titles, whole media folders and kids content from their own view | ✓ | ✓ | ✓ |
| Be limited to some media folders or titles by an admin | ✓ | | |
| API keys and reading apps for themselves | ✓ | ✓ | ✓ |
| Edit metadata, upload covers, series settings (name, reading direction, age rating) | | ✓ | ✓ |
| Add series and titles to Kids Mode (the **Kids** button on title pages) | | ✓ | ✓ |
| Review the request queue | | ✓ | ✓ |
| Set intro/credits markers (API) | | ✓ | ✓ |
| The Admin panel: media folders, scans, health, users, logs, stats, activity, server settings, backups | | | ✓ |
| Hide a title from everyone (API) | | | ✓ |

The first account, made in the setup wizard, is an admin. Admins add everyone else in
**Admin → Users**. There's no self sign-up.

Usernames are 1–64 characters: letters and numbers from any language, spaces, and `. _ @ -`.
They must start with a letter or number. Passwords are at least 8 characters.

## Content limits (parental controls)

In **Admin → Users → Edit**, give an account a limit: **Everyone**, **Teen** or **Mature**.
A fourth rating, **Explicit**, is above them all. You can also choose whether the account
sees **unrated** titles.

- A title's rating is its own, if it has one, otherwise its series' rating (set in the
  series settings, or read from `ComicInfo.xml`'s `AgeRating`).
- The limit applies everywhere: Home, search, Continue, libraries, direct links, file and
  page URLs, watch parties, OPDS, Mihon and KOReader.
- **Admin → Health → Unrated** lists titles with no rating, which matters when accounts
  hide unrated titles.
- An editor account can't have a limit (editors set age ratings, so it could lift its own).
  Make it a viewer first, or remove the limit before making it an editor.

## What each account can see

In **Admin → Users → Edit → What they can see**, an admin chooses what a viewer account can
find, play and read. Each media folder gets one of:

- **Everything** (the default),
- **All but chosen titles**: everything except the series, shows and titles you pick,
- **Only chosen titles**: just the series, shows and titles you pick, or
- **Nothing**.

Picking a series or show takes all of it, including episodes and volumes added later; **Pick
titles** next to it chooses single ones instead. A film's trailers and extras go with the film.
**Media folders added later** sets what happens with a folder that doesn't exist yet: show
everything in it, or keep it hidden until you choose. **Give everything back** removes the limit.

For example, with 100 films in Movies: give account A **Only chosen titles** with films 1–25 and account
B **All but chosen titles** with films 1–25. B can then hide films 80–100 itself (see below) and bring them
back whenever it likes, but it can never reach films 1–25.

Rules:

- Like a content limit, it applies everywhere: Home, search, Continue, libraries, direct links,
  file and page URLs, watch parties, OPDS, Kobo, Mihon and KOReader. A media folder with nothing
  the account can see isn't named to it at all.
- Only viewer accounts can be limited. Admins and editors see everything (editors change series
  names and ratings, so a limited one could widen its own access), and you can't limit your own
  account. An account with a limit can't be made an editor until it's given everything back.
- It works together with a content limit and Kids Mode: a title has to pass all of them.
- Renaming or merging a series keeps it chosen.

## Kids Mode

A **Kids account** sees only what an admin or editor has made kids-safe. Everything else
disappears, as if it weren't on the server.

1. Make titles kids-safe, either:
   - a whole media folder: switch it on in **Admin → Kids Mode**, or
   - a series or single title: **Kids** on its page (editors and admins). A series is added
     whole, including volumes or episodes added later.

   **Admin → Kids Mode** also lists the series and titles added one by one, with
   a remove button.
2. Turn on **Kids account** in **Admin → Users** (tap the account) for the child's account.

Rules:

- Admin and editor accounts can't be kids accounts (an editor could add titles to Kids Mode
  for itself), and you can't make your own account one.
- A kids account sees only the media folders it can see something in, can't search for
  titles that aren't on the server (requests, libraries), and gets no answer about series it
  can't see. The same goes for media folders and series wholly above an account's content
  limit.
- A content limit still applies on top, so a Teen-rated series added to Kids Mode is still
  hidden from a kids account limited to Everyone.
- Like content limits, it applies everywhere: Home, search, direct links, files, watch
  parties (a kids account can't join, or be moved to, something outside it) and the reading
  apps.

## Hiding titles and media folders

- **Anyone** can hide a title from their own view: the ⋯ menu on its card → Hide.
  **Settings → Hidden** brings it back.
- **Anyone** can hide a whole series, or everything by one author: the ⋯ menu on a card →
  **Hide Series** or **Hide Author**, or the same buttons on a title or series page. For TV it's
  **Hide Show** / **Hide Creator**, for anime **Hide Anime** / **Hide Studio**, and for movies
  **Hide Collection** / **Hide Director**. It covers
  every media folder (a series hidden in Books is hidden in Audiobooks too) and titles added later.
  Names match whatever the capitalisation. An author is matched by the author field exactly,
  so a book credited to two people together isn't hidden by hiding one of them.
  **Settings → Hidden** lists them with how many titles each hides, and brings them back.
- **Anyone** can hide whole media folders from themselves in **Settings → Hidden**: one
  switch per media folder. Someone who only wants films switches off everything but Movies; someone
  else keeps Movies and Shows. It changes only their own account.
- The same page has a **Kids content** switch, which hides kids-safe media folders and every
  series or title added to Kids Mode, wherever it lives. A kids account ignores it, since
  kids content is all it sees.
- **An admin** can hide a title from everyone. There's no button for this yet; use the API:
  `POST /api/items/<id>/hide` with `{"global": true}`, and undo it with
  `POST /api/items/<id>/unhide` with `{"global": true}`.

A hidden title, series or author, or anything in a hidden media folder, is also left out of search, Continue, libraries
and the reading apps, and refused when opened by direct link.

Hiding is a personal choice, not a restriction: the person can switch a media folder back on
whenever they like. To keep content from someone, use [What each account can see](#what-each-account-can-see),
a content limit or Kids Mode.

## Expiring accounts

For a guest, set an expiry when creating the account (1 day up to 1 year) or later with
**Extend**. An expired account can't sign in or use its API keys (P103) until an admin
extends it.

## Signing in and sessions

- A sign-in lasts 7 days (`JWT_EXPIRES_IN`) and is renewed each time the app opens, so
  regular use never signs you out, while a token on a lost device stops working within the
  week.
- **Changing your password**, or **Settings → Security → Sign out of all devices**, ends
  every other session immediately. Sign out of all devices also deletes the account's API
  keys, so reading apps have to be connected again with a new key. Changing the password
  keeps them unless you choose to revoke them at the same time. Both need a signed-in
  session; an API key can't do either.
- **A TV can be signed in with a code instead of a password.** The Plinthio app on a TV
  shows an eight-character code and the address of a page (`/link`, also under
  **Settings → Apps & API keys → Sign in on a TV**). Open it on a phone or computer where
  you're already signed in, enter the code, check the device it names, and approve. The TV
  is then signed in as you, with a session like any other: it lasts and is renewed the same
  way, and signing out of all devices ends it. A code works once and for ten minutes, and
  only a signed-in session can approve one, never an API key. The page says whether the
  device is on your home network; only approve a code you can see on your own screen. A TV
  outside the home is held to the same rules as signing in from there.
- Failed sign-in attempts are rate limited: 10 per 15 minutes per address (see
  `TRUST_PROXY` in [Configuration](configuration.md)). Successful ones don't count, so a
  household behind one address never locks itself out.
- Wrong two-factor codes are also counted per account: ten in 15 minutes hold code entry for
  that account for 15 minutes, longer each time it happens again. Home and away are counted
  separately, so someone outside can't keep you from signing in at home.
- Where Plinthio asks for your password again (changing it, making an API key, turning
  two-factor on or off), ten wrong answers in 15 minutes hold those back for a while (P108).
  Wrong two-factor codes there (turning two-factor on or off, new backup codes) are counted
  on their own and only a right code clears them, so a right password doesn't reset them.
  Signing in isn't affected.
- From outside the home network, every refused sign-in gets the same answer, whether the
  password was wrong or the account is home-only, expired, or has no two-factor where that's
  required: "Wrong username or password. Away from home, an account may also need two-factor
  or be limited to the home network; ask the server's admin." (still code P107, so the apps
  treat it as before). Guessing can't confirm a password that way. At home each keeps its own
  message.
- The real reason is kept in the sign-in history: **Admin → Activity** shows it next to each
  failed sign-in (Wrong password, Unknown username, Account expired, Home network only, Needs
  two-factor away from home, Wrong two-factor code), as do Admin → Network's recent outside
  sign-ins and Admin → Logs. Each person sees their own in **Settings → Sign-ins & history**.
  The sign-in page never shows it.
- A username that matches no account is recorded in the sign-in history and logs as its
  first two characters and its length only: it's often a password typed into the wrong box.
- Image, audio and video URLs carry a separate **media token**. It's valid for 24 hours,
  only opens media, and is never the sign-in token itself, so a copied media link can't be
  used to drive the account.
- **Admin → Activity** shows each person's sign-in history and what they've been reading and
  watching.

## Your devices

Every sign-in counts as a device of its own: a browser, the phone app, a TV signed in with a
code. **Settings → Devices** lists the ones still signed in to your account, with what each
one is (for example "Safari on iPhone" or "Plinthio for Google TV"), whether it was last used
at home, over Tailscale or from outside, its address, and when it was last used. The one
you're using is marked.

- **Give a device a name** so it's easy to recognise later ("Kitchen iPad"). A TV signed in
  with a code starts with the name it gave itself.
- **Sign out a device** you no longer use or don't recognise. It's signed out at once, on its
  very next request, and has to sign in again. Signing out the device you're on works too.
- **Sign out other devices** keeps only the one you're using. Unlike **Sign out of all
  devices**, it leaves your API keys alone.
- A device that hasn't been used for longer than a sign-in lasts (7 days by default) drops
  off the list on its own.
- Apps that were signed in before devices were listed keep working, and show up the next time
  they open.

To sign in a TV or another device with the code it shows, choose **Link a device** in the
account menu (or open `/link` on your server) and type the code.

Admins can see anyone's devices under **Admin → Users**, and sign one out for them, for
example when a phone is lost or a TV has been given away. Signing someone else's device out
is recorded in Admin → Logs. API keys aren't devices: they're listed and removed under
**Settings → Apps & API keys**.

## Two-factor sign-in

Optional, for anyone. With it on, signing in asks for a 6-digit code from an authenticator
app as well as the password: Google Authenticator, Microsoft Authenticator, 1Password,
Bitwarden, Aegis, or any other app that does "TOTP".

- **Turning it on:** Settings → Security → Two-factor sign-in (it's also offered at the end
  of onboarding and the setup wizard). Enter your password, scan the QR code or copy the key
  into the app, then type the code it shows to confirm. Confirm within 15 minutes, or start
  again.
- **Backup codes:** ten one-time codes for a lost phone, shown once when you turn it on.
  Download or copy them somewhere safe. Each one signs you in instead of a code, once. Make
  new ones any time (Settings → Security → New backup codes).
- **Signing in:** username and password, then the code. Six digits typed (or filled in by
  the phone) and it goes. "Lost your phone?" switches to a backup code.
- **Turning it off**, or making new backup codes, needs your password and a current code
  (or a backup code). API keys can't change it.
- **Locked out?** An admin can reset it: Admin → Users → the account → Two-factor → Reset.
  That signs the account out everywhere; its owner then signs in with just the password and
  can set two-factor up again. Resetting a password or two-factor there needs a signed-in
  admin (not an API key) and works only on someone else's account: your own changes in
  Settings → Security, which asks for your password and a code.
- A code works once, even within its 30 seconds, and a phone clock a little off still works.
  The secret is stored encrypted with a key derived from the server's JWT secret
  (`/config/jwt.secret`), so changing that secret means everyone sets two-factor up again.
- Admins can require it for sign-ins from outside the home network (Admin → Network, see
  below). It's never required at home.

## Away from home

Whether an account can be used outside the home network. See
[Using Plinthio away from home](remote-access.md) for the whole picture.

- **Admin → Network → Allow access from outside the home network** is the server-wide
  switch. Off, only home devices and Tailscale can sign in or use anything. New servers
  choose it in the setup wizard.
- **Admin → Users → Edit → Can use Plinthio away from home**, per account (on by default).
  Off, that account only works at home, including its sessions, its reading apps and its API
  keys. Admins can't switch it off for themselves while away.
- **Admin → Network → Require two-factor away from home**: accounts without two-factor can
  then only sign in at home, where they can set it up. A session started at home on such an
  account stops working away from home too (P112). API keys aren't affected. From outside,
  such an account is only told the username or password is wrong (see above), so while it's
  on, Admin → Network lists the accounts it turns away and Admin → Users marks each one
  **Refused away from home**. Tell those people to sign in at home and turn on two-factor in
  Settings → Security. An account like that is also asked to, as a skippable step of its
  first-run welcome.
- Admin → Users shows who has two-factor, who's home-only, and where each person last signed
  in from (home, Tailscale or outside). Admin → Network lists recent sign-ins from outside,
  with the reason for any that failed.

## API keys

Made in **Settings → Apps & API keys**. A key acts as its owner, with their role and limits.

- Making a key asks for your password: a key outlives the session it was made in and isn't
  asked for two-factor, so a browser left signed in isn't enough to make one. Each key made
  or revoked is noted in Admin → Logs (who and the key's name, never the key).
- A key can't change the password, make or list keys, change two-factor, or sign the
  account out everywhere.
- Shown once, when made. The server stores only a SHA-256 hash of the key, plus a SHA-256
  hash of its MD5 for KOReader (which sends the MD5), so a leaked database can't be turned
  back into working keys or replayed to KOReader sync. Backups and snapshots made by
  versions up to 1.10 still hold the plain MD5, so if one of those may have been read by
  someone else, delete and re-make the KOReader key.
- Used as `X-API-Key: <key>`, or as the **password** with your username in HTTP Basic sign-in.
  Basic sign-in is how OPDS readers and Mihon connect, so no app ever holds your real
  password.
- Make one key per app. Deleting a key signs that app out, including Mihon's tracker
  session.
- Keys made before 1.0.0 have no MD5 and don't work for KOReader. Make a new one.

See [Reading apps](sync-apps.md) and [API](api.md).

## Security at a glance

Plinthio is built for your home and the people you invite. It hasn't had an independent
security audit for hosting strangers or running on the open internet.

- **Passwords:** bcrypt (cost 10), at least 8 characters.
- **Two-factor sign-in:** optional authenticator codes (TOTP) with single-use backup codes.
  Admins can require it for sign-ins from outside the home network.
- **Away from home:** new servers are home-only. Admins choose whether the server can be used
  from outside, and who may. This is checked on every request, reading apps included.
- **Sessions:** JWTs signed with a secret made on first start (`/config/jwt.secret`), valid
  for 7 days and renewed on use. Changing your password or **Sign out of all devices** ends
  every session at once.
- **Media links** carry a separate 24-hour token that only works for media, never your session.
- **API keys** are shown once and stored as SHA-256 (KOReader sends an MD5 of the key; only a
  hash of that is kept). Making one needs your password, and a key can't change the password,
  two-factor or other keys.
- **Roles, content limits and Kids Mode** apply to every request, including direct file and
  page links, watch parties and the sync APIs.
- **File paths** are checked to be inside their media folder before anything is served.
- **Rate limits:** 10 failed sign-ins per 15 minutes per address, 10 wrong two-factor codes per
  15 minutes per account, 600 API requests and 1200 media requests a minute, 6 backups per 15
  minutes.
- **Headers:** Helmet with a Content-Security-Policy (`CSP=report-only` or `off` to diagnose).
- **Other websites** can't call the API unless `CORS_ORIGIN` names them.
- **Cookies:** none for the web app. Mihon's tracker uses one cookie, honoured only on
  `/api/v1` and `/api/v2`, SameSite=Lax, ended by deleting its API key.
- **Logs** strip `?token=` from addresses.
- **Proxies:** `TRUST_PROXY` is off unless you set it. Requests forwarded by a proxy it doesn't
  cover count as coming from outside. The Tailscale and public-address add-ons set it to
  exactly their own address.
- **HTTPS:** the Tailscale add-on (private `https://….ts.net` address), the public-address
  add-on (Caddy and Let's Encrypt), or Plinthio's own certificate on port 8443 with a local
  certificate authority limited to private addresses and local names. See
  [Remote access](remote-access.md).
- **Outside requests:** only metadata lookups you start (MangaDex, Google Books, Open Library,
  TMDB), an anonymous release check twice a day (`UPDATE_CHECK=false` turns it off) and, if an
  admin turns Live TV on, the channel lists, guides, streams and logos they add. No telemetry.
