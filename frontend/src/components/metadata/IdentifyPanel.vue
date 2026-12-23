<template>
  <div class="flex flex-col gap-3">
    <p class="text-xs text-muted-foreground">{{ $t('editor.identify.intro', { provider: providerLabel }) }}</p>

    <form class="flex gap-2" @submit.prevent="search">
      <label :for="`${uid}-q`" class="sr-only">{{ $t('editor.identify.queryLabel') }}</label>
      <input
        :id="`${uid}-q`"
        v-model="query"
        type="search"
        :placeholder="$t('metadata.edit.searchPlaceholder')"
        :disabled="disabled"
        class="field flex-1 min-w-0"
      />
      <template v-if="showYear">
        <label :for="`${uid}-y`" class="sr-only">{{ $t('metadata.edit.year') }}</label>
        <input
          :id="`${uid}-y`"
          v-model="year"
          inputmode="numeric"
          :placeholder="$t('metadata.edit.year')"
          :title="$t('metadata.edit.yearHint')"
          :disabled="disabled"
          class="field w-20 text-center"
        />
      </template>
      <button type="submit" class="btn btn-secondary flex-shrink-0" :disabled="disabled || searching || !query.trim()">
        <Loader2 v-if="searching" class="w-3.5 h-3.5 animate-spin" />
        <SearchIcon v-else class="w-3.5 h-3.5" />
        <span>{{ $t('common.search') }}</span>
      </button>
    </form>

    <p v-if="appliedNote" class="text-xs rounded-lg px-3 py-2 bg-primary/10 text-foreground flex items-start gap-2" role="status">
      <CheckCircle2 class="w-3.5 h-3.5 mt-px text-primary flex-shrink-0" />
      <span>{{ appliedNote }}</span>
    </p>

    <div v-if="searching" class="py-6 text-center text-xs text-muted-foreground">
      {{ $t('metadata.edit.searchingProvider', { provider: providerLabel }) }}
    </div>
    <p v-else-if="errorMessage" class="py-3 text-center text-xs text-destructive" role="alert">{{ errorMessage }}</p>
    <p v-else-if="hasSearched && results.length === 0" class="py-6 text-center text-xs text-muted-foreground">
      {{ $t('metadata.edit.noResults') }}
    </p>

    <p v-if="searchedAs && hasSearched && !searching" class="text-[11px] text-muted-foreground/70 text-center">
      <I18nT keypath="metadata.edit.searchedAs" tag="">
        <template #query><span class="font-mono">{{ searchedAs }}</span></template>
      </I18nT>
    </p>

    <p
      v-for="notice in (searching ? [] : notices)"
      :key="notice.provider"
      class="text-[12px] leading-snug text-amber-700 dark:text-amber-400 bg-amber-500/10 rounded-lg px-3 py-2"
    >
      {{ noticeText(notice) }}
    </p>

    <div class="flex flex-col gap-2.5">
      <MetadataResultCard
        v-for="result in results"
        :key="resultKey(result)"
        :result="result"
        :media-type="mediaType"
        :cover-broken="!hasCover(result) && !!result.coverUrl"
        :loading-details="loadingDetails.has(resultKey(result))"
        :selected="comparing === resultKey(result)"
        @cover-error="brokenCovers.add($event)"
      >
        <div class="flex flex-wrap gap-2 pt-2 border-t border-border/50">
          <button type="button" class="btn btn-primary h-8" :disabled="disabled" @click="useAll(result)">
            {{ $t('editor.identify.useAll') }}
          </button>
          <button
            type="button"
            class="btn btn-secondary h-8"
            :disabled="disabled || opening === resultKey(result)"
            :aria-expanded="String(comparing === resultKey(result))"
            @click="toggleCompare(result)"
          >
            <Loader2 v-if="opening === resultKey(result)" class="w-3.5 h-3.5 animate-spin" />
            {{ $t('editor.identify.useMatch') }}
          </button>
        </div>
        <MatchCompare
          v-if="comparing === resultKey(result)"
          :rows="compareRows"
          :poster="comparePoster"
          :selected="selection"
          :source="sourceLabel(result.source)"
          :episodes="episodes && result.source === 'tmdb'"
          @apply="applySelected(result)"
          @cancel="comparing = null"
        />
      </MetadataResultCard>
    </div>
  </div>
</template>

<script setup>
import { ref, shallowRef, reactive, computed, useId } from 'vue';
import { Search as SearchIcon, Loader2, CheckCircle2 } from '@lucide/vue';
import I18nT from '../../i18n/I18nT.vue';
import { t } from '../../i18n';
import MetadataResultCard from './MetadataResultCard.vue';
import MatchCompare from './MatchCompare.vue';
import { resultKey, sourceLabel, hasValue } from '../../composables/useMetadataSearch';
import { normalizeValue } from '../../composables/useMetadataEditor';

