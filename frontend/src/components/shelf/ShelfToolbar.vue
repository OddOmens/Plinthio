<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <slot name="heading" />

      <!-- Grouping. On a phone the modes share the row under short names. -->
      <div
        role="group"
        :aria-label="$t('shelf.group.label')"
        class="w-full lg:w-auto overflow-x-auto no-scrollbar flex items-center gap-1 sm:gap-1.5 p-1 bg-muted/40 rounded-xl border border-border flex-nowrap"
      >
        <button
          v-for="mode in groupingModes"
          :key="mode.id"
          type="button"
          @click="group = mode.id"
          :aria-pressed="String(group === mode.id)"
          :class="[
            'h-9 min-h-[36px] px-2 sm:px-3.5 rounded-lg text-xs font-medium transition-all flex items-center justify-center gap-1.5 whitespace-nowrap flex-1 sm:flex-none active:scale-95',
            group === mode.id
              ? 'bg-background text-foreground shadow-sm font-semibold'
              : 'text-muted-foreground hover:text-foreground hover:bg-background/50'
          ]"
        >
          <!-- No icons on a phone, so every short name fits whole; a row that still doesn't scrolls. -->
          <component :is="mode.icon" class="w-3.5 h-3.5 flex-shrink-0 hidden sm:block" />
          <span class="sm:hidden">{{ mode.short }}</span>
          <span class="hidden sm:inline">{{ mode.label }}</span>
        </button>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <!-- The library or collection the shelf is narrowed to; removing it shows the rest. -->
      <span
        v-for="scope in scopes"
        :key="scope.id"
        class="h-10 sm:h-9 pl-3 pr-1 rounded-lg border border-primary/60 bg-primary/5 text-xs font-medium text-foreground flex items-center gap-1.5 max-w-full min-w-0"
      >
        <component :is="scope.icon" class="w-3.5 h-3.5 text-primary flex-shrink-0" aria-hidden="true" />
        <span class="truncate">{{ scope.label }}</span>
        <button
          type="button"
          class="w-8 h-8 sm:w-7 sm:h-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition flex-shrink-0"
          :aria-label="$t('shelf.scope.remove', { name: scope.label })"
          :title="$t('shelf.scope.remove', { name: scope.label })"
          @click="$emit('clear-scope', scope.id)"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </span>

      <div v-if="showFilters" class="relative basis-full sm:basis-auto sm:flex-1 sm:min-w-[14rem] sm:max-w-md">
        <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <input
          ref="searchEl"
          v-model="search"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          :placeholder="$t('shelf.search.placeholder')"
          :aria-label="$t('shelf.search.label')"
          class="field h-10 sm:h-9 pl-8 pr-9 [&::-webkit-search-cancel-button]:appearance-none"
          @keydown.esc="clearSearch"
        />
        <button
          v-if="search"
          type="button"
          class="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition"
          :aria-label="$t('shelf.search.clear')"
          :title="$t('shelf.search.clear')"
          @click="clearSearch"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <template v-if="showFilters">
        <div class="flex items-center gap-1 flex-1 sm:flex-none min-w-0">
          <select
            :value="sort"
            :aria-label="$t('shelf.sort.label')"
            :title="$t('shelf.sort.label')"
            class="field h-10 sm:h-9 flex-1 sm:flex-none sm:w-auto sm:min-w-[11rem] sm:max-w-[15rem] font-medium"
            @change="setSort($event.target.value)"
          >
            <option v-for="option in sortOptions" :key="option.id" :value="option.id">{{ option.label }}</option>
          </select>
          <button
            type="button"
            class="btn btn-secondary btn-icon h-10 w-10 sm:h-9 sm:w-9 flex-shrink-0"
            :aria-label="dir === 'asc' ? $t('shelf.sort.ascending') : $t('shelf.sort.descending')"
            :title="dir === 'asc' ? $t('shelf.sort.ascending') : $t('shelf.sort.descending')"
            @click="dir = dir === 'asc' ? 'desc' : 'asc'"
          >
            <component :is="dir === 'asc' ? ArrowUpNarrowWide : ArrowDownWideNarrow" class="w-4 h-4" />
          </button>
        </div>

        <!-- Just the icon on a phone, so the sort order beside it has room for its longest name. -->
        <ShelfPopover
          :label="$t('shelf.filters.title')"
          :button-class="['btn btn-secondary h-10 sm:h-9 px-3 sm:px-3.5', activeCount ? 'border-primary/60 text-foreground' : '']"
        >
          <template #button>
            <SlidersHorizontal class="w-4 h-4" />
            <span class="sr-only sm:not-sr-only">{{ $t('shelf.filters.title') }}</span>
            <span v-if="activeCount" class="min-w-[1.25rem] h-5 px-1 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold flex items-center justify-center">{{ $n(activeCount) }}</span>
          </template>
          <template #default="{ close }">
            <div class="flex flex-col gap-3">
              <div>
                <label for="shelf-filter-progress" class="field-label">{{ $t('shelf.filters.progress') }}</label>
                <select id="shelf-filter-progress" v-model="status" :class="selectClass(status)">
                  <option value="">{{ $t('shelf.filters.any') }}</option>
                  <option value="unread">{{ $t('shelf.filters.notStarted') }}</option>
                  <option value="in_progress">{{ $t('shelf.filters.inProgress') }}</option>
                  <option value="finished">{{ $t('shelf.filters.finished') }}</option>
                  <option value="skipped">{{ $t('shelf.filters.skipped') }}</option>
                </select>
              </div>
              <div v-if="genres.length">
                <label for="shelf-filter-genre" class="field-label">{{ $t('shelf.filters.genre') }}</label>
                <select id="shelf-filter-genre" v-model="genre" :class="selectClass(genre)">
                  <option value="">{{ $t('shelf.filters.any') }}</option>
                  <option v-for="g in genres" :key="g.name" :value="g.name">{{ g.name }} ({{ $n(g.count) }})</option>
                </select>
              </div>
              <div>
                <label for="shelf-filter-added" class="field-label">{{ $t('shelf.filters.added') }}</label>
                <select id="shelf-filter-added" v-model="added" :class="selectClass(added)">
                  <option value="">{{ $t('shelf.filters.any') }}</option>
                  <option value="7">{{ $t('shelf.filters.thisWeek') }}</option>
                  <option value="30">{{ $t('shelf.filters.thisMonth') }}</option>
                  <option value="90">{{ $t('shelf.filters.last3Months') }}</option>
                </select>
              </div>
              <!-- Movie collections: one card per collection, or every film on its own. -->
              <div v-if="showCollections">
                <p class="field-label">{{ $t('shelf.collections.label') }}</p>
                <div class="flex items-center p-0.5 rounded-lg border border-border bg-muted/40" role="group" :aria-label="$t('shelf.collections.label')">
                  <button
                    v-for="option in collectionOptions"
                    :key="option.id"
                    type="button"
                    @click="expandCollections = option.expand"
                    :aria-pressed="String(expandCollections === option.expand)"
                    :class="['flex-1 h-9 sm:h-8 px-2.5 rounded-md font-medium transition', expandCollections === option.expand ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground']"
                  >{{ option.label }}</button>
                </div>
              </div>
              <div class="flex items-center justify-between gap-2 pt-3 border-t border-border">
                <button type="button" class="btn btn-ghost" :disabled="!activeCount" @click="$emit('clear-filters')">
                  <X class="w-3.5 h-3.5" /> {{ $t('shelf.filters.clearAll') }}
                </button>
                <button type="button" class="btn btn-primary" @click="close">{{ $t('shelf.filters.done') }}</button>
              </div>
            </div>
          </template>
        </ShelfPopover>
      </template>

      <ShelfPopover
        :label="$t('shelf.view.label')"
        :button-label="$t('shelf.view.label')"
        button-class="btn btn-secondary btn-icon h-10 w-10 sm:h-9 sm:w-9"
        panel-class="w-96"
        class="ml-auto"
      >
        <template #button>
          <component :is="currentStyleIcon" class="w-4 h-4" />
        </template>
        <fieldset :disabled="cardStyleLocked">
          <legend class="field-label w-full flex items-center justify-between gap-2">
            <span>{{ $t('shelf.view.cardStyle') }}</span>
            <span v-if="cardStyleLocked" class="flex items-center gap-1 font-normal text-muted-foreground" :title="$t('shelf.view.lockedHint')">
              <Lock class="w-3 h-3" aria-hidden="true" /> {{ $t('common.setByAdmin') }}
            </span>
          </legend>
          <div class="grid grid-cols-4 gap-1.5">
            <label v-for="option in styleOptions" :key="option.id" :class="tileClass(cardStyle === option.id, cardStyleLocked)">
              <input v-model="cardStyle" type="radio" name="shelf-card-style" :value="option.id" class="sr-only" />
              <component :is="option.icon" class="w-4 h-4" />
              <span class="max-w-full text-center leading-tight break-words">{{ option.label }}</span>
            </label>
          </div>
        </fieldset>
        <fieldset class="mt-4">
          <legend class="field-label">{{ $t('shelf.view.posterSize') }}</legend>
          <div class="grid grid-cols-3 gap-1.5">
            <label v-for="option in sizeOptions" :key="option.id" :class="tileClass(themeStore.posterSize === option.id)">
              <input
                type="radio"
                name="shelf-poster-size"
                :value="option.id"
                :checked="themeStore.posterSize === option.id"
                class="sr-only"
                @change="themeStore.setPosterSize(option.id)"
              />
              <component :is="option.icon" class="w-4 h-4" />
              <span class="max-w-full text-center leading-tight break-words">{{ option.label }}</span>
            </label>
          </div>
          <p class="field-hint">{{ $t('shelf.view.thisDevice') }}</p>
        </fieldset>
      </ShelfPopover>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import {
  Search, X, SlidersHorizontal, ArrowUpNarrowWide, ArrowDownWideNarrow,
  RectangleVertical, GalleryVerticalEnd, LayoutGrid, LayoutList, Grid3x3, Grid2x2, Lock
} from '@lucide/vue';
import ShelfPopover from './ShelfPopover.vue';
import { useThemeStore } from '../../stores/theme';
import { SORTS, defaultDir } from '../../composables/useShelfQuery';
import { t } from '../../i18n';

