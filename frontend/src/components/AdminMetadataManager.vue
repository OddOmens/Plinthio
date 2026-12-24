<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 flex-1 basis-64">
        <h3 class="text-sm font-semibold text-foreground">{{ $t('metadata.manager.title') }}</h3>
        <p class="text-xs text-muted-foreground mt-0.5">{{ $t('metadata.manager.description') }}</p>
      </div>
      <button type="button" @click="fetchItems" :disabled="loading" class="btn btn-secondary">
        <RefreshCw :class="['w-3.5 h-3.5', loading ? 'animate-spin' : '']" />
        {{ loading ? $t('common.loading') : $t('common.refresh') }}
      </button>
    </div>

    <div class="bg-card border border-border rounded-xl p-3 flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <label class="sr-only" :for="`${uid}-library`">{{ $t('metadata.manager.filters.allLibraries') }}</label>
        <select :id="`${uid}-library`" v-model="selectedLibraryId" @change="fetchItems" class="field w-auto">
          <option value="">{{ $t('metadata.manager.filters.allLibraries') }}</option>
          <option v-for="lib in libraries" :key="lib.id" :value="lib.id">{{ lib.name }}</option>
        </select>
        <label class="sr-only" :for="`${uid}-type`">{{ $t('metadata.manager.filters.allMediaTypes') }}</label>
        <select :id="`${uid}-type`" v-model="selectedMediaType" @change="fetchItems" class="field w-auto">
          <option value="">{{ $t('metadata.manager.filters.allMediaTypes') }}</option>
          <option v-for="type in MEDIA_TYPES" :key="type" :value="type">{{ $t(`common.mediaTypes.${type}`) }}</option>
        </select>
        <template v-if="sortSupported">
          <label class="sr-only" :for="`${uid}-sort`">{{ $t('metadata.manager.sort.label') }}</label>
          <select :id="`${uid}-sort`" v-model="sort" @change="fetchItems" class="field w-auto">
            <option value="title">{{ $t('metadata.manager.sort.title') }}</option>
            <option value="added">{{ $t('metadata.manager.sort.added') }}</option>
            <option value="edited">{{ $t('metadata.manager.sort.edited') }}</option>
          </select>
        </template>
        <div class="relative basis-full sm:basis-auto sm:flex-1 sm:min-w-[12rem]">
          <Search class="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            v-model="searchQuery"
            type="search"
            @input="debounceSearch"
            :aria-label="$t('metadata.manager.filters.searchPlaceholder')"
            :placeholder="$t('metadata.manager.filters.searchPlaceholder')"
            class="field pl-8"
          />
        </div>
      </div>

      <div class="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg border border-border overflow-x-auto no-scrollbar self-start max-w-full" role="group" :aria-label="$t('metadata.manager.filters.label')">
        <button
          v-for="pill in pills"
          :key="pill.id"
          type="button"
          @click="setStatusFilter(pill.id)"
          :aria-pressed="String(statusFilter === pill.id)"
          :class="['h-7 px-2.5 rounded-md transition text-[12px] whitespace-nowrap flex-shrink-0', statusFilter === pill.id ? `bg-card font-semibold shadow-sm ${pill.tone}` : 'text-muted-foreground hover:text-foreground']"
        >{{ pill.label }}</button>
      </div>
    </div>

    <div
      v-if="items.length > 0"
      class="bg-muted/40 border border-border/80 rounded-xl px-3.5 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
    >
      <div class="flex items-center gap-3">
        <label class="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            :checked="isAllSelected"
            :indeterminate="isIndeterminate"
            @change="toggleSelectAll"
            class="rounded border-border text-primary focus:ring-primary h-4 w-4"
          />
          <span>{{ $t('metadata.manager.batch.selectAll', { count: items.length }) }}</span>
        </label>
        <span v-if="selectedIds.size > 0" class="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
          {{ $t('metadata.manager.batch.selected', { count: selectedIds.size }) }}
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <label class="flex items-center gap-1.5 text-[12px] text-muted-foreground cursor-pointer select-none" :title="$t('metadata.manager.batch.overwritePostersHint')">
          <input type="checkbox" v-model="batchOverwriteCovers" class="rounded border-border text-primary focus:ring-primary h-3.5 w-3.5" />
          <span>{{ $t('metadata.manager.batch.overwritePosters') }}</span>
        </label>
        <label class="flex items-center gap-1.5 text-[12px] text-muted-foreground cursor-pointer select-none pr-1">
          <input type="checkbox" v-model="batchUseCanonicalTitle" class="rounded border-border text-primary focus:ring-primary h-3.5 w-3.5" />
          <span>{{ $t('metadata.manager.batch.useCanonicalTitle') }}</span>
        </label>

        <button
          type="button"
          @click="openBulkEditor"
          :disabled="selectedIds.size === 0 || processingBatch"
          class="btn btn-secondary h-8"
          :title="$t('metadata.manager.batch.editHint')"
        >
          <Pencil class="w-3.5 h-3.5 text-muted-foreground" />
          <span>{{ $t('metadata.manager.batch.editCount', { count: selectedIds.size }) }}</span>
        </button>

        <button
          type="button"
          @click="setIgnored(statusFilter !== 'ignored')"
          :disabled="selectedIds.size === 0 || processingBatch"
          class="btn btn-secondary h-8"
          :title="statusFilter === 'ignored' ? $t('metadata.manager.batch.unignoreHint') : $t('metadata.manager.batch.ignoreHint')"
        >
          <Bell v-if="statusFilter === 'ignored'" class="w-3.5 h-3.5 text-muted-foreground" />
          <BellOff v-else class="w-3.5 h-3.5 text-muted-foreground" />
          <span>{{ statusFilter === 'ignored' ? $t('metadata.manager.batch.unignoreCount', { count: selectedIds.size }) : $t('metadata.manager.batch.ignoreCount', { count: selectedIds.size }) }}</span>
        </button>

        <button
          type="button"
          @click="batchCleanTitles"
          :disabled="selectedIds.size === 0 || processingBatch"
          class="btn btn-secondary h-8"
          :title="$t('metadata.manager.batch.cleanHint')"
        >
          <Wand2 class="w-3.5 h-3.5 text-amber-500" />
          <span>{{ $t('metadata.manager.batch.cleanCount', { count: selectedIds.size }) }}</span>
        </button>

        <button
          type="button"
          @click="batchMatchMetadata"
          :disabled="selectedIds.size === 0 || processingBatch"
          class="btn btn-primary h-8"
          :title="$t('metadata.manager.batch.findHint')"
        >
          <Sparkles class="w-3.5 h-3.5" />
          <span>{{ $t('metadata.manager.batch.findCount', { count: selectedIds.size }) }}</span>
        </button>
      </div>
    </div>

    <div v-if="processingBatch" class="bg-primary/10 border border-primary/20 rounded-xl p-4 flex flex-col gap-2" role="status">
      <div class="flex items-center justify-between gap-3 text-xs font-medium text-foreground">
        <span class="flex items-center gap-2 min-w-0">
          <Loader2 class="w-4 h-4 animate-spin text-primary flex-shrink-0" />
          <span class="truncate">{{ batchStatusText }}</span>
        </span>
        <span v-if="batchMatching" class="flex items-center gap-2 flex-shrink-0">
          <span class="font-mono text-muted-foreground">{{ $n(batchPercent / 100, { style: 'percent' }) }}</span>
          <button
            type="button"
            @click="stopBatch = true"
            :disabled="stopBatch"
            class="h-7 px-2.5 rounded-md border border-border bg-background hover:bg-muted text-[12px] font-medium disabled:opacity-50"
          >{{ stopBatch ? $t('metadata.manager.batch.stopping') : $t('metadata.manager.batch.stop') }}</button>
        </span>
      </div>
      <div v-if="batchMatching" class="w-full h-1.5 bg-muted rounded-full overflow-hidden">
        <div class="h-full bg-primary transition-all duration-300 rounded-full" :style="{ width: `${batchPercent}%` }" />
      </div>
    </div>

    <div
      v-if="batchSummary && !processingBatch"
      class="rounded-xl border px-4 py-3 flex items-start gap-3 text-xs"
      :class="batchSummary.matched ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-amber-500/30 bg-amber-500/10'"
      role="status"
    >
      <CheckCircle2 v-if="batchSummary.matched" class="w-4 h-4 text-emerald-500 flex-shrink-0 mt-px" />
      <AlertTriangle v-else class="w-4 h-4 text-amber-500 flex-shrink-0 mt-px" />
      <p class="flex-1 text-foreground">
        <I18nT :keypath="batchSummary.stopped ? 'metadata.manager.summary.matchedStopped' : 'metadata.manager.summary.matched'" :params="{ total: batchSummary.total }">
          <template #matched><strong>{{ batchSummary.matched }}</strong></template>
        </I18nT>
        <I18nT v-if="batchSummary.notFound" keypath="metadata.manager.summary.notFound" :params="{ count: batchSummary.notFound }" class="ml-1">
          <template #action><em>{{ $t('metadata.manager.actions.editSearch') }}</em></template>
        </I18nT>
        <I18nT v-if="batchSummary.needsKey" keypath="metadata.manager.summary.needsKey" :params="{ count: batchSummary.needsKey }" class="ml-1">
          <template #where><em>{{ $t('metadata.manager.summary.adminMetadata') }}</em></template>
        </I18nT>
        <span v-if="batchSummary.failed" class="ml-1">{{ $t('metadata.manager.summary.failed', { count: batchSummary.failed }) }}</span>
      </p>
      <button type="button" @click="batchSummary = null" class="text-muted-foreground hover:text-foreground" :aria-label="$t('metadata.manager.dismiss')">
        <X class="w-4 h-4" />
      </button>
    </div>

    <div class="bg-card border border-border rounded-xl overflow-hidden">
      <div v-if="loading && items.length === 0" class="py-16 flex flex-col items-center justify-center gap-2 text-muted-foreground">
        <Loader2 class="w-6 h-6 animate-spin text-primary" />
        <span class="text-xs">{{ $t('metadata.manager.list.analyzing') }}</span>
      </div>

      <div v-else-if="items.length === 0" class="py-16 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
        <Sparkles class="w-6 h-6 text-muted-foreground/60" />
        <span>{{ $t('metadata.manager.list.empty') }}</span>
      </div>

      <ul v-else class="divide-y divide-border">
        <li
          v-for="item in items"
          :key="item.id"
          :class="[
            'p-3.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 transition-colors',
            selectedIds.has(item.id) ? 'bg-primary/[0.03]' : 'hover:bg-muted/30'
          ]"
        >
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <input
              type="checkbox"
              :aria-label="item.title"
              :checked="selectedIds.has(item.id)"
              @change="toggleSelectItem(item.id)"
              class="rounded border-border text-primary focus:ring-primary h-4 w-4 flex-shrink-0 cursor-pointer"
            />

            <div class="relative w-11 h-16 rounded-md overflow-hidden bg-muted/60 border border-border/80 flex-shrink-0 flex items-center justify-center">
              <img v-if="item.cover_path" :src="coverUrl(item, { width: 180 })" alt="" class="w-full h-full object-cover" loading="lazy" />
              <Film v-else-if="item.media_type === 'movie'" class="w-4 h-4 text-muted-foreground" />
              <Tv v-else-if="item.media_type === 'show' || item.media_type === 'anime'" class="w-4 h-4 text-muted-foreground" />
              <Book v-else class="w-4 h-4 text-muted-foreground" />
              <span
                v-if="item.cover_source === 'tmdb'"
                class="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-[10px] font-bold text-white text-center py-0.5 leading-none"
              >TMDB</span>
              <span
                v-else-if="item.cover_source === 'frame'"
                class="absolute bottom-0 inset-x-0 bg-amber-600/90 text-[10px] font-bold text-white text-center py-0.5 leading-none"
              >{{ $t('metadata.manager.badges.frameTag') }}</span>
            </div>

            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="text-xs font-semibold text-foreground truncate">{{ item.title }}</span>
                <span v-if="item.detectedYear" class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{{ item.detectedYear }}</span>
                <span v-if="item.isTv" class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-500 font-semibold">{{ $t('metadata.manager.badges.tvEpisode') }}</span>
              </div>

              <p
                v-if="matchResults[item.id]"
                class="mt-0.5 text-[12px] font-medium flex items-center gap-1"
                :class="{
                  'text-emerald-500': matchResults[item.id].status === 'matched',
                  'text-amber-500': matchResults[item.id].status === 'none',
                  'text-destructive': matchResults[item.id].status === 'error'
                }"
                role="status"
              >
                <CheckCircle2 v-if="matchResults[item.id].status === 'matched'" class="w-3 h-3 flex-shrink-0" />
                <AlertTriangle v-else class="w-3 h-3 flex-shrink-0" />
                <span class="truncate">{{ matchResults[item.id].message || $t(matchResults[item.id].key, matchResults[item.id].params) }}</span>
              </p>

              <div v-if="item.isDirty" class="flex items-center gap-1.5 text-[12px] text-amber-500 mt-0.5 font-medium min-w-0">
                <span class="flex-shrink-0">{{ $t('metadata.manager.cleanLabel') }}</span>
                <span class="text-foreground bg-amber-500/10 border border-amber-500/20 px-1.5 rounded font-semibold truncate max-w-sm">{{ item.cleanTitle }}</span>
              </div>

              <!-- The tooltip shows the file's folder inside its library. -->
              <p class="text-[11px] font-mono text-muted-foreground truncate mt-0.5" :title="item.folder ? `${item.folder}/${item.filename}` : item.filename">
                {{ item.filename }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-1.5 flex-shrink-0 flex-wrap pl-7 md:pl-0">
            <span :class="[BADGE, 'bg-muted text-muted-foreground uppercase font-mono']">{{ item.library_name || item.media_type }}</span>

            <span v-if="item.cover_source === 'upload'" :class="[BADGE, 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20']" :title="$t('metadata.manager.badges.chosenHint')">
              <Check class="w-3 h-3" /> {{ $t('metadata.manager.badges.chosen') }}
            </span>
            <span v-else-if="item.hasCover" :class="[BADGE, ['tmdb', 'mangadex', 'provider'].includes(item.cover_source) ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' : 'bg-muted text-muted-foreground']">
              <Check class="w-3 h-3" /> {{ $t('metadata.manager.badges.poster') }}
            </span>
            <span v-else-if="item.metadataIgnored" :class="[BADGE, 'bg-muted text-muted-foreground']" :title="item.ignoredByLibrary ? $t('metadata.manager.badges.ignoredByLibrary') : undefined">
              <BellOff class="w-3 h-3" /> {{ $t('metadata.manager.badges.ignored') }}
            </span>
            <span v-else-if="item.isFrame" :class="[BADGE, 'bg-amber-500/10 text-amber-500 border border-amber-500/20']" :title="$t('metadata.manager.badges.frameHint')">
              {{ $t('metadata.manager.badges.frame') }}
            </span>
            <span v-else :class="[BADGE, 'bg-rose-500/10 text-rose-500 border border-rose-500/20']">{{ $t('metadata.manager.badges.noPoster') }}</span>

            <span v-if="item.hasDescription" :class="[BADGE, 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20']" :title="item.description">
              <Check class="w-3 h-3" /> {{ $t('metadata.manager.badges.synopsis') }}
            </span>
            <span v-else-if="!item.metadataIgnored" :class="[BADGE, 'bg-muted text-muted-foreground']">{{ $t('metadata.manager.badges.noSynopsis') }}</span>

            <span v-if="item.hasReleaseDate" :class="[BADGE, 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 font-mono']">{{ item.release_date }}</span>
            <span v-else-if="!item.metadataIgnored" :class="[BADGE, 'bg-muted text-muted-foreground']">{{ $t('metadata.manager.badges.noDate') }}</span>

            <span v-if="lockedOf(item).length" :class="[BADGE, 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20']" :title="$t('metadata.manager.badges.lockedHint', { fields: lockedOf(item).map(fieldLabel).join(', ') })">
              <Lock class="w-3 h-3" /> {{ $t('metadata.manager.badges.locked', { count: lockedOf(item).length }) }}
            </span>
          </div>

          <div class="flex items-center gap-1.5 flex-shrink-0 pl-7 md:pl-0">
            <button
              type="button"
              @click="performMatch(item)"
              :disabled="matchingIds.has(item.id)"
              class="btn btn-secondary h-8 px-2.5"
              :title="$t('metadata.manager.actions.autoMatchHint')"
            >
              <Loader2 v-if="matchingIds.has(item.id)" class="w-3 h-3 animate-spin text-primary" />
              <Sparkles v-else class="w-3 h-3 text-primary" />
              <span>{{ $t('metadata.manager.actions.autoMatch') }}</span>
            </button>
            <button
              type="button"
              @click="openEditor(item)"
              class="btn btn-secondary h-8 px-2.5"
              :title="$t('metadata.manager.actions.editSearchHint')"
            >
              <Pencil class="w-3 h-3 text-muted-foreground" />
              <span>{{ $t('metadata.manager.actions.editSearch') }}</span>
            </button>
          </div>
        </li>
      </ul>

      <div v-if="items.length" class="px-4 py-3 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{{ $t('metadata.manager.list.showing', { shown: $n(items.length), total: $n(total) }) }}</span>
        <button v-if="items.length < total" type="button" class="btn btn-secondary h-8" :disabled="loadingMore" @click="loadMore">
          <Loader2 v-if="loadingMore" class="w-3.5 h-3.5 animate-spin" />
          {{ $t('metadata.manager.list.loadMore') }}
        </button>
      </div>
    </div>

    <MetadataSearchModal
      :is-open="!!editing"
      :item="editing?.item || null"
      :apply-to-ids="editing?.ids || []"
      @close="editing = null"
      @applied="onApplied"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, useId } from 'vue';
