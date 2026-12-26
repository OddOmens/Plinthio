<template>
  <!-- One search box for a library filled by hand: titles on the server, then titles outside it
       (TMDB, books…). Each one says whether it's in the library already, and a tap adds it or
       takes it out again. Editors can also add an outside title as one they've watched or read. -->
  <div class="flex flex-col gap-4">
    <label class="relative block">
      <span class="sr-only">{{ $t('lists.search.placeholder') }}</span>
      <Search class="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
      <input
        ref="inputEl"
        v-model="query"
        type="search"
        :placeholder="$t('lists.search.placeholder')"
        class="w-full h-10 pl-9 pr-3 rounded-xl bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
      />
    </label>

    <section v-if="query.trim().length >= 2" class="flex flex-col gap-2" :aria-label="$t('lists.search.onServer')">
      <h3 class="text-xs font-semibold text-foreground flex items-center gap-1.5">
        <HardDrive class="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
        {{ $t('lists.search.onServer') }}
        <Loader2 v-if="serverSearching" class="w-3.5 h-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
      </h3>
      <p v-if="serverError" class="text-xs text-destructive">{{ serverError }}</p>
      <p v-else-if="serverSearched && !serverSearching && !serverResults.length" class="text-xs text-muted-foreground">{{ $t('lists.search.noServerResults') }}</p>
      <ul v-if="serverResults.length" class="flex flex-col divide-y divide-border/60 border border-border rounded-xl overflow-hidden bg-background/40 list-none m-0 p-0">
        <li v-for="row in serverResults" :key="row.key" class="flex items-center gap-3 p-3">
          <img v-if="row.cover" :src="row.cover" alt="" loading="lazy" class="w-10 h-[60px] rounded object-cover bg-muted flex-shrink-0 border border-border/60" @error="($event.target.style.visibility = 'hidden')" />
          <div class="flex-1 min-w-0">
            <p class="text-sm font-medium text-foreground truncate">{{ row.title }}</p>
            <p class="text-xs text-muted-foreground truncate">{{ row.subtitle }}</p>
          </div>
          <button
            type="button"
            :aria-pressed="String(!!serverEntry(row))"
            :disabled="busy.has(row.key)"
            :title="serverEntry(row) ? $t('lists.search.removeHint') : undefined"
            @click="toggleServer(row)"
            class="h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1 transition disabled:opacity-50 flex-shrink-0 whitespace-nowrap"
            :class="serverEntry(row) ? 'bg-primary/15 text-primary hover:bg-destructive/15 hover:text-destructive' : 'bg-primary text-primary-foreground'"
          >
            <Check v-if="serverEntry(row)" class="w-3.5 h-3.5" aria-hidden="true" />
            <Plus v-else class="w-3.5 h-3.5" aria-hidden="true" />
            {{ serverEntry(row) ? $t('lists.search.added') : $t('common.add') }}
          </button>
        </li>
      </ul>
    </section>

    <section v-if="query.trim().length >= 2" class="flex flex-col gap-2" :aria-label="$t('lists.search.notOnServer')">
      <h3 class="text-xs font-semibold text-foreground flex items-center gap-1.5">
        <Globe class="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
        {{ $t('lists.search.notOnServer') }}
      </h3>
      <ExternalTitleSearch :search-types="searchTypes" :text="query">
        <template #action="{ result, mediaType }">
          <div class="flex flex-wrap items-center justify-end gap-1.5">
            <span v-if="tracked.has(resultKey(result))" class="h-8 px-2 rounded-lg text-xs font-medium text-emerald-500 flex items-center gap-1 whitespace-nowrap">
              <CheckCircle2 class="w-3.5 h-3.5" aria-hidden="true" /> {{ trackedLabel(mediaType) }}
            </span>
            <button
              v-else-if="canTrack(result, mediaType)"
              type="button"
              :disabled="busy.has(resultKey(result))"
              :title="$t('lists.tracked.hint')"
              @click="track(result, mediaType)"
              class="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold flex items-center gap-1 transition disabled:opacity-50 whitespace-nowrap"
            >
              <History class="w-3.5 h-3.5" aria-hidden="true" /> {{ trackLabel(mediaType) }}
            </button>
            <button
              type="button"
              :aria-pressed="String(!!externalEntry(result))"
              :disabled="busy.has(resultKey(result))"
              :title="externalEntry(result) ? $t('lists.search.removeHint') : undefined"
              @click="toggleExternal(result, mediaType)"
              class="h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1 transition disabled:opacity-50 whitespace-nowrap"
              :class="externalEntry(result) ? 'bg-primary/15 text-primary hover:bg-destructive/15 hover:text-destructive' : 'bg-primary text-primary-foreground'"
            >
              <Check v-if="externalEntry(result)" class="w-3.5 h-3.5" aria-hidden="true" />
              <Plus v-else class="w-3.5 h-3.5" aria-hidden="true" />
              {{ externalEntry(result) ? $t('lists.search.added') : $t('common.add') }}
            </button>
          </div>
        </template>
      </ExternalTitleSearch>
    </section>

    <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { Search, Plus, Check, CheckCircle2, Loader2, HardDrive, Globe, History } from '@lucide/vue';
import api from '../../api/client';
import ExternalTitleSearch from '../ExternalTitleSearch.vue';
import { coverUrl } from '../../utils/cover';
import { externalTitlePayload } from '../../utils/externalTitle';
import { MEDIA_TYPE_LABELS } from '../../constants/media';
import { trackVerb, trackDone, TRACKABLE } from './tracking';
import { t } from '../../i18n';

