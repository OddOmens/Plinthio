// Intro and credits ranges, for the player's Skip Intro / Skip Credits buttons and for Up next
// when the credits start.
//
// Where they come from, first match wins for the whole title:
//   1. An editor: set by hand in the player (markers_source 'manual'), or copied from another
//      episode of the season ('copied'). Rows in intro_credit_markers; none at all means the
//      editor said this one has neither.
//   2. The file's own chapters, when they're named like an intro or credits ("Opening",
//      "Intro", "Ending", "End Credits", "OP", "ED", …).
// Rows from before markers_source existed (set through the API) count as by hand.
import { VIDEO_MEDIA_TYPES } from '../config/mediaTypes.js';
import { cachedFileChapters } from './chapters.js';

export const MARKER_TYPES = ['intro', 'credits'];
export const SEASON_TYPES = ['show', 'anime'];

// Chapter names, compared after folding case and accents and dropping numbers and punctuation
// ("OP1", "Opening 2", "Générique de fin"). Whole names only: "Opening Scene" is the story.
const INTRO_NAMES = new Set([
  'intro', 'intro credits', 'intro song', 'intro theme', 'opening', 'op', 'opening credits',
  'opening titles', 'opening theme', 'opening song', 'opening sequence', 'title sequence',
  'titles', 'main title', 'main titles', 'theme', 'theme song', 'vorspann',
  'generique', 'generique de debut', 'sigla', 'sigla iniziale', 'cabecera', 'abertura',
  'apertura', 'czolowka', 'begintitels'
]);
const CREDITS_NAMES = new Set([
  'credits', 'end credits', 'ending credits', 'closing credits', 'ending', 'ed',
  'ending theme', 'ending song', 'ending sequence', 'outro', 'closing titles',
  'end titles', 'abspann', 'nachspann', 'generique de fin', 'sigla finale', 'creditos',
  'creditos finales', 'creditos finais', 'titoli di coda', 'napisy koncowe', 'aftiteling'
]);

// An intro this long, or starting this late, is a story chapter with a misleading name.
const INTRO_MAX_SECONDS = 300;
const CREDITS_MAX_SECONDS = 900;
const MIN_SECONDS = 5;

export function normalizeChapterName(title) {
  return String(title || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Intro and credits from chapters ([{ title, start, end }], seconds). `duration` is the
 * title's length when known; the last chapter's end otherwise.
 */
export function markersFromChapters(chapters, duration = null) {
  if (!Array.isArray(chapters) || chapters.length < 2) return [];
  const length = Number(duration) > 0 ? Number(duration) : Math.max(...chapters.map((c) => Number(c.end) || 0));
  if (!(length > 0)) return [];
  const sized = chapters
    .map((c) => ({ name: normalizeChapterName(c.title), start: Number(c.start), end: Number(c.end) }))
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end - c.start >= MIN_SECONDS);

  const intro = sized.find((c) => INTRO_NAMES.has(c.name)
    && c.end - c.start <= INTRO_MAX_SECONDS
    && c.start < length * 0.5);
  // The last one: an anime's ending comes after its story, sometimes before a preview.
  const credits = [...sized].reverse().find((c) => CREDITS_NAMES.has(c.name)
    && c.end - c.start <= CREDITS_MAX_SECONDS
    && c.start >= length * 0.5
    && c !== intro);

  const markers = [];
  if (intro) markers.push({ type: 'intro', startSeconds: intro.start, endSeconds: Math.min(intro.end, length) });
  if (credits) markers.push({ type: 'credits', startSeconds: credits.start, endSeconds: Math.min(credits.end, length) });
  return markers;
}

async function storedMarkers(db, itemId) {
  return db.all(
    `SELECT type, start_seconds AS startSeconds, end_seconds AS endSeconds
       FROM intro_credit_markers WHERE item_id = ? ORDER BY start_seconds`,
    [itemId]
  );
}

/** { markers, source }: source is 'manual', 'copied', 'chapters' or null (none found). */
export async function markersFor(db, item) {
  const rows = await storedMarkers(db, item.id);
  if (rows.length || item.markers_source) {
    return { markers: rows, source: item.markers_source || 'manual' };
  }
  if (!VIDEO_MEDIA_TYPES.includes(item.media_type) || item.offloaded_at) return { markers: [], source: null };
  const chapters = await cachedFileChapters(db, item);
  const markers = markersFromChapters(chapters, item.duration);
  return { markers, source: markers.length ? 'chapters' : null };
}

/** Checks a list from a client: [{ type, startSeconds, endSeconds }], one of each type at most. */
export function cleanMarkers(input, duration = null) {
  if (!Array.isArray(input)) return { error: 'markers must be a list' };
  const seen = new Set();
  const markers = [];
  for (const m of input) {
    if (!MARKER_TYPES.includes(m?.type)) return { error: 'Marker type must be intro or credits' };
    if (seen.has(m.type)) return { error: `Only one ${m.type} range per title` };
    seen.add(m.type);
    const start = Number(m.startSeconds);
    const end = Number(m.endSeconds);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || !(end > start)) {
      return { error: 'Marker must end after it starts' };
    }
    if (Number(duration) > 0 && start >= Number(duration)) {
      return { error: 'Marker starts after the end of the video' };
    }
    markers.push({ type: m.type, startSeconds: start, endSeconds: Number(duration) > 0 ? Math.min(end, Number(duration)) : end });
  }
  return { markers };
}