import api from '../api/client';
import { useDialogStore } from '../stores/dialog.js';
import { coverUrl } from '../utils/cover';
import { parseLockList } from '../composables/useMetadataEditor';
import MetadataSearchModal from './MetadataSearchModal.vue';
import I18nT from '../i18n/I18nT.vue';
import { t } from '../i18n';
import {
  Sparkles, Wand2, RefreshCw, Check, AlertTriangle, Search, Film, Tv, Book, Pencil, Loader2, X,
  CheckCircle2, Bell, BellOff, Lock
} from '@lucide/vue';

defineProps({
  libraries: { type: Array, default: () => [] }
});

const uid = useId();
const dialog = useDialogStore();

const BADGE = 'text-[11px] px-1.5 py-0.5 rounded flex items-center gap-1 font-medium';
const MEDIA_TYPES = ['movie', 'show', 'anime', 'book', 'audiobook', 'manga'];
const PAGE = 100;

const items = ref([]);
const total = ref(0);
const loading = ref(false);
const loadingMore = ref(false);
const counts = ref({ totalAll: 0, totalDirty: 0, totalMissingCover: 0, totalMissingMeta: 0, totalIgnored: 0 });

const selectedLibraryId = ref('');
const selectedMediaType = ref('');
const statusFilter = ref('all');
const searchQuery = ref('');
const sort = ref('title');
// Servers that order the list themselves say which order they used; older ones only sort by title.
const sortSupported = ref(false);

