import fs from 'fs';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { config } from './env.js';
import { ALL_MEDIA_TYPES } from './mediaTypes.js';

let dbPromise = null;

// Cache the opening promise, not the handle, so concurrent callers don't each open and migrate.
export function getDb() {
  if (!dbPromise) {
    dbPromise = openDb().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

// For shutdown: closing checkpoints the WAL into the main file.
export async function closeDb() {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  dbPromise = null;
  if (db) await db.close();
}

async function openDb() {
  const db = await open({
    filename: config.dbPath,
    driver: sqlite3.Database
  });

  // Foreign keys and WAL
  await db.run('PRAGMA foreign_keys = ON');
  await db.run('PRAGMA journal_mode = WAL');
  // Writers still block each other in WAL; a longer busy timeout keeps bulk scan writes from
  // causing SQLITE_BUSY elsewhere.
  await db.run('PRAGMA busy_timeout = 5000');

  await initSchema(db);

  return db;
}

async function initSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer', -- 'admin' | 'editor' (can edit shared metadata) | 'viewer'
      avatar TEXT,
      expires_at DATETIME,
      preferences TEXT DEFAULT '{"enabledMediaTypes":["audiobook","manga","book","show","movie","anime","podcast","music"],"defaultView":"all"}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await addColumns(db, 'users', [
    `preferences TEXT DEFAULT '{"enabledMediaTypes":["audiobook","manga","book","show","movie","anime","podcast","music"],"defaultView":"all"}'`,
    'avatar TEXT',
    'expires_at DATETIME'
  ]);

  // token_version is in every JWT and checked per request; bumping it revokes earlier tokens.
  await addColumns(db, 'users', ['token_version INTEGER DEFAULT 0']);

  // The old 'user' role maps to 'viewer' (not 'editor') so no account silently gains edit rights.
  await db.run(`UPDATE users SET role = 'viewer' WHERE role NOT IN ('admin', 'editor', 'viewer')`);

  // Quick "last seen"; the full history is in login_history.
  await addColumns(db, 'users', ['last_login_at DATETIME', 'last_login_ip TEXT']);

  // Parental controls: max age rating (NULL = none) and whether unrated content passes.
  // kids_mode: only kids-safe content (services/visibility.js).
  await addColumns(db, 'users', ['max_age_rating TEXT', 'allow_unrated INTEGER DEFAULT 1', 'kids_mode INTEGER DEFAULT 0']);

  // Every sign-in attempt. user_id is NULL for unknown usernames (still recorded, masked).
  await db.exec(`
    CREATE TABLE IF NOT EXISTS login_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      username TEXT NOT NULL,
      success INTEGER NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_login_history_user ON login_history(user_id);
    CREATE INDEX IF NOT EXISTS idx_login_history_created ON login_history(created_at DESC);
  `);

  // Two-factor sign-in (services/twoFactor.js), optional per account:
  //   totp_secret / totp_pending — secret encrypted with a JWT-secret-derived key; pending
  //     until its first code is confirmed
  //   totp_pending_at — when the pending one was made
  //   totp_enabled_at — when it was turned on (NULL = off)
  //   totp_last_step — 30-second step of the last accepted code, so codes can't be reused
  //   totp_recovery — JSON list of hashed backup codes with when each was used
  // Away from home (services/network.js):
  //   remote_access — 1 this account may use Plinthio from outside the home network
  //   last_login_network — home / tailscale / outside, for Admin → Users
  await addColumns(db, 'users', [
    'totp_secret TEXT', 'totp_pending TEXT', 'totp_enabled_at DATETIME', 'totp_last_step INTEGER',
    'totp_recovery TEXT', 'remote_access INTEGER DEFAULT 1', 'last_login_network TEXT', 'totp_pending_at TEXT'
  ]);
  // reason: why a failed attempt failed (P107 wrong password, P103 expired, P110 home-only
  // account, P112 no two-factor away from home, P111 wrong code, unknown_user). Away from home
  // every one of these is answered as a wrong password, so this is where the truth is kept.
  await addColumns(db, 'login_history', ['network TEXT', 'reason TEXT']);

  // One row per signed-in device (services/sessions.js); its session and media tokens carry
  // the id as `sid`. via: password | two-factor | code | setup, NULL for a sign-in from before
  // devices were listed. Revoked rows are kept a day, then pruned with idle ones.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT,
      user_agent TEXT,
      client TEXT,
      ip TEXT,
      network TEXT,
      via TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      revoked_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
  `);

  // One open→close viewing span per row. No item FK (see user_progress), but cascades off the
  // user. Title and media_type are snapshotted at open time.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS view_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      item_title TEXT,
      media_type TEXT,
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      ended_at DATETIME,
      duration_seconds INTEGER,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_view_sessions_user ON view_sessions(user_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_view_sessions_started ON view_sessions(started_at DESC);
  `);

  // `key` is a SHA-256 hash; the raw key is shown once at creation.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      key TEXT UNIQUE NOT NULL,
      key_last4 TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_api_keys_token ON api_keys(key);
  `);

  await addColumns(db, 'api_keys', ['key_last4 TEXT']);

  // KOReader sync signs in with the MD5 of the password (a key) — see routes/kosync.js.
  // Keys made before 1.0.0 have none and need re-creating for KOReader.
  await addColumns(db, 'api_keys', ['key_md5 TEXT']);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_api_keys_md5 ON api_keys(key_md5)`);

  // A plain MD5 is what KOReader sends, so hash it (kosyncKeyHash); 64-char rows are done.
  const md5Rows = await db.all('SELECT id, key_md5 FROM api_keys WHERE length(key_md5) = 32');
  if (md5Rows.length > 0) {
    const { createHash } = await import('crypto');
    for (const row of md5Rows) {
      const hashed = createHash('sha256').update(row.key_md5.toLowerCase()).digest('hex');
      await db.run('UPDATE api_keys SET key_md5 = ? WHERE id = ?', [hashed, row.id]);
    }
  }

  // Hash any key still stored raw ("shlf_..."); 64-char hex rows are already hashed.
  const legacyKeys = await db.all(`SELECT id, key FROM api_keys WHERE key LIKE 'shlf\\_%' ESCAPE '\\'`);
  if (legacyKeys.length > 0) {
    const crypto = await import('crypto');
    for (const row of legacyKeys) {
      const hash = crypto.createHash('sha256').update(row.key).digest('hex');
      const last4 = row.key.slice(-4);
      await db.run('UPDATE api_keys SET key = ?, key_last4 = ? WHERE id = ?', [hash, last4, row.id]);
    }
    console.log(`Migrated ${legacyKeys.length} API key(s) to hashed storage.`);
  }

  // Hidden items, per user or global
  await db.exec(`
    CREATE TABLE IF NOT EXISTS item_visibility (
      item_id TEXT NOT NULL,
      user_id TEXT, -- NULL means hidden for all users (Admin restrict)
      hidden_by TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (item_id, user_id),
      FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_item_vis_user ON item_visibility(user_id);
    -- Serving a file by id checks visibility by item_id (see services/visibility.js), which
    -- the user_id index above can't answer.
    CREATE INDEX IF NOT EXISTS idx_item_vis_item ON item_visibility(item_id);
  `);

  // System logs for the Admin viewer
  await db.exec(`
    CREATE TABLE IF NOT EXISTS system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL, -- 'info', 'warn', 'error'
      category TEXT NOT NULL, -- 'auth', 'scan', 'media', 'system'
      message TEXT NOT NULL,
      details TEXT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON system_logs(timestamp DESC);
  `);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS libraries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      type TEXT NOT NULL, -- 'audiobooks', 'manga', 'books'
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_scanned_at DATETIME
    );
  `);

  await addColumns(db, 'libraries', ['last_scanned_at DATETIME']);

  // Cached TMDB collections (owned or not), refreshed weekly.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS tmdb_collections (
      id TEXT PRIMARY KEY,
      name TEXT,
      parts_json TEXT NOT NULL,
      fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Plinthio's own collections (config/featuredCollections.js): each title as TMDB found it,
  // by its place in the list. tmdb_id NULL: not found, tried again later (services/featured.js).
  await db.exec(`
    CREATE TABLE IF NOT EXISTS featured_titles (
      collection_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      kind TEXT NOT NULL,
      query_title TEXT NOT NULL,
      query_year INTEGER,
      tmdb_id TEXT,
      title TEXT,
      release_date TEXT,
      overview TEXT,
      poster_url TEXT,
      resolved_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (collection_id, position)
    )
  `);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      library_id TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT,
      series TEXT,
      volume REAL,
      path TEXT NOT NULL,
      cover_path TEXT,
      media_type TEXT NOT NULL, -- 'audiobook', 'manga', 'book'
      duration REAL DEFAULT 0,
      total_pages INTEGER DEFAULT 0,
      file_size INTEGER DEFAULT 0,
      format TEXT NOT NULL, -- 'm4b', 'mp3', 'cbz', 'cbr', 'epub', 'pdf'
      description TEXT,
      release_date TEXT,
      genres TEXT,
      themes TEXT,
      artists TEXT, -- comma-separated, mirrors 'author' (e.g. multiple MangaDex artist credits)
      publisher TEXT,
      status TEXT, -- e.g. 'ongoing', 'completed', 'hiatus', 'cancelled'
      cover_source TEXT, -- 'folder' | 'tmdb' | 'frame' | 'upload'
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_items_library ON items(library_id);
    CREATE INDEX IF NOT EXISTS idx_items_type ON items(media_type);
    CREATE INDEX IF NOT EXISTS idx_items_author ON items(author);
    -- Every shelf listing ends in ORDER BY title. Without this SQLite builds a temp B-tree
    -- and sorts the whole library on each request (~370ms at 50k items, ~100ms with it).
    CREATE INDEX IF NOT EXISTS idx_items_title ON items(title);
    CREATE INDEX IF NOT EXISTS idx_items_series ON items(series);
  `);

  // cover_source ('folder', 'tmdb', 'frame', 'upload') lets a scan upgrade a frame stand-in.
  // age_rating: per-item override; series items fall back to series_settings.
  // external_rating*: TMDB vote average (0–10); _checked_at stops re-querying misses.
  // tmdb_id / credits_json: TMDB credits fetched on first view; a match clears
  // credits_checked_at to refetch.
  await addColumns(db, 'items', [
    'description TEXT', 'release_date TEXT', 'genres TEXT', 'themes TEXT', 'artists TEXT', 'publisher TEXT', 'status TEXT', 'cover_source TEXT',
    'age_rating TEXT', 'chapters_json TEXT', 'extra_type TEXT', 'extra_of TEXT',
    'external_rating REAL', 'external_rating_votes INTEGER', 'external_rating_source TEXT', 'external_rating_checked_at DATETIME',
    // missing_since: file gone; row kept hidden so an unplugged drive loses nothing, and
    // restored if the file returns. Only an admin removes it.
    'missing_since DATETIME',
    // offloaded_at: kept as history by an admin; hidden, but its page shows greyed.
    'offloaded_at DATETIME',
    'tmdb_id TEXT', 'credits_json TEXT', 'credits_checked_at DATETIME',
    // imdb_id / tvdb_id: read from folder-name tags and .nfo files at scan time, like tmdb_id
    // when the files carry one. file_ids: what the disk last said (services/providerIds.js).
    'imdb_id TEXT', 'tvdb_id TEXT', 'file_ids TEXT',
    // Books: ISBN-13 and language (BCP 47). book_meta_version: BOOK_META_VERSION last read
    // with; older ones are re-read once to fill empty fields.
    'isbn TEXT', 'language TEXT', 'book_meta_version INTEGER'
  ]);

  // audio_parts: an audiobook in parts, played from a joined copy (services/joinedAudio.js):
  // { file, parts, signature }. NULL for a single file.
  await addColumns(db, 'items', ['audio_parts TEXT']);

  // AniList and MyAnimeList ids, kept when an AniList result is picked or matched, so an
  // anime or manga list imported later finds the title exactly instead of by name.
  await addColumns(db, 'items', ['anilist_id TEXT', 'mal_id TEXT']);

  // KOReader file and file-name hashes, filled lazily by routes/kosync.js, plus its raw last
  // position (an EPUB XPointer only KOReader understands).
  await addColumns(db, 'items', ['koreader_hash TEXT', 'koreader_name_hash TEXT']);
  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_items_koreader_hash ON items(koreader_hash);
    CREATE INDEX IF NOT EXISTS idx_items_koreader_name_hash ON items(koreader_name_hash);
    CREATE INDEX IF NOT EXISTS idx_items_tmdb_id ON items(tmdb_id);
    CREATE TABLE IF NOT EXISTS kosync_progress (
      user_id TEXT NOT NULL,
      document TEXT NOT NULL,
      item_id TEXT,
      progress TEXT,
      percentage REAL,
      device TEXT,
      device_id TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, document),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // No FK/cascade to items: history survives a library delete and re-scan, re-attaching via
  // the path-derived item id (md5(filePath)).
  await migrateAwayItemsCascade(db, 'user_progress');
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_progress (
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      current_time REAL DEFAULT 0,
      duration REAL DEFAULT 0,
      current_page INTEGER DEFAULT 0,
      total_pages INTEGER DEFAULT 0,
      progress_percent REAL DEFAULT 0,
      is_finished INTEGER DEFAULT 0,
      cfi TEXT, -- EPUB reader position (epub.js CFI string) — book progress can't be
                -- reconstructed from a page number the way manga/PDF can, so it needs its
                -- own field to actually resume where the reader left off.
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, item_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_progress_user ON user_progress(user_id);
    CREATE INDEX IF NOT EXISTS idx_progress_item ON user_progress(item_id);
  `);
  await addColumns(db, 'user_progress', ['cfi TEXT']);
  // Audiobook playback speed, synced across devices.
  await addColumns(db, 'user_progress', ['playback_rate REAL']);
  // Skipped volume (e.g. watched the anime), separate from is_finished; reading clears it.
  await addColumns(db, 'user_progress', ['is_skipped INTEGER DEFAULT 0']);

  await finishItemsCascadeMigration(db, 'user_progress', 'user_id, item_id, current_time, duration, current_page, total_pages, progress_percent, is_finished, cfi, playback_rate, is_skipped, updated_at');
  await repairClockTextProgressTimes(db);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // One-time backfill of video types into older accounts' preferences (marker in settings,
  // so it must follow that table).
  const videoBackfill = await db.get("SELECT value FROM settings WHERE key = 'media_types_video_backfill'");
  if (!videoBackfill) {
    const existingUsers = await db.all('SELECT id, preferences FROM users');
    let updated = 0;
    for (const user of existingUsers) {
      let prefs;
      try {
        prefs = user.preferences ? JSON.parse(user.preferences) : {};
      } catch (e) {
        continue; // Malformed prefs: leave alone.
      }
      if (!Array.isArray(prefs.enabledMediaTypes)) continue;
      const missing = ALL_MEDIA_TYPES.filter((t) => !prefs.enabledMediaTypes.includes(t));
      if (missing.length === 0) continue;
      prefs.enabledMediaTypes = [...prefs.enabledMediaTypes, ...missing];
      await db.run('UPDATE users SET preferences = ? WHERE id = ?', [JSON.stringify(prefs), user.id]);
      updated++;
    }
    await db.run(
      `INSERT INTO settings (key, value, updated_at) VALUES ('media_types_video_backfill', 'done', CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
    if (updated > 0) {
      console.log(`Backfilled video media types into ${updated} existing user preference(s).`);
    }
  }

  // Podcasts arrived after people had chosen their media types: add them once, like video was.
  const podcastBackfill = await db.get("SELECT value FROM settings WHERE key = 'media_types_podcast_backfill'");
  if (!podcastBackfill) {
    for (const user of await db.all('SELECT id, preferences FROM users')) {
      let prefs;
      try { prefs = user.preferences ? JSON.parse(user.preferences) : {}; } catch (e) { continue; }
      if (!Array.isArray(prefs.enabledMediaTypes) || prefs.enabledMediaTypes.includes('podcast')) continue;
      prefs.enabledMediaTypes = [...prefs.enabledMediaTypes, 'podcast'];
      await db.run('UPDATE users SET preferences = ? WHERE id = ?', [JSON.stringify(prefs), user.id]);
    }
    await db.run(`INSERT INTO settings (key, value) VALUES ('media_types_podcast_backfill', 'done')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_collections_user ON collections(user_id);

    CREATE TABLE IF NOT EXISTS collection_items (
      collection_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (collection_id, item_id),
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
      FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_col_items_cid ON collection_items(collection_id);
    CREATE INDEX IF NOT EXISTS idx_col_items_iid ON collection_items(item_id);
  `);

  // Read lists are collections with type='readlist' whose items carry an explicit order.
  await addColumns(db, 'collections', [`type TEXT DEFAULT 'collection'`]);
  try {
    await db.exec(`ALTER TABLE collection_items ADD COLUMN position INTEGER`);
    // Seed order from when rows were added.
    await db.exec(`
      UPDATE collection_items SET position = (
        SELECT COUNT(*) FROM collection_items older
        WHERE older.collection_id = collection_items.collection_id
        AND older.added_at <= collection_items.added_at
      ) - 1
      WHERE position IS NULL
    `);
  } catch (e) {
    // Column already exists
  }

  // List category: movies, shows, anime, read or listen. Older lists default to 'read'.
  await addColumns(db, 'collections', ['category TEXT']);
  await db.run(`UPDATE collections SET category = 'read' WHERE type = 'readlist' AND category IS NULL`);

  // List entries from an external search (not in the library). They share collection_items'
  // position space so both interleave in one order.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS list_external_entries (
      id TEXT PRIMARY KEY,
      collection_id TEXT NOT NULL,
      media_type TEXT NOT NULL,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      author TEXT,
      release_date TEXT,
      overview TEXT,
      cover_url TEXT,
      position INTEGER,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (collection_id, source, external_id),
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_list_ext_cid ON list_external_entries(collection_id);
  `);

  // Media requests. status is one of:
  //   'pending'          — waiting for an admin/editor to look at it
  //   'accepted_pending' — accepted, not in the library yet
  //   'accepted_added'   — accepted and now in the library
  //   'rejected'
  await db.exec(`
    CREATE TABLE IF NOT EXISTS media_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      media_type TEXT NOT NULL,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      author TEXT,
      release_date TEXT,
      overview TEXT,
      cover_url TEXT,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted_pending', 'accepted_added', 'rejected')),
      response_note TEXT,
      handled_by TEXT,
      handled_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_requests_user ON media_requests(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_requests_status ON media_requests(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_requests_external ON media_requests(source, external_id);
  `);
  // Where an accepted request was passed on to (services/seerr.js) and how that went:
  // forward_state 'sent' | 'exists' | 'failed', forward_reason says why it failed,
  // forward_ref is the other side's own id for it.
  await addColumns(db, 'media_requests', [
    'forward_target TEXT', 'forward_state TEXT', 'forward_reason TEXT', 'forward_detail TEXT',
    'forward_ref TEXT', 'forwarded_at DATETIME'
  ]);
  // auto_accepted: accepted as it was made, by the admin's setting rather than a reviewer.
  // auto_added_at: marked as added by a scan that found the title; set once, so a reviewer
  // who moves the request back isn't overruled by the next scan (services/requestAutomation.js).
  await addColumns(db, 'media_requests', ['auto_accepted INTEGER DEFAULT 0', 'auto_added_at DATETIME']);

  // Intro/credits markers for skip buttons. No item FK (see user_progress).
  await db.exec(`
    CREATE TABLE IF NOT EXISTS intro_credit_markers (
      item_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('intro', 'credits')),
      start_seconds REAL NOT NULL,
      end_seconds REAL NOT NULL,
      PRIMARY KEY (item_id, type)
    );
  `);

  // H.264 copies of video some devices can't decode, under DATA_DIR/compat (services/compat.js).
  // source_size/source_mtime identify the source file, so a replaced file's copy isn't played.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS compat_copies (
      item_id TEXT PRIMARY KEY,
      status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
      size INTEGER DEFAULT 0,
      source_codec TEXT,
      source_size INTEGER,
      source_mtime INTEGER,
      error TEXT,
      error_code TEXT,
      replace_error TEXT,
      requested_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      finished_at DATETIME
    );
  `);
  await addColumns(db, 'compat_copies', ['error_code TEXT']);

  // Missing-metadata flags switched off per title or library (services/metadataGaps.js).
  await addColumns(db, 'items', ['metadata_ignored INTEGER DEFAULT 0']);
  await addColumns(db, 'libraries', ['ignore_missing_metadata INTEGER DEFAULT 0']);

  // Kids Mode: whole libraries can be kids-safe, and so can single series or titles.
  await addColumns(db, 'libraries', ['kids_allowed INTEGER DEFAULT 0']);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS kids_titles (
      id TEXT PRIMARY KEY,
      library_id TEXT NOT NULL,
      series TEXT,          -- a whole series (with library_id), or…
      item_id TEXT,         -- …one title
      added_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_kids_titles_series ON kids_titles(library_id, series) WHERE series IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_kids_titles_item ON kids_titles(item_id) WHERE item_id IS NOT NULL;
  `);
  await db.exec('CREATE INDEX IF NOT EXISTS idx_items_missing ON items(missing_since)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_items_offloaded ON items(offloaded_at)');

  // Extras (trailers, featurettes…) hang off their film via extra_of; see services/extras.js.
  await db.exec('CREATE INDEX IF NOT EXISTS idx_items_extra_of ON items(extra_of)');

  // Keyed by (library_id, series_name): `items.series` is free text with no series table.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS series_settings (
      id TEXT PRIMARY KEY,
      library_id TEXT NOT NULL,
      series_name TEXT NOT NULL,
      reading_direction TEXT, -- 'ltr' | 'rtl' | 'webtoon'
      age_rating TEXT,
      title_override TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (library_id, series_name),
      FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_series_settings_lookup ON series_settings(library_id, series_name);
  `);

  // No item FK (see user_progress).
  await migrateAwayItemsCascade(db, 'bookmarks');
  await db.exec(`
    CREATE TABLE IF NOT EXISTS bookmarks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      type TEXT NOT NULL, -- 'audiobook', 'manga', 'book'
      position REAL NOT NULL, -- seconds for audio, page number for manga/books
      title TEXT,
      notes TEXT,
      cfi TEXT, -- EPUB reader position (epub.js CFI string) for book bookmarks
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bookmarks_user_item ON bookmarks(user_id, item_id);
    CREATE INDEX IF NOT EXISTS idx_bookmarks_item ON bookmarks(item_id);
  `);
  await addColumns(db, 'bookmarks', ['cfi TEXT']);
  await finishItemsCascadeMigration(db, 'bookmarks', 'id, user_id, item_id, type, position, title, notes, cfi, created_at');

  // EPUB highlights. No item FK (see user_progress). `progress` (0–100) orders them.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS highlights (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      cfi_range TEXT NOT NULL,
      text TEXT,
      color TEXT NOT NULL DEFAULT 'yellow',
      note TEXT,
      chapter TEXT,
      progress REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_highlights_user_item ON highlights(user_id, item_id);
  `);

  // Star ratings, ½ to 5, one per user per item. No item FK (see user_progress); the item_id
  // index serves the server average.
  const userRatingsTable = (name) => `
    CREATE TABLE IF NOT EXISTS ${name} (
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      rating REAL NOT NULL CHECK (rating BETWEEN 0.5 AND 5 AND rating * 2 = CAST(rating * 2 AS INTEGER)),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, item_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );`;
  await db.exec(userRatingsTable('user_ratings'));
  // SQLite can't alter a CHECK in place, so rebuild once for the half-star constraint.
  const ratingsSchema = await db.get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_ratings'`);
  if (/rating INTEGER/i.test(ratingsSchema?.sql || '')) {
    await db.exec('BEGIN');
    try {
      await db.exec(`
        DROP TABLE IF EXISTS user_ratings_half_stars;
        ${userRatingsTable('user_ratings_half_stars')}
        INSERT INTO user_ratings_half_stars (user_id, item_id, rating, created_at, updated_at)
          SELECT user_id, item_id, rating, created_at, updated_at FROM user_ratings;
        DROP TABLE user_ratings;
        ALTER TABLE user_ratings_half_stars RENAME TO user_ratings;
      `);
      await db.exec('COMMIT');
    } catch (err) {
      await db.exec('ROLLBACK');
      throw err;
    }
    console.log('Migrated "user_ratings" to half-star ratings.');
  }
  await db.exec('CREATE INDEX IF NOT EXISTS idx_user_ratings_item ON user_ratings(item_id);');

  // Live TV: a source is one M3U playlist; channels are upserted on (source_id, stable_key)
  // so admin choices survive refreshes. Programmes are keyed by tvg_id, kept 1.5 days ahead.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS live_sources (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('iptv-org', 'm3u')),
      name TEXT NOT NULL,
      preset TEXT,            -- iptv-org only, e.g. 'countries/us'
      playlist_url TEXT NOT NULL,
      guide_url TEXT,         -- set by the admin; else the playlist's own x-tvg-url
      enabled INTEGER DEFAULT 1,
      last_refreshed_at DATETIME,
      last_error TEXT,
      channel_count INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS live_channels (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES live_sources(id) ON DELETE CASCADE,
      stable_key TEXT NOT NULL, -- tvg-id, else the name
      tvg_id TEXT,
      name TEXT NOT NULL,
      logo TEXT,
      groups TEXT,              -- ';'-joined
      stream_url TEXT NOT NULL,
      http_headers TEXT,        -- JSON { userAgent, referrer } from #EXTVLCOPT, if any
      geo_blocked INTEGER DEFAULT 0,
      unsupported INTEGER DEFAULT 0,
      hidden INTEGER DEFAULT 0,
      kids_allowed INTEGER DEFAULT 0,
      pinned INTEGER DEFAULT 0, -- "always show": the admin's filters pass it by
      country TEXT,             -- ISO 3166-1 alpha-2, upper case
      languages TEXT,           -- ';'-joined ISO 639-3 codes, lower case
      position INTEGER,
      updated_at DATETIME,
      UNIQUE (source_id, stable_key)
    );
    CREATE INDEX IF NOT EXISTS idx_live_channels_tvg ON live_channels(tvg_id);
    CREATE TABLE IF NOT EXISTS live_programmes (
      tvg_id TEXT NOT NULL,
      start INTEGER NOT NULL,   -- epoch ms
      stop INTEGER NOT NULL,
      title TEXT,
      subtitle TEXT,
      description TEXT,
      category TEXT,
      PRIMARY KEY (tvg_id, start)
    );
    CREATE INDEX IF NOT EXISTS idx_live_programmes_start ON live_programmes(start);
  `);
  // Filter fields, admin overrides (number, name, logo) and dead-stream check results;
  // refreshes keep them.
  await addColumns(db, 'live_channels', [
    'pinned INTEGER DEFAULT 0', 'country TEXT', 'languages TEXT',
    'custom_number INTEGER', 'custom_name TEXT', 'custom_logo TEXT',
    'health TEXT', 'health_checked_at DATETIME', 'health_fails INTEGER DEFAULT 0'
  ]);
  // Line-ups are admin channel lists; favourites and recents (newest 10) are per viewer.
  await db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_live_channels_number ON live_channels(custom_number)
      WHERE custom_number IS NOT NULL;
    CREATE TABLE IF NOT EXISTS live_lineups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      position INTEGER,
      kids_allowed INTEGER DEFAULT 0, -- every channel in it is watchable on kids accounts
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS live_lineup_channels (
      lineup_id TEXT NOT NULL REFERENCES live_lineups(id) ON DELETE CASCADE,
      channel_id TEXT NOT NULL REFERENCES live_channels(id) ON DELETE CASCADE,
      position INTEGER,
      PRIMARY KEY (lineup_id, channel_id)
    );
    CREATE INDEX IF NOT EXISTS idx_live_lineup_channels_channel ON live_lineup_channels(channel_id);
    CREATE TABLE IF NOT EXISTS live_favourites (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_id TEXT NOT NULL REFERENCES live_channels(id) ON DELETE CASCADE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, channel_id)
    );
    CREATE INDEX IF NOT EXISTS idx_live_favourites_channel ON live_favourites(channel_id);
    CREATE TABLE IF NOT EXISTS live_recent (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_id TEXT NOT NULL REFERENCES live_channels(id) ON DELETE CASCADE,
      watched_at INTEGER NOT NULL, -- epoch ms
      PRIMARY KEY (user_id, channel_id)
    );
    CREATE INDEX IF NOT EXISTS idx_live_recent_channel ON live_recent(channel_id);
  `);

  // Play history for Recap and stats (services/playHistory.js). user_progress keeps only the
  // latest position, so each forward step is added here per user, title and UTC hour.
  // No item FK, like user_progress: history outlives a library delete and re-scan.
  //   seconds: time spent (play time ÷ speed for audio/video, time on page for reading)
  //   pages:   pages turned (books only when the page count is known)
  //   estimated: 1 for rows rebuilt from older data when this table was first created
  // play_finishes: one row each time a title is finished, so rewatches count.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS play_hours (
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      hour TEXT NOT NULL, -- 'YYYY-MM-DD HH:00:00' UTC
      media_type TEXT NOT NULL,
      seconds REAL NOT NULL DEFAULT 0,
      pages INTEGER NOT NULL DEFAULT 0,
      estimated INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, item_id, hour, estimated),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_play_hours_hour ON play_hours(hour);
    CREATE INDEX IF NOT EXISTS idx_play_hours_user_hour ON play_hours(user_id, hour);
    CREATE TABLE IF NOT EXISTS play_finishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      media_type TEXT NOT NULL,
      item_title TEXT,
      finished_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      estimated INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_play_finishes_user ON play_finishes(user_id, finished_at);
    CREATE INDEX IF NOT EXISTS idx_play_finishes_at ON play_finishes(finished_at);
  `);
  // Personal hides by series or author (services/visibility.js). library_id '' = every library.
  // Names match case-insensitively, so "the expanse" and "The Expanse" are one rule.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_hidden_rules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('series', 'author')),
      library_id TEXT NOT NULL DEFAULT '',
      value TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_hidden_rules_unique
      ON user_hidden_rules(user_id, kind, library_id, value COLLATE NOCASE);
  `);

  // What an admin lets an account see (services/visibility.js, folderAccessSql). users.folder_access
  // NULL = everything; 'all' / 'none' = what a media folder without a row of its own gets (a folder
  // added later). Per folder: 'all', 'none', 'only' (just the chosen titles) or 'except' (all but
  // them). A chosen title is one item, or a whole series by name (later episodes included).
  // access_version moves on every change, for caches keyed by what an account can see.
  await addColumns(db, 'users', ['folder_access TEXT', 'access_version INTEGER DEFAULT 0']);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_library_access (
      user_id TEXT NOT NULL,
      library_id TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('all', 'none', 'only', 'except')),
      PRIMARY KEY (user_id, library_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS user_access_titles (
      user_id TEXT NOT NULL,
      library_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('item', 'series')),
      value TEXT NOT NULL,
      PRIMARY KEY (user_id, library_id, kind, value),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE
    );
  `);

  // Smart lists: collections with type='smart' hold rules (JSON, services/smartCollections.js)
  // instead of items. pinned_home / home_position: any list or smart list shown as a Home row.
  await addColumns(db, 'collections', ['rules TEXT', 'pinned_home INTEGER DEFAULT 0', 'home_position INTEGER']);

  // An ebook and its audiobook, linked so either opens the other at the same place
  // (services/companions.js). One companion per item. No item FK, like user_progress: a
  // re-scan keeps the path-derived ids, so a link survives it. source: 'auto' | 'manual'.
  // A manual unlink is remembered as source 'unlinked' so the matcher doesn't redo it.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS item_companions (
      book_id TEXT NOT NULL,
      audio_id TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'auto',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (book_id, audio_id)
    );
    CREATE INDEX IF NOT EXISTS idx_companions_audio ON item_companions(audio_id);
  `);

  // chapters_override: chapters an editor fixed by hand or loaded from Audible, used instead
  // of the file's own ({ source, asin?, chapters: [{ title, start, end }] }).
  // custom_fields: Calibre custom columns from metadata.opf ([{ label, name, value }]).
  // opf_mtime: when the Calibre metadata.opf beside a book was last read, so an edit made in
  // Calibre afterwards is picked up by the next scan.
  await addColumns(db, 'items', ['chapters_override TEXT', 'custom_fields TEXT', 'opf_mtime REAL']);

  // locked_fields: fields a person set by hand, which scans and matches leave alone
  // (services/metadataLocks.js). metadata_updated_at: when the title's details or artwork last
  // changed. updated_at also moves for chapter edits, conversions and rescans, so editors
  // check this one to see whether someone else saved in the meantime.
  await addColumns(db, 'items', ['locked_fields TEXT', 'metadata_updated_at TEXT']);
  // Triggers, so every writer (scans, matches, renames, the editor) moves the stamp without
  // each one having to remember. A cover rewritten under the same file name changes no
  // column here, so cover writers also set it themselves.
  await db.exec(`
    CREATE TRIGGER IF NOT EXISTS items_metadata_changed
    AFTER UPDATE OF title, author, artists, series, volume, description, release_date, genres, themes,
      publisher, status, age_rating, language, isbn, cover_path, cover_source, locked_fields ON items
    WHEN OLD.title IS NOT NEW.title OR OLD.author IS NOT NEW.author OR OLD.artists IS NOT NEW.artists
      OR OLD.series IS NOT NEW.series OR OLD.volume IS NOT NEW.volume OR OLD.description IS NOT NEW.description
      OR OLD.release_date IS NOT NEW.release_date OR OLD.genres IS NOT NEW.genres OR OLD.themes IS NOT NEW.themes
      OR OLD.publisher IS NOT NEW.publisher OR OLD.status IS NOT NEW.status OR OLD.age_rating IS NOT NEW.age_rating
      OR OLD.language IS NOT NEW.language OR OLD.isbn IS NOT NEW.isbn OR OLD.cover_path IS NOT NEW.cover_path
      OR OLD.cover_source IS NOT NEW.cover_source OR OLD.locked_fields IS NOT NEW.locked_fields
    BEGIN
      UPDATE items SET metadata_updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS items_metadata_created
    AFTER INSERT ON items WHEN NEW.metadata_updated_at IS NULL
    BEGIN
      UPDATE items SET metadata_updated_at = strftime('%Y-%m-%d %H:%M:%f', COALESCE(NEW.updated_at, 'now')) WHERE id = NEW.id;
    END;
  `);
  await db.run(`UPDATE items SET metadata_updated_at = strftime('%Y-%m-%d %H:%M:%f', COALESCE(updated_at, created_at, 'now'))
    WHERE metadata_updated_at IS NULL`);

  // Up Next: each person's queue of audiobooks (and podcast episodes) to play after this one.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS listen_queue (
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, item_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS reading_goals (
      user_id TEXT NOT NULL,
      year INTEGER NOT NULL,
      books INTEGER,
      hours REAL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, year),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Podcasts (services/podcasts.js): feeds a podcasts library follows, and their episodes.
  // Downloaded episodes are ordinary files in the library folder, which the scanner turns
  // into items; file_path ties an episode to its file.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS podcast_feeds (
      id TEXT PRIMARY KEY,
      library_id TEXT NOT NULL,
      url TEXT NOT NULL,
      title TEXT,
      author TEXT,
      description TEXT,
      image_url TEXT,
      folder TEXT NOT NULL,
      auto_download INTEGER NOT NULL DEFAULT 1,
      initial_episodes INTEGER NOT NULL DEFAULT 3,
      last_checked_at DATETIME,
      last_error TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_podcast_feeds_url ON podcast_feeds(library_id, url);
    CREATE TABLE IF NOT EXISTS podcast_episodes (
      id TEXT PRIMARY KEY,
      feed_id TEXT NOT NULL,
      guid TEXT NOT NULL,
      title TEXT,
      description TEXT,
      published_at TEXT,
      audio_url TEXT,
      duration REAL,
      file_path TEXT,
      status TEXT NOT NULL DEFAULT 'new', -- new | downloading | downloaded | failed | skipped
      error TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (feed_id) REFERENCES podcast_feeds(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_podcast_episodes_guid ON podcast_episodes(feed_id, guid);
  `);

  // Music (services/music.js). A track is an item (media_type 'music'): title, author = the
  // album artist, artists = the track's own artists, series = the album, volume = disc +
  // track / 1000 (as episodes keep season + episode). album_id groups an album's tracks
  // however many folders they sit in; music_json keeps the tags the grouping was decided from
  // and the audio format. music_artists / music_track_artists are rebuilt after each scan of a
  // music library, so an artist page is one indexed lookup.
  await addColumns(db, 'items', ['album_id TEXT', 'music_json TEXT']);
  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_items_album ON items(album_id);
    CREATE TABLE IF NOT EXISTS music_artists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sort_name TEXT
    );
    CREATE TABLE IF NOT EXISTS music_track_artists (
      item_id TEXT NOT NULL,
      artist_id TEXT NOT NULL,
      role TEXT NOT NULL, -- 'album' (album artist) | 'track' (performs on the track)
      position INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (item_id, artist_id, role)
    );
    CREATE INDEX IF NOT EXISTS idx_music_track_artists_artist ON music_track_artists(artist_id, role);
  `);
  // One row per time a track was played (routes/music.js). counted: the play reached the
  // scrobble rule (half the track or four minutes), which also adds a play_finishes row, so
  // play counts, Recap and stats agree. No item FK: history outlives a re-scan.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS music_plays (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      started_at DATETIME NOT NULL,
      last_at DATETIME NOT NULL,
      position REAL NOT NULL DEFAULT 0,
      listened REAL NOT NULL DEFAULT 0,
      counted INTEGER NOT NULL DEFAULT 0,
      source TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_music_plays_user ON music_plays(user_id, last_at);
    CREATE INDEX IF NOT EXISTS idx_music_plays_item ON music_plays(item_id, counted);
  `);

  // Music arrived after people had chosen their media types: add it once, like podcasts.
  const musicBackfill = await db.get("SELECT value FROM settings WHERE key = 'media_types_music_backfill'");
  if (!musicBackfill) {
    for (const user of await db.all('SELECT id, preferences FROM users')) {
      let prefs;
      try { prefs = user.preferences ? JSON.parse(user.preferences) : {}; } catch (e) { continue; }
      if (!Array.isArray(prefs.enabledMediaTypes) || prefs.enabledMediaTypes.includes('music')) continue;
      prefs.enabledMediaTypes = [...prefs.enabledMediaTypes, 'music'];
      await db.run('UPDATE users SET preferences = ? WHERE id = ?', [JSON.stringify(prefs), user.id]);
    }
    await db.run(`INSERT INTO settings (key, value) VALUES ('media_types_music_backfill', 'done')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  }

  // Outside services a person connects (Hardcover). token is a secret: never returned by the API.
  // Kobo devices sign in with a per-person token in the URL (routes/kobo.js); kobo_synced
  // remembers what each device was last sent so a sync only sends changes.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_integrations (
      user_id TEXT NOT NULL,
      service TEXT NOT NULL,
      token TEXT,
      settings TEXT,
      last_sync_at DATETIME,
      last_error TEXT,
      PRIMARY KEY (user_id, service),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS kobo_devices (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT,
      collection_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS kobo_synced (
      token TEXT NOT NULL,
      item_id TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      PRIMARY KEY (token, item_id),
      FOREIGN KEY (token) REFERENCES kobo_devices(token) ON DELETE CASCADE
    );
  `);

  // Imports from other apps (services/import). import_runs holds a preview until it's
  // confirmed (or a day passes); import_records is what each import brought in, so running
  // it again adds nothing and something deleted afterwards isn't brought back.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS import_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      source TEXT NOT NULL,
      plan TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_import_runs_user ON import_runs(user_id);
    CREATE TABLE IF NOT EXISTS import_records (
      user_id TEXT NOT NULL,
      source TEXT NOT NULL,
      record_key TEXT NOT NULL,
      item_id TEXT,
      imported_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, source, record_key),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
  // Previews nobody confirmed hold the files' highlights and notes: gone after a day.
  await db.run("DELETE FROM import_runs WHERE created_at < datetime('now', '-24 hours')");
  // Uploads and database copies an import was reading when the server stopped. They can be
  // another app's database, with its accounts' passwords and tokens.
  fs.rmSync(path.join(config.cacheDir, 'import'), { recursive: true, force: true });

  const { backfillPlayHistory } = await import('../services/playHistory.js');
  await backfillPlayHistory(db);

  // Fold duplicate rows for one file. Imported here since catalogRepair imports this module.
  const { mergeSamePathRows } = await import('../services/catalogRepair.js');
  const merged = await mergeSamePathRows(db);
  if (merged > 0) console.log(`Merged ${merged} title(s) the library had listed twice for the same file.`);

  console.log('Database initialized successfully at:', config.dbPath);
}

// SQLite has no ADD COLUMN IF NOT EXISTS, so each ALTER runs alone and "exists" errors are ignored.
async function addColumns(db, table, columns) {
  for (const col of columns) {
    try {
      await db.exec(`ALTER TABLE ${table} ADD COLUMN ${col}`);
    } catch (e) {
      // The column is already there.
    }
  }
}

// Drops the old item_id cascade FK, which SQLite can't ALTER, in two steps around the
// CREATE TABLE for `table`:
//  1. migrateAwayItemsCascade (before): renames a table with the cascade aside.
//  2. finishItemsCascadeMigration (after): copies its rows into the new table and drops it.
async function migrateAwayItemsCascade(db, table) {
  const exists = await db.get(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [table]);
  if (!exists) return;

  const foreignKeys = await db.all(`PRAGMA foreign_key_list(${table})`);
  const hasItemsCascade = foreignKeys.some(
    (fk) => fk.table === 'items' && (fk.on_delete || '').toUpperCase() === 'CASCADE'
  );
  if (!hasItemsCascade) return;

  await db.exec(`ALTER TABLE ${table} RENAME TO ${table}_pre_cascade_fix`);
}

async function finishItemsCascadeMigration(db, table, columns) {
  const oldTable = `${table}_pre_cascade_fix`;
  const exists = await db.get(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [oldTable]);
  if (!exists) return;

  // Copy only columns the old table has; it may predate later ones (e.g. `cfi`).
  const oldColumnInfo = await db.all(`PRAGMA table_info(${oldTable})`);
  const oldColumnNames = new Set(oldColumnInfo.map((c) => c.name));
  const requestedColumns = columns.split(',').map((c) => c.trim());
  // Each name is double-quoted so SQLite always reads it as a column. Unquoted, a column
  // that shares its name with a keyword is read as the keyword instead: `current_time` in
  // the SELECT became the wall-clock CURRENT_TIME ("20:44:06"), overwriting every saved
  // position. (Only columns that exist on the old table reach here, which matters because
  // SQLite treats a quoted name that matches no column as a string literal.)
  const copyableColumns = requestedColumns
    .filter((c) => oldColumnNames.has(c))
    .map((c) => `"${c}"`)
    .join(', ');

  await db.run(`INSERT INTO ${table} (${copyableColumns}) SELECT ${copyableColumns} FROM ${oldTable}`);
  await db.exec(`DROP TABLE ${oldTable}`);
  console.log(`Migrated "${table}" off the items cascade FK — reading/watching history now survives a library delete + re-scan.`);
}

// One-time repair for progress rows damaged by an earlier version of the cascade migration
// above, which copied the wall-clock time ("20:44:06") into current_time instead of the
// saved position. The original seconds are gone, but progress_percent and duration were
// copied intact, and for video/audio the percent is current_time / duration rounded to a
// whole number — so percent × duration gets the position back to within 1% of the runtime.
// Page-based items (manga, books) have no duration and never use current_time, so they
// get 0. A healthy current_time is always a number (the column is REAL), so on a clean
// database this matches nothing and changes nothing.
async function repairClockTextProgressTimes(db) {
  const result = await db.run(`
    UPDATE user_progress
    SET "current_time" = CASE
      WHEN duration > 0 AND progress_percent > 0 THEN progress_percent * duration / 100.0
      ELSE 0
    END
    WHERE typeof("current_time") = 'text'
  `);
  if (result.changes > 0) {
    console.log(`Repaired ${result.changes} progress position(s) that held a clock time instead of seconds.`);
  }
}
