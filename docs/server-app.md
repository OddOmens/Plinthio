# Plinthio Server for macOS and Windows

Plinthio Server runs your Plinthio server on a Mac or a Windows PC, with nothing else to
install: no Docker, no command line. It is the same server as the Docker image, with
everything it needs inside the app: Node.js, ffmpeg and ffprobe for video, poppler for PDFs
and 7-Zip for `.cb7` comics. Every phone, tablet, TV and computer in your home then uses it
exactly as it would a server on Linux.

| | |
| --- | --- |
| **Mac** | Apple silicon (M1 or later), macOS 13 or later |
| **Windows** | Windows 10 or 11, 64-bit (x64) |

## Install

Download it from the [latest release](https://github.com/OddOmens/Plinthio/releases/latest), or
directly: [Mac](https://github.com/OddOmens/Plinthio/releases/latest/download/Plinthio-Server-macOS.dmg) ·
[Windows](https://github.com/OddOmens/Plinthio/releases/latest/download/Plinthio-Server-Windows-setup.exe)
(checksums in `Plinthio-Server-SHA256SUMS.txt` on the release).

- **Mac:** `Plinthio-Server-<version>-macOS.dmg`. Open it and drag **Plinthio Server** to
  **Applications**, then open it from there. If macOS says it can't check the app for
  malicious software, open **System Settings → Privacy & Security**, scroll down and choose
  **Open Anyway** (once).
- **Windows:** `Plinthio-Server-<version>-Windows-setup.exe`. Run it; it installs for your
  account only and doesn't need an administrator. If Windows shows "Windows protected your PC",
  choose **More info → Run anyway**.

## First run

1. Plinthio Server opens a small window and starts the server. When it's ready, Plinthio
   itself opens in your browser at `http://localhost:8088` with the setup wizard.
2. **Allow it on your network** when asked. On Windows that's a Windows Security prompt for
   "Node.js JavaScript Runtime": tick **Private networks** and choose **Allow**. Without it,
   other devices can't reach the server. A Mac with its firewall on asks to accept incoming
   connections.
3. In the wizard, add your media folders. They can be anywhere on the computer or on a drive
   plugged into it, for example `/Users/you/Movies` or `D:\Media\Books`. **Browse** starts in
   your home folder; on Windows, go **Up** from a drive to reach your other drives. Plinthio
   only reads these folders and never changes them.

On your other devices, use the address under **On your other devices** in the window, such
as `http://192.168.1.20:8088`: in a browser, in the installable web app, or in the
[Plinthio app](https://apps.apple.com/us/app/plinthio-media-viewer/id6821776680) for iPhone,
iPad, Mac and Apple TV.

## Day to day

Plinthio Server lives in the **menu bar** (Mac) or the **system tray** (Windows, by the clock;
it may be under the ^ arrow):

- **Open Plinthio** opens it in your browser.
- **Server settings…** opens the window: whether the server is running, its addresses,
  **Start when I log in**, the port, and buttons for the data folder, the log and a restart.
- **Quit Plinthio Server** stops the server. Closing the window doesn't: the server keeps
  running until you quit.

Turn on **Start when I log in** so the library is there whenever the computer is on. It starts
quietly in the background, without the window. Keep the computer awake while people are
watching or listening (on a Mac: **System Settings → Energy** or **Battery**; on Windows: **Settings →
System → Power**), because a sleeping computer is an offline server.

If something else on the computer already uses port 8088, the window says so: type another
port (for example 8090) and choose **Change**. Devices then use the new address.

If the server stops unexpectedly, the app starts it again by itself. After five stops in two
minutes it gives up and says so; **Show log** shows why.

## Where things are

| | Mac | Windows |
| --- | --- | --- |
| Database, covers, caches, backups | `~/Library/Application Support/Plinthio Server/data` | `%LOCALAPPDATA%\Plinthio Server\data` |
| Server log | `~/Library/Application Support/Plinthio Server/logs/server.log` | `%LOCALAPPDATA%\Plinthio Server\logs\server.log` |
| App settings (port) | `~/Library/Application Support/Plinthio Server/server-app.json` | `%LOCALAPPDATA%\Plinthio Server\server-app.json` |

The `data` folder is the same as `./config` in a Docker install. Back it up the same way, or
use **Admin → Backups**.

## Updating

When a new version is out, admins see a banner in Plinthio. Download the new installer from
the release page and install it over the old one (on a Mac, quit Plinthio Server first and
replace it in Applications). Your library and settings stay where they are, and Plinthio
backs up its database before the new version first starts, exactly as in Docker.

## Moving from Docker, or back

The data folder is interchangeable with a Docker install's `config` folder. Quit Plinthio
Server (or stop the container), copy the folder's contents across, and start the other one.
Library folders are saved as paths, so after a move open **Admin → Libraries** and point each
library at where its folder is on the new install (in Docker that's under `/media`).

## Uninstalling

- **Mac:** quit Plinthio Server, turn off **Start when I log in** first if it was on, and drag
  the app from Applications to the Bin.
- **Windows:** **Settings → Apps → Installed apps → Plinthio Server → Uninstall**.

Both leave your data folder (above) in place, in case you reinstall. Delete it to remove
everything.

## How it differs from Docker

- **Hardware transcoding** is picked automatically when it works: NVIDIA, Intel QuickSync or
  AMD on Windows, and Apple's VideoToolbox on a Mac. **Admin → Playback** shows what was found.
- **MOBI, AZW3 and FB2 books** open in the reader when [Calibre](https://calibre-ebook.com) is
  installed in its usual place; Plinthio Server finds it by itself.
- **HTTPS** (the add-ons and the built-in certificate on port 8443) isn't part of the app yet.
  At home the app is reached over plain `http://`, as most home servers are. For away from
  home, install [Tailscale](https://tailscale.com/download) on the computer and on your
  devices, and use the computer's Tailscale address with port 8088.
- **Who's at home** works properly: unlike Docker Desktop, the app sees each device's real
  address, so Admin → Network's home-only and two-factor rules apply as they do on Linux.

## Building it yourself

The app is in [`server-app/`](../server-app). On a Mac (Apple silicon) or a Windows PC, with
Node.js 24 and Rust installed:

```bash
cd frontend && npm ci && npm run build && cd ..
node server-app/scripts/prepare-bundle.mjs   # Node, the server and the tools, for this computer
cd server-app && npm ci && npx tauri build
```

The installer is then in `server-app/src-tauri/target/release/bundle/`. On a Mac, bundling
poppler uses Homebrew. `server-app/scripts/smoke-test.mjs` is the end-to-end check CI runs on
every build.