defineProps({
  genres: { type: Array, default: () => [] },
  groupingModes: { type: Array, default: () => [] },
  // Search, sort and filters don't apply to the custom-folder view.
  showFilters: { type: Boolean, default: true },
  showCollections: { type: Boolean, default: false },
  activeCount: { type: Number, default: 0 },
  // The admin has set one card style for everyone.
  cardStyleLocked: { type: Boolean, default: false },
  // [{ id, icon, label }]
  scopes: { type: Array, default: () => [] }
});
defineEmits(['clear-filters', 'clear-scope']);

const search = defineModel('search', { type: String, default: '' });
const sort = defineModel('sort', { type: String, default: 'title' });
const dir = defineModel('dir', { type: String, default: 'asc' });
const status = defineModel('status', { type: String, default: '' });
const genre = defineModel('genre', { type: String, default: '' });
const added = defineModel('added', { type: String, default: '' });
const group = defineModel('group', { type: String, default: 'series' });
const expandCollections = defineModel('expandCollections', { type: Boolean, default: false });
const cardStyle = defineModel('cardStyle', { type: String, default: 'detailed' });

const themeStore = useThemeStore();
const searchEl = ref(null);

const sortOptions = computed(() => SORTS.map((id) => ({ id, label: t(`shelf.sort.${id}`) })));
const collectionOptions = computed(() => [
  { id: 'grouped', expand: false, label: t('shelf.collections.grouped') },
  { id: 'all', expand: true, label: t('shelf.collections.all') }
]);