export async function saveMarkers(db, itemId, markers, source) {
  await db.run('DELETE FROM intro_credit_markers WHERE item_id = ?', [itemId]);
  for (const m of markers) {
    await db.run(
      'INSERT INTO intro_credit_markers (item_id, type, start_seconds, end_seconds) VALUES (?, ?, ?, ?)',
      [itemId, m.type, m.startSeconds, m.endSeconds]
    );
  }
  await db.run('UPDATE items SET markers_source = ? WHERE id = ?', [source, itemId]);
}

export async function clearMarkers(db, itemId) {
  await db.run('DELETE FROM intro_credit_markers WHERE item_id = ?', [itemId]);
  await db.run('UPDATE items SET markers_source = NULL WHERE id = ?', [itemId]);
}

/**
 * This episode's ranges on the rest of its season (same series, library and season number).
 * The intro keeps its times; the credits keep their distance from the end, so episodes of
 * different lengths line up. Episodes an editor set by hand are left alone.
 */
export async function copyMarkersToSeason(db, item, markers) {
  if (!SEASON_TYPES.includes(item.media_type) || !item.series || item.volume == null) {
    return { error: 'Only episodes of a series have a season to copy to' };
  }
  const season = Math.floor(Number(item.volume));
  const episodes = await db.all(
    `SELECT i.id, i.duration, i.markers_source,
            EXISTS (SELECT 1 FROM intro_credit_markers m WHERE m.item_id = i.id) AS has_rows
       FROM items i
      WHERE i.series = ? AND i.library_id = ? AND i.id <> ? AND i.volume IS NOT NULL
        AND CAST(i.volume AS INTEGER) = ? AND i.media_type IN (${SEASON_TYPES.map(() => '?').join(', ')})`,
    [item.series, item.library_id, item.id, season, ...SEASON_TYPES]
  );

  const intro = markers.find((m) => m.type === 'intro');
  const credits = markers.find((m) => m.type === 'credits');
  const sourceLength = Number(item.duration) > 0 ? Number(item.duration) : null;
  let copied = 0;
  let skipped = 0;
  for (const ep of episodes) {
    const byHand = ep.markers_source === 'manual' || (ep.has_rows && !ep.markers_source);
    if (byHand) { skipped++; continue; }
    const length = Number(ep.duration) > 0 ? Number(ep.duration) : null;
    const out = [];
    if (intro && (!length || intro.startSeconds < length)) {
      out.push({ ...intro, endSeconds: length ? Math.min(intro.endSeconds, length) : intro.endSeconds });
    }
    if (credits && sourceLength && length) {
      const start = length - (sourceLength - credits.startSeconds);
      const end = length - (sourceLength - credits.endSeconds);
      if (start >= 0 && end > start) out.push({ type: 'credits', startSeconds: start, endSeconds: Math.min(end, length) });
    }
    await saveMarkers(db, ep.id, out, 'copied');
    copied++;
  }
  return { copied, skipped };
}
