<template>
  <div class="flex flex-col gap-3">
    <form v-if="!driven || searchTypes.length > 1" @submit.prevent="search" class="flex flex-wrap items-center gap-2" :class="stacked ? '' : 'md:flex-nowrap'">
      <div v-if="searchTypes.length > 1" class="flex rounded-xl bg-secondary p-1 basis-full min-w-0 overflow-x-auto no-scrollbar" :class="stacked ? '' : 'md:basis-auto md:flex-shrink-0'">
        <button
          v-for="type in searchTypes"
          :key="type.id"
          type="button"
          @click="activeType = type.id"
          class="h-8 px-3 rounded-lg text-xs font-medium transition whitespace-nowrap flex-shrink-0"
          :class="activeType === type.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
        >
          {{ typeLabel(type) }}
        </button>
      </div>
      <div v-if="!driven" class="relative flex-1 min-w-0">
        <Search class="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref="inputEl"
          v-model="query"
          type="search"
          :placeholder="placeholder"
          class="w-full h-10 pl-9 pr-3 rounded-xl bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </div>
      <button
        v-if="!driven"
        type="submit"
        :disabled="!query.trim() || searching"
        class="h-10 px-3 sm:px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50 transition flex items-center gap-2 flex-shrink-0"
      >
        <!-- An arrow on phones leaves the search box room for its whole placeholder. -->
        <Loader2 v-if="searching" class="w-4 h-4 animate-spin" aria-hidden="true" />
        <ArrowRight v-else class="w-4 h-4 sm:hidden" aria-hidden="true" />
        <span class="sr-only sm:not-sr-only">{{ $t('common.search') }}</span>
      </button>
    </form>

    <p v-if="driven && searching" class="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 class="w-3.5 h-3.5 animate-spin" aria-hidden="true" />{{ $t('common.search') }}</p>
    <p v-if="error" class="text-xs text-destructive">{{ error }}</p>

    <div v-if="searched && !searching && results.length === 0 && !error" class="py-6 text-center text-xs text-muted-foreground">
      {{ $t('requests.search.noResults', { query: lastQuery }) }}
    </div>

    <div v-if="results.length" class="flex flex-col divide-y divide-border/60 border border-border rounded-xl overflow-hidden bg-background/40">
      <MetadataResultCard
        v-for="result in results"
        :key="`${result.source}:${result.externalId}`"
        :result="result"
        variant="row"
      >
        <template #actions>
          <slot name="action" :result="result" :media-type="lastType" />
        </template>
      </MetadataResultCard>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, computed, onBeforeUnmount } from 'vue';
import { Search, Loader2, ArrowRight } from '@lucide/vue';
import api from '../api/client';
import { t, te } from '../i18n';
import MetadataResultCard from './metadata/MetadataResultCard.vue';

// Searches the same external metadata providers used to link metadata to library items
// (TMDB, MangaDex, Google Books, Open Library). What to do with a result is up to the
// parent, through the `action` slot.
const props = defineProps({
  // [{ id: mediaType, label, provider? }] — `provider` overrides the media type sent to the
  // search API when the type has no provider of its own (audiobooks search books).
  searchTypes: { type: Array, required: true },
  // Given, the parent's own search box drives this one: no box of its own, and it searches a
  // moment after typing stops.
  text: { type: String, default: null },
  // The kinds above the search box rather than beside it, for a narrow dialog.
  stacked: { type: Boolean, default: false }
});
const driven = computed(() => props.text !== null);

const query = ref('');
const lastQuery = ref('');
const activeType = ref(props.searchTypes[0]?.id);
const lastType = ref(activeType.value);
const results = ref([]);
const searching = ref(false);
const searched = ref(false);
const error = ref('');
const inputEl = ref(null);

// Media types read from common.mediaTypes; anything else keeps the label it was given.
function typeLabel(type) {
  return te(`common.mediaTypes.${type.id}`) ? t(`common.mediaTypes.${type.id}`) : type.label;
}

// A whole sentence per type: lower-casing a label doesn't work in every language.
const placeholder = computed(() => {
  const id = activeType.value;
  return te(`requests.search.placeholder.${id}`)
    ? t(`requests.search.placeholder.${id}`)
    : t('requests.search.placeholder.titles');
});

let requestId = 0;

watch(() => props.searchTypes, (types) => {
  // A search still running for the old types is dropped.
  requestId++;
  searching.value = false;
  activeType.value = types[0]?.id;
  results.value = [];
  searched.value = false;
  error.value = '';
});

watch(activeType, () => {
  if (lastQuery.value) search();
});

let typingTimer = null;
watch(() => props.text, (value) => {
  if (value === null) return;
  query.value = value;
  clearTimeout(typingTimer);
  if (value.trim().length < 2) {
    requestId++;
    results.value = [];
    searched.value = false;
    searching.value = false;
    return;
  }
  typingTimer = setTimeout(search, 600);
}, { immediate: true });
onBeforeUnmount(() => clearTimeout(typingTimer));

async function search() {
  const q = query.value.trim();
  if (!q) return;

  const type = props.searchTypes.find((s) => s.id === activeType.value);
  // Switching type mid-search starts another; only the latest one's results are shown.
  const id = ++requestId;
  searching.value = true;
  error.value = '';
  try {
    const res = await api.get('/metadata/search', {
      params: { mediaType: type?.provider || type?.id, query: q }
    });
    if (id !== requestId) return;
    results.value = res.data.results || [];
    lastType.value = type?.id;
  } catch (err) {
    if (id !== requestId) return;
    results.value = [];
    error.value = err.response?.data?.error || t('requests.search.failed');
  } finally {
    if (id === requestId) {
      searching.value = false;
      searched.value = true;
      lastQuery.value = q;
    }
  }
}

defineExpose({ focus: () => inputEl.value?.focus() });
</script>
