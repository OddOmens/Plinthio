import { ref, reactive, computed } from 'vue';
import api from '../api/client';
import { t, locale } from '../i18n';
import { SOURCE_LABELS } from '../utils/externalTitle';
import { isVideo } from '../utils/mediaVocab';

// Some searches leave things out: Open Library's the description, Audible's the ISBN and
// tidier genres (from Audnexus), Comic Vine's the creators. loadDetails fetches the rest and
// fills in only what the result is missing.
const DETAIL_SOURCES = new Set(['open-library', 'audible', 'comicvine']);
const needsDetails = (r) => (r.source === 'open-library' && !r.overview) || (r.source === 'comicvine' && !r.author);
// How many results get their missing details fetched right after a search.
const DETAILS_PREFETCH = 5;

export function hasValue(value) {
  return Array.isArray(value) ? value.length > 0 : value != null && value !== '';
}

export function resultKey(result) {
  return `${result.source}-${result.externalId}`;
}

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || source;
}

// A book is found by title and author: a title alone brings up every summary and study
// guide of it first.
export function defaultQuery(item, { many = false } = {}) {
  if (!item) return '';
  if ((item.media_type === 'book' || item.media_type === 'audiobook') && !many && item.title) {
    const author = item.author && item.author !== 'Unknown Author' ? item.author.split(',')[0].trim() : '';
    return author ? `${item.title} ${author}` : item.title;
  }
  return item.cleanTitle || item.series || item.title || '';
}

/**
 * Provider search for the metadata editor: GET /metadata/search, plus the details some
 * sources leave out. `context()` gives { mediaType, language } at search time.
 */
export function useMetadataSearch(context) {
  const query = ref('');
  const year = ref('');
  const results = ref([]);
  const notices = ref([]);
  const searching = ref(false);
  const hasSearched = ref(false);
  const errorMessage = ref('');
  const searchedAs = ref('');
  // Cover links that failed to load: their result shows the placeholder and offers no cover.
  const brokenCovers = reactive(new Set());
  const loadingDetails = reactive(new Set());
  let detailRequests = new Map();
  let requestId = 0;

  const mediaType = computed(() => context().mediaType);
  const providerLabel = computed(() => {
    switch (mediaType.value) {
      case 'manga': return 'MangaDex / AniList / Comic Vine';
      case 'book': return 'Open Library / Google Books';
      case 'audiobook': return 'Audible';
      case 'movie': return 'TMDB';
      case 'show': return 'TMDB / TVmaze';
      case 'anime': return 'TMDB / AniList / TVmaze';
      default: return t('metadata.edit.externalSources');
    }
  });
  const showYear = computed(() => isVideo(mediaType.value));

  function hasCover(result) {
    return !!result?.coverUrl && !brokenCovers.has(result.coverUrl);
  }

  function noticeText(notice) {
    const provider = sourceLabel(notice.provider);
    if (notice.reason === 'quota' && notice.keyed) return t('metadata.edit.notices.keyQuota', { provider });
    if (notice.reason === 'quota' && notice.provider === 'google-books') return t('metadata.edit.notices.googleQuota');
    if (notice.reason === 'quota') return t('metadata.edit.notices.busy', { provider });
    if (notice.reason === 'rejected' && notice.keyed) return t('metadata.edit.notices.keyRejected', { provider });
    return t('metadata.edit.notices.unavailable', { provider });
  }

  function loadDetails(result) {
    const key = resultKey(result);
    if (!DETAIL_SOURCES.has(result.source)) return Promise.resolve();
    if (!detailRequests.has(key)) {
      const requests = detailRequests;
      loadingDetails.add(key);
      requests.set(key, api.get('/metadata/details', {
        params: {
          source: result.source,
          externalId: result.externalId,
          isbn: result.publisher ? undefined : result.isbn || undefined,
          region: result.region || undefined
        }
      })
        .then((res) => {
          for (const [field, value] of Object.entries(res.data.details || {})) {
            if (hasValue(value) && !hasValue(result[field])) result[field] = value;
          }
        })
        .catch(() => {})
        .finally(() => { if (requests === detailRequests) loadingDetails.delete(key); }));
    }
    return detailRequests.get(key);
  }

  async function search() {
    const q = query.value.trim();
    const { mediaType: type, language } = context();
    if (!q || !type) return;
    // Enter can start another search mid-search; only the latest one's results are shown.
    const id = ++requestId;
    searching.value = true;
    errorMessage.value = '';
    searchedAs.value = '';
    notices.value = [];
    results.value = [];
    detailRequests = new Map();
    loadingDetails.clear();
    try {
      const res = await api.get('/metadata/search', {
        params: {
          mediaType: type,
          query: q,
          year: String(year.value || '').trim() || undefined,
          // Which edition Open Library brings along: the book's language, else the reader's.
          language: type === 'book' || type === 'audiobook' ? (language || locale.value) : undefined
        },
        timeout: 30000
      });
      if (id !== requestId) return;
      results.value = res.data.results || [];
      searchedAs.value = res.data.searchedAs || '';
      notices.value = res.data.notices || [];
      results.value.filter(needsDetails).slice(0, DETAILS_PREFETCH).forEach(loadDetails);
    } catch (err) {
      if (id !== requestId) return;
      results.value = [];
      errorMessage.value = err.response?.data?.error || t('editor.identify.failed');
    } finally {
      if (id === requestId) {
        searching.value = false;
        hasSearched.value = true;
      }
    }
  }

  function reset(item, { many = false } = {}) {
    requestId++;
    searching.value = false;
    query.value = defaultQuery(item, { many });
    year.value = (item?.release_date ? String(item.release_date).slice(0, 4) : item?.detectedYear) || '';
    results.value = [];
    notices.value = [];
    hasSearched.value = false;
    errorMessage.value = '';
    searchedAs.value = '';
  }

  return {
    query, year, results, notices, searching, hasSearched, errorMessage, searchedAs,
    brokenCovers, loadingDetails, providerLabel, showYear,
    hasCover, noticeText, loadDetails, search, reset
  };
}