const selectedIds = ref(new Set());
const matchingIds = ref(new Set());

const batchOverwriteCovers = ref(false);
const batchUseCanonicalTitle = ref(true);
const processingBatch = ref(false);
const batchStatusText = ref('');
const batchPercent = ref(0);

const pills = computed(() => [
  { id: 'all', label: `${t('common.all')} (${counts.value.totalAll})`, tone: 'text-foreground' },
  { id: 'dirty', label: `${t('metadata.manager.filters.needsCleanup')} (${counts.value.totalDirty})`, tone: 'text-amber-500' },
  { id: 'missing_cover', label: `${t('metadata.manager.badges.noPoster')} (${counts.value.totalMissingCover})`, tone: 'text-rose-500' },
  { id: 'missing_meta', label: `${t('metadata.manager.badges.noSynopsis')} (${counts.value.totalMissingMeta})`, tone: 'text-blue-500' },
  { id: 'ignored', label: t('metadata.manager.filters.ignored', { count: counts.value.totalIgnored }), tone: 'text-foreground' }
]);

const LOCK_LABELS = {
  title: 'title', author: 'author', artists: 'artists', series: 'series', volume: 'seriesNumber',
  description: 'description', release_date: 'releaseDate', genres: 'genres', themes: 'themes',
  publisher: 'publisher', status: 'status', age_rating: 'ageRating', language: 'language', isbn: 'isbn', cover: 'cover'
};
const lockedOf = (item) => parseLockList(item.locked_fields);
const fieldLabel = (field) => (LOCK_LABELS[field] ? t(`metadata.fields.${LOCK_LABELS[field]}`) : field);

