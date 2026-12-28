# Movies and shows

## Title pages

- **Movies** get a single page: poster, year · runtime · rating, tagline, overview, genres,
  director, writers and studios, a **Cast & Crew** row, Media Info (resolution, codecs,
  audio and subtitle tracks, size), and an **Extras** row when it has any.
- **Shows and anime** list their episodes **by season**, each with a still from the episode
  and its synopsis. You can mark a season watched. Specials come last, and **Start
  Watching** begins at S1 E1, not a special. The season you're up to opens first.
- **Collections** (Shrek, Star Wars…) list their films in release order. With **Movie
  Collections** on, films the server doesn't have are shown greyed out with a **Request**
  button, or "Coming 2027" for one not yet out. A film in a collection opens its own page,
  with a "More in …" row and a link back to the collection.

Cast, crew, studios, tagline, facts, the **backdrop** and the title's **logo** come from TMDB
(needs a key), fetched when a page first opens and cached for 30 days. The backdrop runs
across the top of the page with the logo over it. On a wide screen at full page width, the
poster rises into the backdrop and everything else lines up in one column beside it.

## How playback works

Plinthio always tries the cheapest way first. It asks the browser what it can decode,
including HEVC/H.265, which Chrome, Edge and Safari can play.

| Mode | When | Server cost |
| --- | --- | --- |
| **Direct play** | The browser can play the file as it is (for example H.264/HEVC + AAC in MP4, or WebM) | None: the file is streamed with byte ranges |
| **Direct stream (remux)** | The video is fine but the container (MKV) or audio (AC3, EAC3, DTS, TrueHD) isn't | Tiny. The video is copied untouched, the audio is converted only if the device can't play it, and it's delivered as HLS |
| **Transcode** | The video itself can't be decoded (10-bit H.264, say), or a picture subtitle is drawn in | Real work. The GPU does it when one is available |

- **Seeking** works anywhere, at once, in every mode. A conversion is listed whole from the
  start, and jumping past what has been converted starts converting again from there, so
  you don't wait for it to catch up. Parts already converted are reused, whoever watched them.
- **Transcode quality:** a ladder of 1080p, 720p and 480p, never taller than the source.
  With a hardware encoder (NVENC, Quick Sync or VA-API) 1440p and 2160p are added for 4K
  sources. The player adapts to bandwidth, or you can pin a quality in the settings menu (⚙).
- **HDR:** HDR10, HLG and Dolby Vision sources that have to be converted are tone mapped to
  SDR, so they don't come out grey and washed out. A device that plays the HDR original
  (an Apple TV or iPhone, for example) gets it untouched.
- **Surround sound:** browsers get AAC stereo, or the original when they play it. The apps say
  which audio their device plays (`?audioCodecs=aac,ac3,eac3&audioChannels=6`): Dolby Digital
  and Dolby Digital Plus are passed through untouched, and DTS or TrueHD becomes 5.1 AAC
  rather than stereo. Each audio track is judged on its own.
- **Limits:** one software transcode at a time, or two with hardware encoding, so a small
  server isn't overwhelmed.
- **Caching:** converted segments are kept on disk and reused until unused for
  `HLS_CACHE_MAX_AGE_HOURS` (24 h), within a size budget (`HLS_CACHE_MAX_GB`, 40 GB): past
  it the copies unused for longest go first. Closing the player stops its conversion.
- **Devices that aren't browsers:** the apps send the video codecs their device decodes
  (`?videoCodecs=h264,hevc`), so AV1, VP9 or VP8 is converted for an iPhone or Apple TV that
  can't play it rather than sent untouched.
