import { ref, reactive, computed } from 'vue';
import api from '../api/client';
import { t } from '../i18n';
import { isVideo } from '../utils/mediaVocab';

// The editor's fields, by the name POST /metadata/apply takes. `column` is the items column,
// which is also its lock name (items.locked_fields). `single` fields only exist for one title.
export const FIELDS = {
  title: { column: 'title', kind: 'text', single: true },
  series: { column: 'series', kind: 'text' },
  volume: { column: 'volume', kind: 'number', single: true },
  releaseDate: { column: 'release_date', kind: 'text' },
  status: { column: 'status', kind: 'text' },
  ageRating: { column: 'age_rating', kind: 'text' },
  language: { column: 'language', kind: 'text' },
  publisher: { column: 'publisher', kind: 'text' },
  isbn: { column: 'isbn', kind: 'isbn', single: true },
  author: { column: 'author', kind: 'list' },
  artists: { column: 'artists', kind: 'list' },
  description: { column: 'description', kind: 'text' },
  genres: { column: 'genres', kind: 'list' },
  themes: { column: 'themes', kind: 'list' }
};
const FIELD_NAMES = Object.keys(FIELDS);
// Edited as chips; the rest are plain text.
const CHIP_FIELDS = new Set(['artists', 'genres', 'themes']);

export const TABS = [
  { id: 'details', fields: ['title', 'series', 'volume', 'releaseDate', 'status', 'ageRating', 'language', 'publisher', 'isbn'] },
  { id: 'people', fields: ['author', 'artists'] },
  { id: 'description', fields: ['description'] },
  { id: 'tags', fields: ['genres', 'themes'] },
  { id: 'artwork', fields: ['cover'] },
  { id: 'identify', fields: [] }
];

export const AGE_RATINGS = ['Everyone', 'Teen', 'Mature', 'Explicit'];

const columnOf = (name) => FIELDS[name]?.column || name;
// The `locks` request uses the editor's names; 'cover' is its own.
const lockRequestName = (column) => FIELD_NAMES.find((name) => FIELDS[name].column === column) || column;

/**
 * One canonical string (or null) per field, so '' and null, " a, b" and ["a", "b"], and
 * "978-0-12" and "978012" compare equal. Changed fields are the ones whose canonical value
 * moved; only those are sent.
 */
export function normalizeValue(name, value) {
  if (value == null) return null;
  const kind = FIELDS[name]?.kind || 'text';
  if (kind === 'list') {
    const parts = (Array.isArray(value) ? value : String(value).split(','))
      .map((part) => String(part).trim())
      .filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }
  if (kind === 'number') {
    const text = String(value).trim();
    if (!text) return null;
    const number = Number(text);
    return Number.isFinite(number) ? String(number) : text;
  }
  if (kind === 'isbn') return String(value).replace(/[\s-]/g, '').toUpperCase() || null;
  return String(value).replace(/\r\n/g, '\n').trim() || null;
}

function rowValue(row, name) {
  const value = row?.[columnOf(name)];
  // The scanner's stand-in, not something anyone typed.
  if (name === 'author' && value === 'Unknown Author') return null;
  return normalizeValue(name, value);
}

export function toFormValue(name, normalized) {
  if (CHIP_FIELDS.has(name)) return normalized ? normalized.split(',').map((s) => s.trim()).filter(Boolean) : [];
  return normalized ?? '';
}