let searchDebounceTimer = null;
function debounceSearch() {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(fetchItems, 300);
}

function setStatusFilter(filter) {
  statusFilter.value = filter;
  fetchItems();
}

function query(extra) {
  return {
    libraryId: selectedLibraryId.value || undefined,
    mediaType: selectedMediaType.value || undefined,
    filter: statusFilter.value,
    search: searchQuery.value.trim() || undefined,
    sort: sort.value,
    ...extra
  };
}

function readCounts(data) {
  counts.value = {
    totalAll: data.totalAll || 0,
    totalDirty: data.totalDirty || 0,
    totalMissingCover: data.totalMissingCover || 0,
    totalMissingMeta: data.totalMissingMeta || 0,
    totalIgnored: data.totalIgnored || 0
  };
  total.value = data.total || 0;
  if (data.sort) sortSupported.value = true;
}

// Typing, filters and actions can each reload the list; only the latest answer is shown.
let requestId = 0;
async function fetchItems() {
  const id = ++requestId;
  loading.value = true;
  try {
    const res = await api.get('/metadata/admin/items', { params: query({ limit: PAGE, offset: 0 }) });
    if (id !== requestId) return;
    items.value = res.data.items || [];
    readCounts(res.data);
    const shown = new Set(items.value.map((i) => i.id));
    for (const selected of [...selectedIds.value]) if (!shown.has(selected)) selectedIds.value.delete(selected);
  } catch (err) {
    if (id !== requestId) return;
    dialog.alert({ title: t('metadata.manager.errors.loadFailed'), message: err.response?.data?.error || err.message, type: 'error' });
  } finally {
    if (id === requestId) loading.value = false;
  }
}