// Find the title at a provider and take its details: all of them ("Use all"), or field by
// field against what's there now ("Use this match"). Nothing is saved until Save.
const props = defineProps({
  search: { type: Object, required: true },
  mediaType: { type: String, default: '' },
  fields: { type: Array, required: true },
  labels: { type: Object, required: true },
  form: { type: Object, required: true },
  mixed: { type: Object, required: true },
  lockState: { type: Function, required: true },
  poster: { type: Object, default: () => ({ current: null, missing: true }) },
  // No synopsis yet: probably never matched, so a match's values are taken over by default.
  unidentified: { type: Boolean, default: false },
  episodes: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false }
});
const emit = defineEmits(['apply']);

const uid = useId();
const {
  query, year, results, notices, searching, hasSearched, errorMessage, searchedAs,
  brokenCovers, loadingDetails, providerLabel, showYear, hasCover, noticeText, loadDetails
} = props.search;
const search = () => props.search.search();

// Editor field ← result key.
const RESULT_FIELDS = [
  ['title', 'title'], ['author', 'author'], ['artists', 'artists'], ['series', 'series'],
  ['volume', 'seriesNumber'], ['releaseDate', 'releaseDate'], ['status', 'status'],
  ['publisher', 'publisher'], ['isbn', 'isbn'], ['language', 'language'], ['genres', 'genres'],
  ['themes', 'themes'], ['description', 'overview']
];

const comparing = ref(null);
const opening = ref(null);
const selection = reactive({});
const appliedNote = ref('');
const compareResult = shallowRef(null);

function incomingFields(result) {
  const shown = new Set(props.fields);
  return RESULT_FIELDS
    .filter(([name, key]) => shown.has(name) && hasValue(result[key]))
    .map(([name, key]) => ({ name, value: normalizeValue(name, result[key]) }))
    .filter(({ value }) => value !== null);
}

// Locked, or typed in this editor: kept unless someone ticks it.
const isProtected = (name) => !!props.lockState(name).locked;

const compareRows = computed(() => {
  if (!compareResult.value) return [];
  return incomingFields(compareResult.value)
    .map(({ name, value }) => {
      const current = normalizeValue(name, props.form[name]);
      return {
        name,
        label: props.labels[name],
        current,
        mixed: !!props.mixed[name] && current === null,
        incoming: value,
        locked: isProtected(name)
      };
    })
    .filter((row) => row.incoming !== row.current);
});

const comparePoster = computed(() => {
  const result = compareResult.value;
  if (!result || !hasCover(result)) return null;
  return { current: props.poster.current, incoming: result.coverUrl, locked: isProtected('cover') };
});

async function toggleCompare(result) {
  const key = resultKey(result);
  if (comparing.value === key) {
    comparing.value = null;
    return;
  }
  opening.value = key;
  await loadDetails(result);
  opening.value = null;
  compareResult.value = result;
  for (const name of Object.keys(selection)) delete selection[name];
  comparing.value = key;
  appliedNote.value = '';
  for (const row of compareRows.value) {
    selection[row.name] = !row.locked && (row.current === null || props.unidentified);
  }
  if (comparePoster.value) selection.cover = !comparePoster.value.locked && props.poster.missing;
  selection.syncEpisodes = true;
}

function matchOf(result, syncEpisodes = true) {
  return { source: result.source, externalId: result.externalId, rating: result.rating ?? null, ratingVotes: result.ratingVotes ?? null, syncEpisodes };
}

function coverOf(result) {
  return { url: result.coverUrl, from: { source: result.source, externalId: result.externalId } };
}

function applySelected(result) {
  const values = {};
  for (const row of compareRows.value) if (selection[row.name]) values[row.name] = row.incoming;
  const cover = comparePoster.value && selection.cover ? coverOf(result) : null;
  emit('apply', { values, cover, match: matchOf(result, selection.syncEpisodes !== false) });
  comparing.value = null;
  appliedNote.value = t('editor.identify.applied', { count: Object.keys(values).length + (cover ? 1 : 0) });
}

// The quick way: everything the result has, except fields that are locked.
async function useAll(result) {
  await loadDetails(result);
  const values = {};
  let skipped = 0;
  for (const { name, value } of incomingFields(result)) {
    if (props.lockState(name).locked && !props.lockState(name).pending) skipped++;
    else values[name] = value;
  }
  let cover = null;
  if (hasCover(result)) {
    if (props.lockState('cover').locked && !props.lockState('cover').pending) skipped++;
    else cover = coverOf(result);
  }
  emit('apply', { values, cover, match: matchOf(result) });
  comparing.value = null;
  appliedNote.value = skipped
    ? t('editor.identify.appliedSkipped', { count: Object.keys(values).length + (cover ? 1 : 0), skipped })
    : t('editor.identify.applied', { count: Object.keys(values).length + (cover ? 1 : 0) });
}
</script>