export function parseLockList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];
  try {
    const list = JSON.parse(value);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Which fields a title of this type has; `many` leaves out the ones that are each title's own. */
function visibleFields(mediaType, { many = false } = {}) {
  const bookish = mediaType === 'book' || mediaType === 'audiobook';
  return FIELD_NAMES.filter((name) => {
    if (many && FIELDS[name].single) return false;
    // An episode's number is its season and episode, kept in its file name.
    if (name === 'volume') return !!mediaType && !isVideo(mediaType);
    if (name === 'isbn') return mediaType === 'book';
    if (name === 'language') return bookish;
    return true;
  });
}

const DATE_RE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const LANGUAGE_RE = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;
const ISBN_RE = /^(\d{9}[\dX]|\d{13})$/;

async function loadRowsById(ids) {
  const rows = new Array(ids.length);
  let next = 0;
  // A few at a time: a bulk edit can be a hundred titles.
  async function worker() {
    while (next < ids.length) {
      const index = next++;
      rows[index] = (await api.get(`/items/${ids[index]}`)).data.item;
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, ids.length) }, worker));
  return rows.filter(Boolean);
}

const newestStamp = (rows) => rows.reduce((max, row) => ((row.metadata_updated_at || '') > max ? row.metadata_updated_at : max), '') || null;

function conflictFrom(err) {
  const data = err?.response?.data;
  return err?.response?.status === 409 && data?.code === 'P407' ? data : null;
}

/**
 * State and saving for the metadata editor (components/metadata/MetadataEditor.vue).
 *
 * Modes: one title (`item`, no `applyToIds`); a series (`applyToIds` plus `item.series`,
 * loaded as GET /items/series/:name); or any set of titles (`applyToIds` without a series,
 * each loaded by id). Nothing is editable until the current values have loaded, and Save
 * sends only what changed from them, with expectedUpdatedAt so a newer save elsewhere is
 * reported (P407) instead of overwritten.
 */