async function loadMore() {
  const id = requestId;
  loadingMore.value = true;
  try {
    const res = await api.get('/metadata/admin/items', { params: query({ limit: PAGE, offset: items.value.length }) });
    if (id !== requestId) return;
    const have = new Set(items.value.map((i) => i.id));
    items.value = [...items.value, ...(res.data.items || []).filter((i) => !have.has(i.id))];
    readCounts(res.data);
  } catch (err) {
    dialog.alert({ title: t('metadata.manager.errors.loadFailed'), message: err.response?.data?.error || err.message, type: 'error' });
  } finally {
    loadingMore.value = false;
  }
}

// The status counts after a change to one row, without reloading the rows already shown.
async function refreshCounts() {
  try {
    readCounts((await api.get('/metadata/admin/items', { params: query({ limit: 1, offset: 0 }) })).data);
  } catch {
    // The old counts stay until the next reload.
  }
}

const isAllSelected = computed(() => items.value.length > 0 && items.value.every((i) => selectedIds.value.has(i.id)));
const isIndeterminate = computed(() => selectedIds.value.size > 0 && !isAllSelected.value);

function toggleSelectAll() {
  if (isAllSelected.value) selectedIds.value.clear();
  else items.value.forEach((i) => selectedIds.value.add(i.id));
}