- **Converted copies:** the server can do a conversion once, ahead of time, instead of every
  time someone presses play: AV1, VP9, VP8, 10-bit H.264 and older formats (MPEG-2, Xvid,
  WMV), to H.264. A device that can't play the original is sent the copy as a direct play.
  **Convert** on a title's page queues that title, and Admin → Playback a whole media folder; see
  [Converted copies](administration.md#converted-copies).
- **Fallback:** if the browser rejects a file it was expected to play, the player switches
  to transcoding by itself.
- **Errors:** a failed playback shows the real reason with a code (P3xx), not a generic
  failure. See [Error codes](error-codes.md) and [Troubleshooting](troubleshooting.md).

## Audio tracks and subtitles

- **Audio:** every track is listed by language, title and channel count, and can be switched
  mid-film, keeping your position. Useful for dual-audio anime and commentary tracks.
- **Subtitles from inside the file:** text subtitles are extracted the first time a track is
  picked, converted to WebVTT and kept, so later plays load at once.
- **Picture subtitles** (PGS from Blu-rays, VobSub from DVDs, DVB) can't become text. They're
  listed with **in picture**: choosing one has the server draw it into the video, which means
  converting it. Playback restarts at the same spot.
- **Subtitles from files next to the video:** `Movie.en.srt`, `Movie.en.forced.srt`,
  `.vtt`, `.ass` and `.ssa`. Language and "forced" are read from the name, and a new file is
  picked up without a rescan. Files over 8 MB aren't read.
- A **forced** track, used for foreign-language signs, is turned on automatically.
- Languages are shown by name ("Japanese" rather than `jpn`), in your own language.

### Subtitles by default

Subtitles can start switched on, so nobody has to open the menu each time.

- **For the server:** Admin → Playback → **Subtitles**. Off by default. When on, choose
  the language: each person's own (the language they use Plinthio in), or one for everyone.
- **For yourself:** Settings → Appearance → **Subtitles**. Follow the server's setting, or
  choose Off or On with your own language. Your choice wins over the server's.
- A video starts with the full subtitles in that language when it has them. One without
  them starts without subtitles; a subtitle file that doesn't say its language counts.
- You can always switch subtitles in the player. That changes the video you're watching,
  not the setting.

### When an anime episode isn't in your language

Before an anime episode plays in a language other than yours with no subtitles showing,
Plinthio asks how you want to watch it, and loads nothing until you answer:

- **Play with subtitles**, when the episode has them in your language.
- **Play in your language**, when the file has an audio track in it (a dub).
- **Play anyway.**

Your answer is kept on the device for the rest of that series, so you're asked once per
series, not once per episode. Nothing is asked when subtitles are already on, when the
episode is in your language, when the file doesn't say what language its audio is, or in a
watch party. "Your language" is the one you use Plinthio in (Settings → Appearance).

## The player

- **Resume:** it continues where you stopped, unless you'd reached the last 2%. **Start
  over** in the toast restarts. A title counts as watched at 98%.
- **Skip buttons:** back and forward, by amounts each person picks: 5 s, 10 s, 15 s, 30 s,
  1 min or 5 min. The defaults are back 10 s and forward 30 s. To change them, open the
  player's settings menu (⚙), or right-click a skip button. They follow you to every device.
  - On a computer they sit in the control bar.
  - On phones and tablets they're large buttons either side of the play button.
- **Speed:** 0.5× to 2× in the settings menu (⚙). The chosen speed stays when the stream
  reloads, for example after switching audio track.
- **Keys:** Space plays/pauses, ← → use your skip amounts, Esc closes.
- **Scrub previews:** on a computer, hovering the timeline shows thumbnails. They're
  generated in the background the first time a video is opened, so the first viewing may not
  have them.
- **Up next:** when the credits start (or at the end, if the episode has no credits range)
  the next episode is offered with a 10-second countdown, which you can cancel. During the
  credits it sits in the corner and the credits keep playing; pausing pauses the count.
  Reaching the credits counts the episode as watched. See
  [Skip intro and credits](#skip-intro-and-credits).
- **Casting:** Chromecast (Chrome, including Google TV) and AirPlay (Safari) buttons appear
  when a device is available. Chromecast needs Plinthio opened over HTTPS.
- On phones the browser's own controls are used, because they handle full screen,
  picture-in-picture and AirPlay best.

## Pause screens

What appears after a couple of seconds paused is chosen by an admin in **Admin → Server
Config → Pause Screen**. Moving the mouse, touching the screen or pressing a key hides it,
and it never blocks the controls. It is sized to the player, so on a TV the poster and text
fill the screen. **Hover** each style in that card to see it in the live preview.

| Style | Shows |
| --- | --- |
| **Simple** | Nothing: just the player controls |
| **Details** (default) | Poster, title (or show, episode code and name), year · runtime · rating · genres, tagline, synopsis, director or creators, the first four cast members, and time left with the time it will end |
| **Cinematic** | The picture blurs and dims behind a centred title card: tagline, cast photos with their characters, and facts TMDB keeps (director, original title and language, budget, box office and how many times its budget it made, seasons and episodes, years on air, collection, studio or network, composer, cinematographer), plus keywords |
| **Bedtime** | A dim, large clock, time left and the time it ends. For an episode, when the rest of the season would end if you kept going |

TMDB has no trivia as such; the facts above are what it does keep. Without a TMDB key the
screens use the file's own details: title, year, runtime, genres, description.

## Opening sequence

A short clip can play full-screen when someone presses Play on a movie or episode, before
the title starts. Plinthio comes with its own, off until an admin switches it on. They can
also replace it with their own clip (a logo sting, say) and limit it to movies or to shows
and anime: **Admin → Playback → Opening sequence**.

- The title loads behind the clip, so it starts as soon as the clip ends.
- Your own clip must be an **MP4 with H.264 video**, **1–10 seconds** long and **under
  20 MB**. The server checks it when uploaded. 1080p at around 8 Mbps is plenty for most
  clips; fine noise, grain or thin lines need 30–40 Mbps to stay sharp.
- It never plays when resuming partway through (Resume, Continue Watching), before an
  autoplayed next episode, a trailer or other extra, or in a watch party.
- Anyone can skip it (the Skip button, Esc, Enter or a tap). If it can't play, the title
  starts straight away.
- Your own clip is kept in the data folder (`/config/intro/intro.mp4`), so it survives
  updates. Removing it goes back to the built-in one.

## Skip intro and credits

While playback is inside an intro or credits range, viewers get a **Skip Intro** or **Skip
Credits** button. When an episode's credits start, **Up next** offers the next episode.

Where the ranges come from, for each episode:

1. **Set by an editor or admin**, in the player (below). These always win.
2. **The file's own chapters**, when they're named like an intro or credits: "Intro",
   "Opening", "OP", "Opening Credits", "Ending", "ED", "Credits", "End Credits", "Outro"
   and their usual German, French, Spanish, Italian, Dutch, Polish and Portuguese names.
   Many show and anime releases have these. Nothing needs setting up: they're read the
   first time the episode is played, and again if the file is replaced. A chapter that's
   too long (an "intro" over 5 minutes), or in the wrong half of the episode, is ignored,
   so a story chapter with a misleading name isn't skipped.

### Setting them in the player

Editors and admins: open the player's settings menu (⚙) → **Intro and credits**.

- For each of the intro and the credits, type a start and end time (`1:05` or `1:02:05`),
  or press **Now** while it plays to use the current time. The arrow jumps there to check.
- **Save** keeps them for this episode. Clearing both and saving says it has neither, so the
  chapters no longer count.
- **Use for the whole season** copies them to the season's other episodes. The intro keeps
  its times; the credits keep their distance from the end, so episodes of different lengths
  still line up. Episodes you set by hand are left as they are; copying again replaces
  earlier copies.
- **Use the file's chapters instead** removes what was set for this episode.

The panel says where the current ranges came from: set by hand, copied from another episode,
from the file's chapters, or not set yet.

The [API](api.md) does the same: `PUT /api/media/video/<itemId>/markers` with
`{"markers":[{"type":"intro","startSeconds":62,"endSeconds":152}]}`, `DELETE` to go back to
the chapters, and `POST …/markers/season` to copy to the season.

## Watch parties

Watch a movie or show with people in other places, in sync. See [Together](together.md).