export function useMetadataEditor(props) {
  const many = computed(() => (props.applyToIds?.length || 0) > 0);
  const seriesMode = computed(() => many.value && !!props.item?.series);
  // The series' name as saved: a rename moves it.
  const seriesName = ref(props.item?.series || '');

  const loading = ref(true);
  const loadError = ref('');
  const rows = ref([]);
  const stamp = ref(null);
  // Empty until loaded, so nothing counts as changed while loading or after a failed load.
  const baseline = reactive({
    values: Object.fromEntries(FIELD_NAMES.map((name) => [name, null])),
    mixed: {},
    locks: {}
  });
  const form = reactive(Object.fromEntries(FIELD_NAMES.map((name) => [name, toFormValue(name, null)])));
  // Locks toggled by hand, by column: only the ones that differ from what saving would do.
  const lockEdits = reactive({});
  // A poster waiting for Save: { kind: 'file', file, preview } or { kind: 'url', url, from }.
  const artwork = ref(null);
  // The provider result chosen in Identify: { source, externalId, rating, ratingVotes, syncEpisodes }.
  const match = ref(null);

  const saveState = ref('');
  const saveError = ref('');
  const warnings = ref([]);
  const conflict = ref(null);
  const reloadedAfterConflict = ref(false);

  const mediaType = computed(() => {
    if (!many.value) return rows.value[0]?.media_type || props.item?.media_type || null;
    if (seriesMode.value && props.item?.media_type) return props.item.media_type;
    const types = new Set(rows.value.map((row) => row.media_type));
    return types.size === 1 ? [...types][0] : null;
  });
  const fields = computed(() => visibleFields(mediaType.value, { many: many.value }));
  const current = computed(() => (many.value ? null : rows.value[0] || null));

  function setBaseline(fresh, { keepEdits = false } = {}) {
    const kept = keepEdits ? dirtyFields.value.map((name) => [name, form[name]]) : [];
    rows.value = fresh;
    for (const name of FIELD_NAMES) {
      const values = fresh.map((row) => rowValue(row, name));
      const uniform = values.every((value) => value === values[0]);
      baseline.values[name] = uniform ? values[0] ?? null : null;
      baseline.mixed[name] = !uniform;
      form[name] = toFormValue(name, baseline.values[name]);
    }
    for (const column of [...FIELD_NAMES.map(columnOf), 'cover']) {
      const lockedOn = fresh.filter((row) => parseLockList(row.locked_fields).includes(column)).length;
      baseline.locks[column] = lockedOn === 0 ? 'none' : lockedOn === fresh.length ? 'all' : 'some';
    }
    for (const [name, value] of kept) form[name] = value;
    if (!keepEdits) {
      for (const key of Object.keys(lockEdits)) delete lockEdits[key];
      clearArtwork();
      match.value = null;
    }
    // Before any save a title may have no metadata stamp; updated_at stands in (the server
    // accepts either).
    stamp.value = many.value ? newestStamp(fresh) : fresh[0]?.metadata_updated_at || fresh[0]?.updated_at || null;
  }

  let loadRun = 0;
  async function load({ keepEdits = false } = {}) {
    const run = ++loadRun;
    loading.value = true;
    loadError.value = '';
    try {
      let fresh;
      if (!many.value) {
        fresh = [(await api.get(`/items/${props.item.id}`)).data.item].filter(Boolean);
      } else if (seriesMode.value && seriesName.value) {
        const res = await api.get(`/items/series/${encodeURIComponent(seriesName.value)}`, {
          params: { library: props.item.library_id || undefined, type: props.item.media_type || undefined }
        });
        const ids = new Set(props.applyToIds);
        fresh = (res.data.series?.volumes || []).filter((row) => ids.has(row.id));
      } else {
        // A series that lost its name has no page to load from; its titles load by id.
        fresh = await loadRowsById(props.applyToIds);
      }
      if (run !== loadRun) return false;
      if (!fresh.length) throw new Error(t('editor.loadFailed'));
      setBaseline(fresh, { keepEdits });
      return true;
    } catch (err) {
      if (run !== loadRun) return false;
      loadError.value = err.response?.data?.error || err.message || t('editor.loadFailed');
      return false;
    } finally {
      if (run === loadRun) loading.value = false;
    }
  }

  function isDirty(name) {
    if (name === 'cover') return !!artwork.value;
    const value = normalizeValue(name, form[name]);
    // A field the titles disagree on stays as each one has it until something is typed.
    return baseline.mixed[name] ? value !== null : value !== baseline.values[name];
  }
  const dirtyFields = computed(() => fields.value.filter(isDirty));

  // The lock saving leaves without a toggle: writing a field locks it, else it stays as it is
  // (null when only some of the titles have it).
  function impliedLock(name) {
    const base = baseline.locks[columnOf(name)] || 'none';
    return isDirty(name) ? true : base === 'all' ? true : base === 'none' ? false : null;
  }
  // A toggle that a later edit made match what saving does anyway is neither sent nor counted.
  const activeLockEdits = computed(() => Object.fromEntries(Object.entries(lockEdits)
    .filter(([column, value]) => value !== impliedLock(lockRequestName(column)))));

  // What saving does to a field's lock: an explicit toggle, else writing it locks it.
  function lockState(name) {
    const column = columnOf(name);
    const base = baseline.locks[column] || 'none';
    if (column in activeLockEdits.value) return { locked: lockEdits[column], some: false, toggled: true };
    if (isDirty(name)) return { locked: true, some: false, pending: base !== 'all' };
    return { locked: base !== 'none', some: base === 'some' };
  }

  function toggleLock(name) {
    const column = columnOf(name);
    const state = lockState(name);
    const next = state.some ? false : !state.locked;
    if (next === impliedLock(name)) delete lockEdits[column];
    else lockEdits[column] = next;
  }

  // A TMDB match with nothing else changed still saves its score (and the cast it brings).
  const matchCounts = computed(() => match.value?.source === 'tmdb' && !!match.value.externalId && match.value.rating != null);
  const changeCount = computed(() => dirtyFields.value.length + Object.keys(activeLockEdits.value).length + (artwork.value ? 1 : 0)
    + (matchCounts.value && !dirtyFields.value.length ? 1 : 0));

  const errors = computed(() => {
    const out = {};
    const shown = new Set(fields.value);
    if (shown.has('title') && !many.value && !normalizeValue('title', form.title)) out.title = t('editor.errors.titleRequired');
    if (shown.has('volume') && isDirty('volume')) {
      const value = normalizeValue('volume', form.volume);
      if (value !== null && !(Number(value) >= 0 && Number(value) < 100000)) out.volume = t('editor.errors.number');
    }
    if (shown.has('isbn') && isDirty('isbn')) {
      const value = normalizeValue('isbn', form.isbn);
      if (value !== null && !ISBN_RE.test(value)) out.isbn = t('editor.errors.isbn');
    }
    if (shown.has('language') && isDirty('language')) {
      const value = normalizeValue('language', form.language);
      if (value !== null && !LANGUAGE_RE.test(value)) out.language = t('editor.errors.language');
    }
    return out;
  });
  // Advice, not a reason to refuse: providers write dates in other shapes too.
  const hints = computed(() => {
    const out = {};
    const date = normalizeValue('releaseDate', form.releaseDate);
    if (isDirty('releaseDate') && date && !DATE_RE.test(date)) out.releaseDate = t('editor.errors.date');
    return out;
  });

  const canSave = computed(() => !loading.value && !loadError.value && saveState.value !== 'saving'
    && changeCount.value > 0 && Object.keys(errors.value).length === 0);

  function setArtworkFile(file) {
    clearArtwork();
    artwork.value = { kind: 'file', file, preview: URL.createObjectURL(file) };
  }
  function setArtworkUrl(url, from = null) {
    clearArtwork();
    artwork.value = { kind: 'url', url, preview: url, from };
  }
  function clearArtwork() {
    if (artwork.value?.kind === 'file') URL.revokeObjectURL(artwork.value.preview);
    artwork.value = null;
  }

  function buildPayload() {
    const payload = {};
    for (const name of dirtyFields.value) payload[name] = normalizeValue(name, form[name]);
    const locks = {};
    for (const [column, value] of Object.entries(activeLockEdits.value)) locks[lockRequestName(column)] = value;
    if (Object.keys(locks).length) payload.locks = locks;
    if (stamp.value) payload.expectedUpdatedAt = stamp.value;

    const picked = match.value;
    if (picked?.source === 'tmdb' && picked.externalId) {
      payload.source = 'tmdb';
      payload.externalId = picked.externalId;
      if (picked.rating != null) {
        payload.rating = picked.rating;
        payload.ratingVotes = picked.ratingVotes;
      }
      if (many.value) payload.syncEpisodes = picked.syncEpisodes !== false;
    } else if (picked?.source === 'anilist' && picked.externalId && payloadWrites(payload)) {
      // Kept with the title, so an anime or manga list imported later finds it exactly.
      payload.source = 'anilist';
      payload.externalId = picked.externalId;
      if (picked.malId) payload.malId = picked.malId;
    }
    if (artwork.value?.kind === 'url') {
      payload.coverUrl = artwork.value.url;
      // A Google Books search links a thumbnail; the server fetches the full-size one.
      const from = artwork.value.from;
      if (!many.value && !payload.source && from?.source === 'google-books' && from.externalId) {
        payload.source = from.source;
        payload.externalId = from.externalId;
      }
    }
    return payload;
  }

  // Anything the request would write besides the stamp.
  const payloadWrites = (payload) => Object.keys(payload).some((key) => key !== 'expectedUpdatedAt');

  async function uploadCover(file, targetId) {
    const body = new FormData();
    body.append('cover', file);
    return api.post(`/metadata/cover/${targetId}`, body, { timeout: 60000 });
  }

  // The details were written but the poster wasn't: the host still has to refresh.
  function partly(err, result) {
    err.saved = result;
    return err;
  }

  async function saveOne() {
    const id = rows.value[0].id;
    const payload = buildPayload();
    let item = null;
    if (payloadWrites(payload)) {
      const res = await api.post(`/metadata/apply/${id}`, payload, { timeout: 90000 });
      item = res.data.item;
      if (res.data.coverError) warnings.value.push(t('editor.artwork.failed'));
    }
    const file = artwork.value?.kind === 'file' ? artwork.value.file : null;
    if (file) {
      try {
        item = (await uploadCover(file, id)).data.item || item;
        // An upload always locks the poster; an unlock asked for in the same save comes after.
        if (activeLockEdits.value.cover === false) {
          item = (await api.post(`/metadata/apply/${id}`, { locks: { cover: false } })).data.item || item;
        }
      } catch (err) {
        // The details are saved; the poster stays waiting so Save can try it again.
        if (item) {
          setBaseline([item]);
          setArtworkFile(file);
          throw partly(err, { mode: 'single', item, ids: [id] });
        }
        throw err;
      }
    }
    if (!item) item = (await api.get(`/items/${id}`)).data.item;
    setBaseline([item]);
    return { mode: 'single', item, ids: [id] };
  }

  async function saveMany() {
    const ids = rows.value.map((row) => row.id);
    const payload = buildPayload();
    const renamed = 'series' in payload ? payload.series : undefined;
    const wrote = payloadWrites(payload);
    if (wrote) {
      const res = await api.post('/metadata/apply-series', { ...payload, applyToIds: ids }, { timeout: 120000 });
      if (res.data.coverErrors) warnings.value.push(t('editor.artwork.someFailed', { count: res.data.coverErrors }));
    }
    if (seriesMode.value && renamed !== undefined) seriesName.value = renamed || '';
    const result = () => ({ mode: seriesMode.value ? 'series' : 'bulk', ids, series: seriesMode.value ? seriesName.value || null : undefined });
    const file = artwork.value?.kind === 'file' ? artwork.value.file : null;
    if (file) {
      try {
        if (seriesMode.value && seriesName.value) {
          const body = new FormData();
          body.append('cover', file);
          body.append('series', seriesName.value);
          if (props.item.library_id) body.append('libraryId', props.item.library_id);
          if (props.item.media_type) body.append('mediaType', props.item.media_type);
          await api.post('/metadata/series-cover', body, { timeout: 120000 });
        } else {
          for (const id of ids) await uploadCover(file, id);
        }
        if (activeLockEdits.value.cover === false) {
          await api.post('/metadata/apply-series', { locks: { cover: false }, applyToIds: ids }, { timeout: 120000 });
        }
      } catch (err) {
        if (!wrote) throw err;
        // Reloaded so the fields just written aren't counted as changes; the poster still waits.
        await load();
        setArtworkFile(file);
        throw partly(err, result());
      }
    }
    await load();
    return result();
  }

  async function save() {
    if (!canSave.value) return null;
    saveState.value = 'saving';
    saveError.value = '';
    warnings.value = [];
    conflict.value = null;
    reloadedAfterConflict.value = false;
    try {
      const result = many.value ? await saveMany() : await saveOne();
      saveState.value = 'saved';
      return result;
    } catch (err) {
      const data = conflictFrom(err);
      if (data) {
        conflict.value = { item: data.item || null };
        saveState.value = '';
      } else {
        saveState.value = 'error';
        saveError.value = err.response?.data?.error || err.message || t('editor.saveFailed');
      }
      return err.saved || null;
    }
  }

  // Takes in what changed elsewhere; fields edited here keep their new values.
  async function reloadAfterConflict() {
    const fresh = conflict.value?.item;
    conflict.value = null;
    if (fresh && !many.value) setBaseline([fresh], { keepEdits: true });
    else if (!(await load({ keepEdits: true }))) return;
    reloadedAfterConflict.value = true;
  }

  return {
    many, seriesMode, seriesName, loading, loadError, rows, current, stamp, baseline, form,
    lockEdits, artwork, match, saveState, saveError, warnings, conflict, reloadedAfterConflict,
    mediaType, fields, dirtyFields, changeCount, errors, hints, canSave,
    load, isDirty, lockState, toggleLock, setArtworkFile, setArtworkUrl, clearArtwork, save,
    reloadAfterConflict
  };
}