function toggleSelectItem(id) {
  if (selectedIds.value.has(id)) selectedIds.value.delete(id);
  else selectedIds.value.add(id);
}

// The list's own flags for a row the server sent back after an edit or a match.
function replaceRow(updated, { titleChanged = false } = {}) {
  const index = items.value.findIndex((i) => i.id === updated.id);
  if (index === -1) return;
  const before = items.value[index];
  const row = { ...before, ...updated };
  row.isFrame = row.cover_source === 'frame';
  row.hasCover = !!row.cover_path && !row.isFrame;
  row.hasDescription = !!(row.description && String(row.description).trim());
  row.hasReleaseDate = !!row.release_date;
  row.missingCover = !row.hasCover && !row.metadataIgnored;
  row.missingMeta = (!row.hasDescription || !row.hasReleaseDate) && !row.metadataIgnored;
  if (titleChanged || row.title !== before.title) row.isDirty = false;
  items.value[index] = row;
}

// Each match reports on its own row, so several can run back to back. Batch "Find Metadata"
// runs the same match one title at a time: one request for the whole selection would outlast
// the API timeout (a match takes 1–3s).
const matchResults = ref({});

async function performMatch(item) {
  matchingIds.value.add(item.id);
  try {
    const res = await api.post(`/metadata/admin/match-single/${item.id}`, {
      overwriteCover: batchMatching.value ? batchOverwriteCovers.value : true,
      useCanonicalTitle: batchMatching.value ? batchUseCanonicalTitle.value : true
    }, { timeout: 60000 });
    const updated = res.data.item;
    if (updated) replaceRow(updated, { titleChanged: true });
    matchResults.value[item.id] = { status: 'matched', key: 'metadata.manager.match.matchedAs', params: { title: updated?.title || item.title } };
    if (!batchMatching.value) refreshCounts();
    return 'matched';
  } catch (err) {
    const data = err.response?.data || {};
    if (data.code === 'P400') {
      // Not this title's fault: the server has no TMDB key yet.
      matchResults.value[item.id] = { status: 'none', key: 'metadata.manager.match.needsKey' };
      return 'needsKey';
    }
    if (err.response?.status === 404) {
      // The server's "No metadata source…" explains itself; anything else reads as no match.
      matchResults.value[item.id] = /No metadata source/.test(data.errorEnglish || '')
        ? { status: 'none', message: data.error }
        : { status: 'none', key: 'metadata.manager.match.noMatch' };
      return 'none';
    }
    matchResults.value[item.id] = { status: 'error', message: data.error, key: 'metadata.manager.match.failed' };
    return 'error';
  } finally {
    matchingIds.value.delete(item.id);
  }
}