const STYLE_ICONS = { poster: RectangleVertical, title: GalleryVerticalEnd, detailed: LayoutGrid, list: LayoutList };
const styleOptions = computed(() => Object.entries(STYLE_ICONS).map(([id, icon]) => ({ id, icon, label: t(`shelf.view.styles.${id}`) })));
const currentStyleIcon = computed(() => STYLE_ICONS[cardStyle.value] || LayoutGrid);
const sizeOptions = computed(() => [
  { id: 'compact', icon: Grid3x3, label: t('shelf.view.sizes.compact') },
  { id: 'default', icon: LayoutGrid, label: t('shelf.view.sizes.default') },
  { id: 'large', icon: Grid2x2, label: t('shelf.view.sizes.large') }
]);

// A new sort starts in its own natural direction (A to Z, newest first).
function setSort(value) {
  sort.value = value;
  dir.value = defaultDir(value);
}

function clearSearch() {
  search.value = '';
  searchEl.value?.focus();
}

// A set filter is tinted so it stands out once the panel is closed and reopened.
function selectClass(value) {
  return ['field h-10 sm:h-9 font-medium', value ? 'border-primary/60 bg-primary/5 text-foreground' : ''];
}

function tileClass(active, disabled = false) {
  return [
    'flex flex-col items-center justify-center gap-1 min-w-0 rounded-lg border px-1 py-2 text-[11px] font-medium transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
    active ? 'border-primary bg-primary/10 text-foreground' : ['border-border text-muted-foreground', disabled ? '' : 'hover:text-foreground hover:bg-muted']
  ];
}
</script>