const props = defineProps({
  listId: { type: String, required: true },
  // The library's entries as GET /collections/:id gives them.
  entries: { type: Array, required: true },
  // Media types it takes (empty: any), and what to search outside the server.
  mediaTypes: { type: Array, default: () => [] },
  searchTypes: { type: Array, required: true },
  // Admins and editors: "Watched it" / "Read it" for outside titles.
  allowTracking: { type: Boolean, default: false }
});
const emit = defineEmits(['changed']);

const inputEl = ref(null);
const query = ref('');
const error = ref('');
const busy = ref(new Set());
const tracked = ref(new Set());

function setBusy(key, on) {
  const next = new Set(busy.value);
  if (on) next.add(key);
  else next.delete(key);
  busy.value = next;
}

// ─── On the server ──────────────────────────────────────────────────────────
const serverResults = ref([]);
const serverSearching = ref(false);
const serverSearched = ref(false);
const serverError = ref('');
let serverTimer = null;
let serverRequest = 0;

// Episodes and volumes fold into their show or series, which goes in as its first one.
function groupResults(items) {
  const rows = new Map();
  for (const item of items) {
    if (item.media_type === 'music' || item.media_type === 'podcast') continue;
    if (props.mediaTypes.length && !props.mediaTypes.includes(item.media_type)) continue;
    const grouped = item.media_type !== 'movie' && item.series;
    const key = grouped ? `s:${item.library_id}:${item.media_type}:${item.series}` : `i:${item.id}`;
    const existing = rows.get(key);
    if (existing && (existing.item.volume ?? Infinity) <= (item.volume ?? Infinity)) continue;
    rows.set(key, {
      key,
      item,
      grouped: !!grouped,
      title: grouped ? item.series : item.title,
      subtitle: [MEDIA_TYPE_LABELS[item.media_type], (item.release_date || '').slice(0, 4) || item.author].filter(Boolean).join(' · '),
      cover: coverUrl(item, { width: 120 })
    });
  }
  return [...rows.values()].slice(0, 20);
}

async function searchServer(text) {
  const id = ++serverRequest;
  serverSearching.value = true;
  serverError.value = '';
  try {
    const [byTitle, bySeries] = await Promise.all(['title', 'series'].map((searchIn) =>
      api.get('/items', { params: { search: text, searchIn, limit: 40 } })));
    if (id !== serverRequest) return;
    const seen = new Set();
    const items = [...(byTitle.data.items || []), ...(bySeries.data.items || [])].filter((i) => !seen.has(i.id) && seen.add(i.id));
    serverResults.value = groupResults(items);
  } catch (err) {
    if (id !== serverRequest) return;
    serverResults.value = [];
    serverError.value = t('lists.search.failed');
  } finally {
    if (id === serverRequest) {
      serverSearching.value = false;
      serverSearched.value = true;
    }
  }
}

watch(query, (value) => {
  clearTimeout(serverTimer);
  const text = value.trim();
  if (text.length < 2) {
    serverRequest++;
    serverResults.value = [];
    serverSearched.value = false;
    serverSearching.value = false;
    return;
  }
  serverTimer = setTimeout(() => searchServer(text), 250);
});

// The entry that has this server title (or, for a show or series, any of its episodes).
function serverEntry(row) {
  return props.entries.find((e) => e.kind === 'item' && (
    e.item.id === row.item.id ||
    (row.grouped && e.item.series === row.item.series && e.item.library_id === row.item.library_id && e.item.media_type === row.item.media_type)
  )) || null;
}

async function toggleServer(row) {
  if (busy.value.has(row.key)) return;
  setBusy(row.key, true);
  error.value = '';
  try {
    const entry = serverEntry(row);
    if (entry) await api.delete(`/collections/${props.listId}/items/${entry.id}`);
    else await api.post(`/collections/${props.listId}/items`, { itemId: row.item.id });
    emit('changed');
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.errors.addTitle');
  } finally {
    setBusy(row.key, false);
  }
}

// ─── Outside the server ─────────────────────────────────────────────────────
const resultKey = (result) => `x:${result.source}:${result.externalId}`;

function externalEntry(result) {
  return props.entries.find((e) => e.kind === 'external' && e.external.source === result.source && String(e.external.external_id) === String(result.externalId)) || null;
}

async function toggleExternal(result, mediaType) {
  const key = resultKey(result);
  if (busy.value.has(key)) return;
  setBusy(key, true);
  error.value = '';
  try {
    const entry = externalEntry(result);
    if (entry) await api.delete(`/collections/${props.listId}/external/${entry.id}`);
    else await api.post(`/collections/${props.listId}/external`, externalTitlePayload(result, mediaType));
    emit('changed');
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.errors.addTitle');
  } finally {
    setBusy(key, false);
  }
}

const canTrack = (result, mediaType) => props.allowTracking && TRACKABLE(mediaType, result.source);
const trackLabel = (mediaType) => trackVerb(mediaType);
const trackedLabel = (mediaType) => trackDone(mediaType);

async function track(result, mediaType) {
  const key = resultKey(result);
  if (busy.value.has(key)) return;
  setBusy(key, true);
  error.value = '';
  try {
    const entry = externalEntry(result);
    await api.post('/tracked', {
      ...externalTitlePayload(result, mediaType),
      listId: props.listId,
      replaceEntryId: entry?.id || undefined
    });
    tracked.value = new Set(tracked.value).add(key);
    emit('changed');
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.tracked.failed');
  } finally {
    setBusy(key, false);
  }
}

const focus = () => inputEl.value?.focus();
onMounted(focus);
onBeforeUnmount(() => clearTimeout(serverTimer));
defineExpose({ focus });
</script>