// Titles a library's switch ignores stay ignored either way; the Home videos tab owns them.
async function setIgnored(ignored) {
  const ids = Array.from(selectedIds.value);
  if (ids.length === 0) return;
  processingBatch.value = true;
  try {
    await api.post('/metadata/admin/ignore-missing', { itemIds: ids, ignored });
    selectedIds.value.clear();
    await fetchItems();
  } catch (err) {
    dialog.alert({ title: t('metadata.manager.errors.ignoreFailed'), message: err.response?.data?.error || err.message, type: 'error' });
  } finally {
    processingBatch.value = false;
  }
}

async function batchCleanTitles() {
  const ids = Array.from(selectedIds.value);
  if (ids.length === 0) return;
  const confirmed = await dialog.confirm({
    title: t('metadata.manager.clean.confirmTitle', { count: ids.length }),
    message: t('metadata.manager.clean.confirmMessage', { count: ids.length }),
    confirmText: t('metadata.manager.clean.confirm')
  });
  if (!confirmed) return;

  processingBatch.value = true;
  batchStatusText.value = t('metadata.manager.clean.progress', { count: ids.length });
  try {
    const res = await api.post('/metadata/admin/batch-clean-titles', { itemIds: ids }, { timeout: 60000 });
    selectedIds.value.clear();
    await fetchItems();
    dialog.alert({
      title: t('metadata.manager.clean.doneTitle'),
      message: t('metadata.manager.clean.doneMessage', { count: res.data.updatedCount }),
      type: 'success'
    });
  } catch (err) {
    dialog.alert({ title: t('metadata.manager.clean.failedTitle'), message: err.response?.data?.error || err.message, type: 'error' });
  } finally {
    processingBatch.value = false;
  }
}

