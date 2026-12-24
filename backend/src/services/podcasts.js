// Podcasts: a podcasts library follows RSS feeds and downloads their episodes into its folder,
// one folder per show. The scanner then lists each file as a 'podcast' title, named from the
// feed (scanner.js podcastEpisodeMeta), so episodes play, sync and queue like audiobooks.
//
// Feeds are refreshed every few hours. A new show downloads its newest few episodes
// (initial_episodes); after that every new episode downloads when auto_download is on, and
// any episode can be downloaded by hand. Nothing is ever deleted from disk here.
//
// Feed and episode addresses come from the internet, so they go through safeFetch (no private
// addresses unless PODCAST_ALLOW_PRIVATE_HOSTS names the host).

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pipeline } from 'stream/promises';
import sax from 'sax';
import { getDb } from '../config/database.js';
import { openUpstream, decodedBody, byteLimit, hostOf } from './safeFetch.js';
import { logger, oneLine } from './logger.js';
import { USER_AGENT } from './providerHttp.js';
import { PlinthioError } from '../errors.js';

const MAX_FEED_BYTES = 15 * 1024 * 1024;
const MAX_EPISODE_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_EPISODES_KEPT = 3000;
const REFRESH_MS = 6 * 60 * 60 * 1000;
const AUDIO_TYPES = /^audio\//i;
const AUDIO_EXT = /\.(mp3|m4a|m4b|aac|ogg|oga|opus|flac)(?:$|\?)/i;
const EXT_FOR_TYPE = { 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/ogg': '.ogg', 'audio/flac': '.flac', 'audio/x-m4b': '.m4b' };
const SCANNABLE_EXTS = new Set(['.mp3', '.m4a', '.m4b', '.aac', '.ogg', '.flac']);

function privateHosts() {
  return String(process.env.PODCAST_ALLOW_PRIVATE_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean);
}

// "Mon, 01 Jan 2024 10:00:00 GMT" → "2024-01-01"; anything unreadable → null.
function isoDate(text) {
  const d = new Date(String(text || '').trim());
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

// "1:02:03", "62:03", "3723" → seconds.
export function parseDuration(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const parts = t.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

// RSS 2.0 (with iTunes tags) → { title, author, description, imageUrl, episodes: [...] }.
// Episodes without an audio enclosure are left out. Throws P204 for something that isn't one.
export function parseFeed(xml) {
  const parser = sax.parser(false, { lowercase: true, trim: false });
  const feed = { title: null, author: null, description: null, imageUrl: null, episodes: [] };
  const stack = [];
  let item = null;
  let text = '';
  let sawRss = false;
  parser.onopentag = (node) => {
    stack.push(node.name);
    text = '';
    const a = node.attributes || {};
    if (node.name === 'rss' || node.name === 'channel') sawRss = true;
    if (node.name === 'item') item = { guid: null, title: null, description: null, published: null, audioUrl: null, type: null, duration: null, link: null };
    if (node.name === 'enclosure' && item && a.url) {
      const type = String(a.type || '');
      if (!item.audioUrl && (AUDIO_TYPES.test(type) || (!type && AUDIO_EXT.test(a.url)) || (/octet-stream/.test(type) && AUDIO_EXT.test(a.url)))) {
        item.audioUrl = String(a.url).trim();
        item.type = type.toLowerCase();
      }
    }
    if (node.name === 'itunes:image' && a.href) {
      if (!item && !feed.imageUrl) feed.imageUrl = String(a.href).trim();
    }
  };
  const collect = (t) => { if (text.length < 20000) text += t; };
  parser.ontext = collect;
  parser.oncdata = collect;
  parser.onclosetag = (name) => {
    stack.pop();
    const value = text.trim();
    const parent = stack[stack.length - 1];
    if (item) {
      if (name === 'title' && parent === 'item') item.title = plain(value);
      else if (name === 'guid') item.guid = value;
      else if (name === 'link' && parent === 'item') item.link = value;
      else if (name === 'pubdate') item.published = isoDate(value);
      else if (name === 'itunes:duration') item.duration = parseDuration(value);
      else if ((name === 'description' || name === 'itunes:summary' || name === 'content:encoded') && !item.description) item.description = plain(value).slice(0, 8000) || null;
      else if (name === 'item') {
        if (item.audioUrl) {
          item.guid = (item.guid || item.audioUrl).slice(0, 500);
          feed.episodes.push(item);
        }
        item = null;
      }
    } else if (parent === 'channel') {
      if (name === 'title' && !feed.title) feed.title = plain(value);
      else if (name === 'itunes:author' && !feed.author) feed.author = plain(value);
      else if ((name === 'description' || name === 'itunes:summary') && !feed.description) feed.description = plain(value).slice(0, 8000) || null;
    } else if (name === 'url' && parent === 'image' && !feed.imageUrl) {
      feed.imageUrl = value;
    }
    text = '';
  };
  parser.onerror = () => { parser.error = null; parser.resume(); };
  try {
    parser.write(xml).close();
  } catch (e) {
    // Read what we could.
  }
  if (!sawRss || !feed.title || feed.episodes.length === 0) {
    throw new PlinthioError('P204', 'That address is not a podcast feed with audio episodes');
  }
  feed.episodes = feed.episodes.slice(0, MAX_EPISODES_KEPT);
  return feed;
}

// decodedBody gives a (size-limited, un-gzipped) stream; read it whole.
async function collect(stream) {
  const chunks = [];
  for await (const chunk of await stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function fetchFeed(url) {
  let res;
  try {
    ({ res } = await openUpstream(url, { allowPrivateHosts: privateHosts(), headers: { 'user-agent': USER_AGENT, accept: 'application/rss+xml, application/xml, text/xml, */*' }, timeoutMs: 20000 }));
  } catch (err) {
    throw new PlinthioError('P205', `Could not fetch the podcast feed: ${err.message}`, { cause: err });
  }
  if (res.statusCode < 200 || res.statusCode >= 300) {
    res.resume();
    throw new PlinthioError('P205', `The podcast feed answered ${res.statusCode}`);
  }
  let body;
  try {
    body = await collect(decodedBody(res, MAX_FEED_BYTES));
  } catch (err) {
    throw new PlinthioError('P205', `Could not read the podcast feed: ${err.message}`, { cause: err });
  }
  return parseFeed(body.toString('utf8'));
}

// A file/folder name safe on every filesystem a library might live on.
export function safeName(name, fallback = 'Untitled') {
  const cleaned = String(name || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
    .replace(/(^|\s)\.+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // The scanner skips names starting with a dot or @ (Synology's @eaDir and the like).
    .replace(/^[.@\s]+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, 120)
    .trim();
  return cleaned || fallback;
}

async function upsertEpisodes(db, feedId, episodes) {
  const known = new Set((await db.all('SELECT guid FROM podcast_episodes WHERE feed_id = ?', [feedId])).map((r) => r.guid));
  let added = 0;
  for (const ep of episodes) {
    if (!known.has(ep.guid)) added++;
    await db.run(`
      INSERT INTO podcast_episodes (id, feed_id, guid, title, description, published_at, audio_url, duration)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(feed_id, guid) DO UPDATE SET
        title = excluded.title, description = excluded.description,
        published_at = COALESCE(excluded.published_at, podcast_episodes.published_at),
        audio_url = excluded.audio_url, duration = COALESCE(excluded.duration, podcast_episodes.duration)
    `, [crypto.randomUUID(), feedId, ep.guid, ep.title, ep.description, ep.published, ep.audioUrl, ep.duration]);
  }
  return added;
}

// Follows a feed in a podcasts library. Returns the feed row.
export async function followPodcast(libraryId, url, { initialEpisodes = 3, autoDownload = true } = {}) {
  const db = await getDb();
  const library = await db.get('SELECT * FROM libraries WHERE id = ?', [libraryId]);
  if (!library || library.type !== 'podcasts') throw new PlinthioError('P001', 'Choose a podcasts media folder');
  const exists = await db.get('SELECT id FROM podcast_feeds WHERE library_id = ? AND url = ?', [libraryId, url]);
  if (exists) throw new PlinthioError('P206', 'This media folder already follows that podcast');

  const feed = await fetchFeed(url);
  const folder = safeName(feed.title, 'Podcast');
  const id = crypto.randomUUID();
  const initial = Math.min(Math.max(Number.isInteger(initialEpisodes) ? initialEpisodes : 3, 0), 50);
  await db.run(`
    INSERT INTO podcast_feeds (id, library_id, url, title, author, description, image_url, folder, auto_download, initial_episodes, last_checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `, [id, libraryId, url, feed.title, feed.author, feed.description, feed.imageUrl, folder, autoDownload ? 1 : 0, initial]);
  await upsertEpisodes(db, id, feed.episodes);

  // Everything but the newest few starts out skipped, so later refreshes only fetch new ones.
  const newest = await db.all('SELECT id FROM podcast_episodes WHERE feed_id = ? ORDER BY published_at DESC, created_at DESC LIMIT ?', [id, initial]);
  const keep = new Set(newest.map((r) => r.id));
  for (const ep of await db.all('SELECT id FROM podcast_episodes WHERE feed_id = ?', [id])) {
    if (!keep.has(ep.id)) await db.run("UPDATE podcast_episodes SET status = 'skipped' WHERE id = ?", [ep.id]);
  }

  fs.mkdirSync(path.join(library.path, folder), { recursive: true });
  await saveCover(feed.imageUrl, path.join(library.path, folder)).catch((err) => logger.warn('podcasts', `No cover for "${oneLine(feed.title)}": ${oneLine(err.message)}`));
  logger.info('podcasts', `Following "${oneLine(feed.title)}" (${feed.episodes.length} episodes)`);
  // The newest few download in the background; the show appears as they arrive.
  if (autoDownload && initial > 0) downloadPending(id).catch(() => {});
  return db.get('SELECT * FROM podcast_feeds WHERE id = ?', [id]);
}

async function saveCover(imageUrl, folder) {
  if (!imageUrl) return;
  const target = path.join(folder, 'cover.jpg');
  if (fs.existsSync(target)) return;
  const { res } = await openUpstream(imageUrl, { allowPrivateHosts: privateHosts(), headers: { 'user-agent': USER_AGENT }, timeoutMs: 20000 });
  if (res.statusCode !== 200 || !/^image\//.test(res.headers['content-type'] || '')) {
    res.resume();
    return;
  }
  const body = await collect(decodedBody(res, 10 * 1024 * 1024));
  const sharp = (await import('sharp')).default;
  await sharp(body).jpeg({ quality: 88 }).toFile(target);
}

// Re-reads a feed: new episodes are stored, and downloaded if the show auto-downloads.
export async function refreshPodcast(feedId, { download = true } = {}) {
  const db = await getDb();
  const feed = await db.get('SELECT * FROM podcast_feeds WHERE id = ?', [feedId]);
  if (!feed) throw new PlinthioError('P002', 'Podcast not found');
  try {
    const parsed = await fetchFeed(feed.url);
    const added = await upsertEpisodes(db, feed.id, parsed.episodes);
    await db.run('UPDATE podcast_feeds SET title = COALESCE(?, title), author = COALESCE(?, author), description = COALESCE(?, description), image_url = COALESCE(?, image_url), last_checked_at = CURRENT_TIMESTAMP, last_error = NULL WHERE id = ?',
      [parsed.title, parsed.author, parsed.description, parsed.imageUrl, feed.id]);
    // Not auto-downloading: new arrivals wait as 'new' for a download by hand.
    let downloaded = 0;
    if (download && feed.auto_download) downloaded = await downloadPending(feed.id);
    return { added, downloaded };
  } catch (err) {
    await db.run('UPDATE podcast_feeds SET last_checked_at = CURRENT_TIMESTAMP, last_error = ? WHERE id = ?', [String(err.message).slice(0, 500), feed.id]);
    throw err;
  }
}

// Downloads every 'new' (or earlier 'failed') episode of a feed, oldest first, then scans.
export async function downloadPending(feedId) {
  const db = await getDb();
  const pending = await db.all("SELECT id FROM podcast_episodes WHERE feed_id = ? AND status IN ('new', 'failed') ORDER BY published_at ASC, created_at ASC LIMIT 50", [feedId]);
  let ok = 0;
  for (const ep of pending) {
    try {
      await downloadEpisode(ep.id, { scan: false });
      ok++;
    } catch (err) {
      logger.warn('podcasts', `Episode download failed: ${oneLine(err.message)}`);
    }
  }
  if (ok) await scanFeedLibrary(feedId);
  return ok;
}

async function scanFeedLibrary(feedId) {
  const db = await getDb();
  const feed = await db.get('SELECT library_id FROM podcast_feeds WHERE id = ?', [feedId]);
  if (!feed) return;
  const { scanLibrary } = await import('./scanner.js');
  // A scan already running may have missed the new file: wait for it, then scan again.
  for (let attempt = 0; attempt < 120; attempt++) {
    const result = await scanLibrary(feed.library_id).catch((err) => {
      logger.warn('podcasts', `Scan after download failed: ${oneLine(err.message)}`);
      return null;
    });
    if (result?.status !== 'busy') return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

function episodeFileName(ep, contentType) {
  const date = ep.published_at || new Date().toISOString().slice(0, 10);
  const fromUrl = (() => {
    try { return path.extname(new URL(ep.audio_url).pathname).toLowerCase(); } catch { return ''; }
  })();
  let ext = SCANNABLE_EXTS.has(fromUrl) ? fromUrl : (EXT_FOR_TYPE[String(contentType || ep.type || '').split(';')[0].toLowerCase()] || '.mp3');
  if (fromUrl === '.oga' || fromUrl === '.opus') ext = '.ogg';
  return `${date} ${safeName(ep.title, 'Episode')}${ext}`.slice(0, 200);
}

const downloading = new Set();

// Downloads one episode into its show's folder (atomically: a .part file renamed at the end).
export async function downloadEpisode(episodeId, { scan = true } = {}) {
  const db = await getDb();
  const ep = await db.get(`
    SELECT e.*, f.folder, f.library_id, l.path AS library_path
    FROM podcast_episodes e JOIN podcast_feeds f ON f.id = e.feed_id JOIN libraries l ON l.id = f.library_id
    WHERE e.id = ?
  `, [episodeId]);
  if (!ep) throw new PlinthioError('P002', 'Episode not found');
  if (ep.status === 'downloaded' && ep.file_path && fs.existsSync(ep.file_path)) return ep.file_path;
  if (downloading.has(episodeId)) throw new PlinthioError('P001', 'This episode is already downloading');
  downloading.add(episodeId);
  const folder = path.join(ep.library_path, ep.folder);
  let temp = null;
  try {
    await db.run("UPDATE podcast_episodes SET status = 'downloading', error = NULL WHERE id = ?", [episodeId]);
    fs.mkdirSync(folder, { recursive: true });
    let res;
    try {
      ({ res } = await openUpstream(ep.audio_url, { allowPrivateHosts: privateHosts(), headers: { 'user-agent': USER_AGENT }, timeoutMs: 60000, maxRedirects: 8 }));
    } catch (err) {
      throw new PlinthioError('P205', `Could not download "${ep.title}": ${err.message}`, { cause: err });
    }
    if (res.statusCode !== 200) {
      res.resume();
      throw new PlinthioError('P205', `The episode address answered ${res.statusCode}`);
    }
    const declared = Number(res.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_EPISODE_BYTES) {
      res.destroy();
      throw new PlinthioError('P205', 'The episode is too large');
    }
    let name = episodeFileName(ep, res.headers['content-type']);
    // Two episodes with the same date and title: number the later one.
    for (let n = 2; fs.existsSync(path.join(folder, name)) && n < 100; n++) {
      name = name.replace(/( \(\d+\))?(\.\w+)$/, ` (${n})$2`);
    }
    const target = path.join(folder, name);
    temp = `${target}.part`;
    await pipeline(res, byteLimit(MAX_EPISODE_BYTES, 'The episode is too large'), fs.createWriteStream(temp));
    fs.renameSync(temp, target);
    temp = null;
    await db.run("UPDATE podcast_episodes SET status = 'downloaded', file_path = ?, error = NULL WHERE id = ?", [target, episodeId]);
    logger.info('podcasts', `Downloaded "${oneLine(ep.title)}" from ${hostOf(ep.audio_url) || 'its feed'}`);
    if (scan) await scanFeedLibrary(ep.feed_id);
    return target;
  } catch (err) {
    if (temp) fs.rmSync(temp, { force: true });
    await db.run("UPDATE podcast_episodes SET status = 'failed', error = ? WHERE id = ?", [String(err.message).slice(0, 500), episodeId]);
    throw err;
  } finally {
    downloading.delete(episodeId);
  }
}

let timer = null;

// Every few hours, re-read every followed feed (one at a time).
export function initPodcastRefresh() {
  if (timer) return;
  // A download cut short by a restart left its episode 'downloading': try it again.
  getDb().then((db) => db.run("UPDATE podcast_episodes SET status = 'failed', error = 'Interrupted' WHERE status = 'downloading'")).catch(() => {});
  const tick = async () => {
    const db = await getDb();
    const feeds = await db.all('SELECT id FROM podcast_feeds');
    for (const feed of feeds) {
      await refreshPodcast(feed.id).catch(() => {}); // last_error keeps the reason
    }
  };
  timer = setInterval(() => { tick().catch(() => {}); }, REFRESH_MS);
  timer.unref();
}