const batchMatching = ref(false);
const stopBatch = ref(false);
const batchSummary = ref(null);

async function batchMatchMetadata() {
  const ids = Array.from(selectedIds.value);
  if (ids.length === 0) return;
  const confirmed = await dialog.confirm({
    title: t('metadata.manager.find.confirmTitle', { count: ids.length }),
    message: t('metadata.manager.find.confirmMessage'),
    confirmText: t('metadata.manager.find.confirm')
  });
  if (!confirmed) return;

  processingBatch.value = true;
  batchMatching.value = true;
  stopBatch.value = false;
  batchSummary.value = null;
  batchPercent.value = 0;
  const tally = { matched: 0, none: 0, error: 0, needsKey: 0 };
  let done = 0;
  try {
    for (const id of ids) {
      if (stopBatch.value) break;
      const item = items.value.find((i) => i.id === id) || { id, title: t('metadata.manager.find.itemFallback') };
      batchStatusText.value = t('metadata.manager.find.progress', { current: done + 1, total: ids.length, title: item.title });
      tally[await performMatch(item)]++;
      done++;
      batchPercent.value = Math.round((done / ids.length) * 100);
      selectedIds.value.delete(id);
    }
  } finally {
    batchSummary.value = {
      total: ids.length,
      matched: tally.matched,
      notFound: tally.none,
      needsKey: tally.needsKey,
      failed: tally.error,
      stopped: stopBatch.value && done < ids.length
    };
    processingBatch.value = false;
    batchMatching.value = false;
    refreshCounts();
  }
}

// { item } for one title, { ids } for the selection.
const editing = ref(null);

function openEditor(item) {
  editing.value = { item, ids: [] };
}

function openBulkEditor() {
  const ids = items.value.filter((i) => selectedIds.value.has(i.id)).map((i) => i.id);
  if (ids.length === 1) return openEditor(items.value.find((i) => i.id === ids[0]));
  if (ids.length) editing.value = { item: null, ids };
}

function onApplied(result) {
  if (result?.item) {
    replaceRow(result.item);
    refreshCounts();
  } else {
    fetchItems();
  }
}

onMounted(fetchItems);
onUnmounted(() => clearTimeout(searchDebounceTimer));

// The Home videos switches change which titles count as missing anything.
defineExpose({ fetchItems });
</script>
