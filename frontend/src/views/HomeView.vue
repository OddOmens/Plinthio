<template>
  <!-- A library or collection picked in the side bar narrows the shelf, so no media tab is
       shown as current while it does. -->
  <AppShell
    :active-type="scoped ? '' : activeType"
    :search-query="searchQuery"
    content-class="flex-1 flex flex-col min-w-0 pb-28"
    @filter-type="pickType"
    @update:searchQuery="searchQuery = $event"
  >
    <main class="page-width mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 flex-1 flex flex-col gap-8">
      <router-link
        v-if="!isOnline"
        to="/downloads"
        class="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 px-4 py-3 text-sm flex items-center gap-3 hover:bg-amber-500/15 transition"
      >
        <WifiOff class="w-4 h-4 flex-shrink-0" />
        <span class="flex-1">{{ $t('shelf.offline.message') }}</span>
        <span class="font-semibold whitespace-nowrap">{{ $t('shelf.offline.openDownloads') }}</span>
      </router-link>
      <!-- The rows above the shelf, in the person's own order (Settings → Shelves). -->
      <template v-for="row in homeRowIds" :key="row">
      <!-- Favourite live channels; hides itself when empty. -->
      <LiveNowRow v-if="row === 'live' && shelfType === 'all' && showHomeRows" />

      <section :key="`watching-${activeType}`" v-else-if="row === 'watching' && continueWatchingItems.length > 0 && showHomeRows" class="shelf-fade-in flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold tracking-tight text-foreground flex items-center gap-1.5">
            <MonitorPlay class="w-4 h-4 text-muted-foreground" />
            {{ $t('shelf.continue.watching') }}
          </h2>
        </div>

        <div :class="cardGridClass(continueStyle)">
          <BookCard
            v-for="item in continueWatchingItems"
            :key="item.id"
            :item="item"
            :variant="continueStyle"
            :show-type="showTypeBadge"
            v-on="itemCardEvents"
          />
        </div>
      </section>

      <!-- Plinthio's own collections in season (Christmas in December…): owned titles and suggestions. -->
      <template v-else-if="row === 'featured' && showHomeRows">
        <FeaturedRow v-for="collection in shownFeaturedRows" :key="`featured-${collection.id}`" :collection="collection" />
      </template>

      <section :key="`reading-${activeType}`" v-else-if="row === 'reading' && continueReadingItems.length > 0 && showHomeRows" class="shelf-fade-in flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold tracking-tight text-foreground flex items-center gap-1.5">
            <Clock class="w-4 h-4 text-muted-foreground" />
            {{ continueTitle }}
          </h2>
        </div>

        <div :class="cardGridClass(continueStyle)">
          <BookCard
            v-for="item in continueReadingItems"
            :key="item.id"
            :item="item"
            :variant="continueStyle"
            :show-type="showTypeBadge"
            v-on="itemCardEvents"
          />
        </div>
      </section>
      </template>

      <template v-if="showHomeRows">
        <section v-for="shelf in shownHomeShelves" :key="`shelf-${shelf.collection.id}`" class="shelf-fade-in flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold tracking-tight text-foreground flex items-center gap-1.5">
              <component :is="shelf.collection.type === 'smart' ? Wand2 : ListOrdered" class="w-4 h-4 text-muted-foreground" />
              {{ shelf.collection.name }}
            </h2>
            <router-link :to="{ path: '/lists', query: { list: shelf.collection.id } }" class="text-xs text-muted-foreground hover:text-foreground">
              {{ $t('features.home.seeAll') }}
            </router-link>
          </div>
          <div class="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
            <div v-for="item in shelf.items" :key="item.id" class="w-32 sm:w-40 flex-shrink-0">
              <BookCard
                :item="item"
                :variant="scrollerCardStyle"
                :show-type="showTypeBadge"
                v-on="itemCardEvents"
              />
            </div>
          </div>
        </section>
      </template>

      <router-link v-if="shelfType === 'podcast' && !scoped && authStore.isEditor" to="/podcasts"
        class="self-start h-9 px-3 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 text-sm font-medium flex items-center gap-2 transition">
        <Podcast class="w-4 h-4" /> {{ $t('features.podcasts.manage') }}
      </router-link>

      <section class="flex flex-col gap-4">
        <ShelfToolbar
          v-model:search="searchQuery"
          v-model:sort="sortBy"
          v-model:dir="sortDir"
          v-model:status="progressFilter"
          v-model:genre="genreFilter"
          v-model:added="addedWithin"
          v-model:expand-collections="expandCollections"
          :group="shelfMode"
          :card-style="cardStyle"
          :card-style-locked="cardStyleLocked"
          :genres="genres"
          :grouping-modes="groupingModes"
          :scopes="scopeChips"
          :show-filters="shelfMode !== 'custom_folder'"
          :show-collections="hasMovieCollections && (shelfType === 'movie' || shelfType === 'all')"
          :active-count="activeFilterCount"
          @update:group="pickGroup"
          @update:card-style="setCardStyle"
          @clear-filters="clearFilters"
          @clear-scope="clearScope"
        >
          <template #heading>
            <div class="flex items-center gap-2 min-w-0">
              <h2 class="text-sm font-semibold tracking-tight text-foreground truncate">
                {{ sectionTitle }}
              </h2>
              <span class="text-xs text-muted-foreground font-mono whitespace-nowrap">
                ({{ displayItemCount }})
              </span>
            </div>
          </template>
        </ShelfToolbar>

        <!-- Keyed by the view on screen so a new category or filter fades in; while a slow
             one loads the old view stays, dimmed. -->
        <div
          :key="shelfKey"
          class="shelf-fade-in transition-opacity duration-200"
          :class="refreshing ? 'opacity-40 pointer-events-none' : ''"
          :aria-busy="String(loading || refreshing)"
        >
        <ShelfSkeleton v-if="loading" :variant="cardStyle" />

        <!-- A failed load isn't "no media", and mustn't leave the last shelf's cards showing. -->
        <div v-else-if="loadError" class="flex flex-col items-center justify-center py-16 text-center border border-dashed border-border rounded-2xl bg-card/50 p-8">
          <div class="w-10 h-10 rounded-lg bg-destructive/10 text-destructive flex items-center justify-center mb-3">
            <AlertCircle class="w-5 h-5" />
          </div>
          <h3 class="text-sm font-medium text-foreground mb-4">{{ loadError }}</h3>
          <button type="button" @click="fetchLibraryItems()" class="px-3.5 py-1.5 rounded-md bg-primary hover:bg-primary/90 text-xs font-medium text-primary-foreground transition shadow-sm">
            {{ $t('common.retry') }}
          </button>
        </div>

        <div v-else-if="shelfMode !== 'custom_folder' && shelfEntries.length === 0" class="flex flex-col items-center justify-center py-16 text-center border border-dashed border-border rounded-2xl bg-card/50 p-8">
          <div class="w-10 h-10 rounded-lg bg-muted text-muted-foreground flex items-center justify-center mb-3">
            <BookX class="w-5 h-5" />
          </div>
          <h3 class="text-sm font-medium text-foreground">{{ $t('shelf.empty.title') }}</h3>
          <p class="text-xs text-muted-foreground max-w-sm mt-1 mb-4">
            {{ searchQuery || filtersActive ? $t('shelf.empty.noMatches') : $t('shelf.empty.noLibrary') }}
          </p>
          <button v-if="filtersActive" type="button" class="btn btn-secondary" @click="clearFilters">
            <X class="w-3.5 h-3.5" /> {{ $t('shelf.filters.clear') }}
          </button>
          <router-link
            v-else-if="authStore.isAdmin && !searchQuery && items.length === 0"
            to="/admin"
            class="px-3.5 py-1.5 rounded-md bg-primary hover:bg-primary/90 text-xs font-medium text-primary-foreground transition shadow-sm"
          >
            {{ $t('shelf.empty.goToSettings') }}
          </router-link>
        </div>

        <!-- One card per series, plus the titles that stand alone. -->
        <div v-else-if="shelfMode === 'series'" class="flex flex-col gap-3">
          <!-- Spacers stand in for unmounted rows. They must stay outside the grid: inside,
               auto-rows-fr stretches every row to the spacer's height and the page grows forever. -->
          <div ref="gridWrapEl">
          <div v-if="padTopHeight > 0" :style="{ height: padTopHeight + 'px' }"></div>
          <div ref="gridEl" :class="cardGridClass(cardStyle)">
            <template v-for="entry in displayedEntries" :key="entry.key">
              <SeriesCard
                v-if="entry.kind === 'series'"
                data-grid-card
                class="h-full"
                :series="entry"
                :variant="cardStyle"
                :show-type="showTypeBadge"
                @select="openSeriesView"
                @hidden="refreshAfterChange"
              />
              <BookCard
                v-else
                data-grid-card
                class="h-full"
                :item="entry.item"
                :variant="cardStyle"
                :show-type="showTypeBadge"
                v-on="itemCardEvents"
              />
            </template>
          </div>
          <div v-if="padBottomHeight > 0" :style="{ height: padBottomHeight + 'px' }"></div>
          </div>

          <div v-if="hasMoreServerItems" class="py-4 text-center text-xs text-muted-foreground">
            {{ $t('shelf.loadedMore', { count: filteredItems.length }) }}
          </div>
        </div>

        <div v-else-if="shelfMode === 'creator'" class="flex flex-col gap-6">
          <div v-for="group in entriesByCreator" :key="group.heading" class="flex flex-col gap-3">
            <div class="flex items-center gap-2 border-b border-border pb-1.5">
              <User class="w-4 h-4 text-muted-foreground" />
              <h3 class="text-xs font-semibold text-foreground tracking-wide uppercase font-mono">{{ group.heading }}</h3>
              <span class="text-xs text-muted-foreground">({{ group.entries.length }})</span>
            </div>
            <ShelfEntryGrid :entries="group.entries" :variant="cardStyle" :show-type="showTypeBadge" v-on="entryGridEvents" />
          </div>
        </div>

        <!-- A series sits once, under its own folder. -->
        <div v-else-if="shelfMode === 'disk_folder'" class="flex flex-col gap-6">
          <div v-for="group in entriesByFolder" :key="group.heading" class="flex flex-col gap-3">
            <div class="flex items-center gap-2 border-b border-border pb-1.5">
              <HardDrive class="w-4 h-4 text-muted-foreground" />
              <h3 class="text-xs font-mono text-foreground">{{ group.heading }}</h3>
              <span class="text-xs text-muted-foreground">({{ group.entries.length }})</span>
            </div>
            <ShelfEntryGrid :entries="group.entries" :variant="cardStyle" :show-type="showTypeBadge" v-on="entryGridEvents" />
          </div>
        </div>

        <!-- Your libraries, plus a catch-all for titles in none; or the one library picked
             in the side bar. -->
        <div v-else-if="shelfMode === 'custom_folder'" class="flex flex-col gap-6">
          <div v-if="!collectionId" class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3.5">
            <div class="flex items-center gap-2">
              <FolderHeart class="w-4 h-4 text-primary" />
              <span class="text-xs font-semibold text-foreground">{{ $t('shelf.customFolders.heading') }}</span>
            </div>
            <div class="flex items-center gap-2 w-full sm:w-auto">
              <input
                v-model="quickFolderInput"
                @keyup.enter="createQuickFolder"
                :placeholder="$t('shelf.customFolders.newPlaceholder')"
                class="flex-1 min-w-0 sm:w-64 h-9 bg-background border border-border rounded-lg px-3 text-base sm:text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                @click="createQuickFolder"
                :disabled="!quickFolderInput.trim() || creatingFolder"
                class="h-9 px-3.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-medium transition disabled:opacity-50 flex items-center gap-1.5 shadow-sm active:scale-95 flex-shrink-0"
              >
                <Plus class="w-3.5 h-3.5" />
                {{ $t('common.add') }}
              </button>
            </div>
          </div>

          <p
            v-if="collectionId && foldersLoaded && !shownFolders.length"
            class="py-10 text-center text-xs text-muted-foreground border border-dashed border-border/60 rounded-xl bg-card/30"
          >{{ $t('shelf.scope.collectionMissing') }}</p>

          <div
            v-for="{ folder, entries } in folderViews"
            :key="folder.id"
            class="flex flex-col gap-3"
          >
            <div class="flex items-center justify-between border-b border-border pb-1.5">
              <div class="flex items-center gap-2 min-w-0">
                <FolderX v-if="folder.isDefault" class="w-4 h-4 text-muted-foreground flex-shrink-0" />
                <component v-else :is="libraryIcon(folder)" class="w-4 h-4 text-primary flex-shrink-0" aria-hidden="true" />
                <h3 class="text-xs font-semibold text-foreground tracking-wide uppercase font-mono min-w-0 [overflow-wrap:anywhere]">
                  <template v-if="folder.isDefault">{{ $t('shelf.customFolders.notInAny') }}</template>
                  <router-link v-else :to="libraryLink(folder)" class="hover:underline">{{ folder.name }}</router-link>
                  <span v-if="folder.type === 'smart'" class="sr-only">, {{ $t('features.smart.badge') }}</span>
                </h3>
                <span class="text-xs text-muted-foreground">({{ n(entries.length) }})</span>
                <span v-if="folder.isDefault" class="text-[11px] font-mono uppercase px-1.5 py-0.2 rounded bg-muted text-muted-foreground">
                  {{ $t('shelf.customFolders.catchAll') }}
                </span>
              </div>

              <button
                v-if="!folder.isDefault"
                @click="deleteCustomFolder(folder)"
                class="p-1 text-muted-foreground hover:text-destructive hover:bg-muted rounded transition"
                :aria-label="$t('shelf.customFolders.delete')"
                :title="$t('shelf.customFolders.delete')"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>

            <ShelfEntryGrid
              v-if="entries.length > 0"
              :entries="entries"
              :inCustomFolder="!folder.isDefault && folder.type !== 'smart'"
              :variant="cardStyle"
              :show-type="showTypeBadge"
              v-on="entryGridEvents"
              @remove-from-folder="removeItemsFromCustomFolder(folder.id, $event)"
            />
            <p v-else-if="folder.type === 'smart'" class="py-6 text-center text-xs text-muted-foreground border border-dashed border-border/60 rounded-xl bg-card/30">
              {{ $t('lists.empty.smart') }}
            </p>
            <I18nT v-else keypath="shelf.customFolders.empty" tag="div" class="py-6 text-center text-xs text-muted-foreground border border-dashed border-border/60 rounded-xl bg-card/30">
              <template #dots><span class="font-bold">...</span></template>
            </I18nT>
          </div>
        </div>
        </div>
      </section>
    </main>

    <MangaReader
      v-if="activeMangaItem"
      :item="activeMangaItem"
      @close="closeMangaReader"
    />

    <AddToLibraryDialog v-if="selectedFolderItem" :item="selectedFolderItem" @close="selectedFolderItem = null" />

    <BookmarksModal
      :isOpen="showBookmarksModal"
      :item="selectedBookmarksItem"
      @close="showBookmarksModal = false"
      @select-manga-page="handleMangaJump"
    />

    <MetadataSearchModal
      :isOpen="showMetadataModal"
      :item="selectedMetadataItem"
      :applyToIds="[]"
      @close="showMetadataModal = false"
      @applied="refreshShelf"
    />
  </AppShell>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted, defineAsyncComponent } from 'vue';
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router';
import api from '../api/client';
import { useAuthStore } from '../stores/auth';
import { ALL_MEDIA_TYPES } from '../constants/media';
import { useDialogStore } from '../stores/dialog';
import { useThemeStore } from '../stores/theme';
import { useNavStore } from '../stores/nav';
import AppShell from '../components/AppShell.vue';
import BookCard from '../components/BookCard.vue';
import SeriesCard from '../components/SeriesCard.vue';
import ShelfEntryGrid from '../components/ShelfEntryGrid.vue';
import ShelfToolbar from '../components/shelf/ShelfToolbar.vue';
import ShelfSkeleton from '../components/shelf/ShelfSkeleton.vue';
import LiveNowRow from '../components/live/LiveNowRow.vue';
import FeaturedRow from '../components/featured/FeaturedRow.vue';
import { homeRowOrder, hiddenHomeRows } from '../utils/homeRows';
import { buildShelfEntries, entryFolder, groupEntries } from '../utils/shelfEntries';
import { detailRoute, creatorLabel, realCreator, VIDEO_TYPES } from '../utils/mediaVocab';
import { normalizeShelfModes, userShelfModes } from '../utils/shelfModes';
import { useShelfCardStyle, cardGridClass, continueRowStyle, scrollerStyle } from '../composables/useShelfCardStyle';
import { useShelfCache } from '../composables/useShelfCache';
import { readShelfQuery, shelfQueryFor, mergeShelfQuery, sameQuery, defaultDir } from '../composables/useShelfQuery';
import { n, t } from '../i18n';
import { libraryIcon } from '../composables/useNavItems';
import { libraryLink } from '../components/libraries/libraryLinks';
import I18nT from '../i18n/I18nT.vue';
// Loaded on demand to keep the shelf's first download small.
const MangaReader = defineAsyncComponent(() => import('../components/MangaReader.vue'));
const AddToLibraryDialog = defineAsyncComponent(() => import('../components/libraries/AddToLibraryDialog.vue'));
const BookmarksModal = defineAsyncComponent(() => import('../components/BookmarksModal.vue'));
const MetadataSearchModal = defineAsyncComponent(() => import('../components/MetadataSearchModal.vue'));
import {
  Clock,
  BookX,
  User,
  ArrowDownAZ,
  HardDrive,
  FolderHeart,
  FolderX,
  Plus,
  Trash2,
  MonitorPlay,
  X,
  WifiOff,
  AlertCircle,
  Wand2,
  Podcast,
  ListOrdered,
  LibraryBig
} from '@lucide/vue';

const authStore = useAuthStore();
const dialog = useDialogStore();
const navStore = useNavStore();
const router = useRouter();
const route = useRoute();
const cache = useShelfCache(authStore.user?.id);

const defaultType = () => authStore.user?.preferences?.defaultView || 'all';
const activeType = ref(route.query.type || defaultType());

// Search, sort, filters, grouping and the library or collection start from the URL (see
// useShelfQuery).
const initial = readShelfQuery(route.query);
const searchQuery = ref(initial.q);
// One library (?library=), or one collection shown as its custom folder (?collection=), as
// the side bar links them. Either takes in every media type.
const libraryId = ref(initial.library);
const collectionId = ref(initial.collection);
const scoped = computed(() => !!(libraryId.value || collectionId.value));
const groupBy = ref(initial.group);
const progressFilter = ref(initial.status);
const genreFilter = ref(initial.genre);
const addedWithin = ref(initial.added);
const sortBy = ref(initial.sort);
const sortDir = ref(initial.dir);
const filtersActive = computed(() => !!(progressFilter.value || genreFilter.value || addedWithin.value));
const activeFilterCount = computed(() => [progressFilter.value, genreFilter.value, addedWithin.value].filter(Boolean).length);

// A collection opens in the custom-folder view, whatever grouping was picked before.
const shelfMode = computed(() => (collectionId.value ? 'custom_folder' : groupBy.value));

const scopedLibrary = computed(() => navStore.libraries.find((lib) => String(lib.id) === libraryId.value) || null);
// What the shelf asks the server for: a library or collection covers every type.
const fetchType = computed(() => (scoped.value ? 'all' : activeType.value));
// What it shows as: a library's own type when the side bar has said what that is.
const shelfType = computed(() => (libraryId.value ? scopedLibrary.value?.mediaType || 'all' : fetchType.value));
const genres = ref(cache.genres.get(shelfType.value) || []);

const showHomeRows = computed(() => !scoped.value && !searchQuery.value && !filtersActive.value && shelfMode.value === 'series');

function pickType(type) {
  libraryId.value = '';
  collectionId.value = '';
  activeType.value = type;
}

function pickGroup(mode) {
  collectionId.value = '';
  groupBy.value = mode;
}

function clearScope(id) {
  if (id === 'library') libraryId.value = '';
  if (id === 'collection') collectionId.value = '';
}

const isOnline = ref(navigator.onLine);
const updateOnline = () => { isOnline.value = navigator.onLine; };

function clearFilters() {
  progressFilter.value = '';
  genreFilter.value = '';
  addedWithin.value = '';
}

// The shelf's state is mirrored into the URL with replace, not push, so Back from a title
// returns to the same shelf instead of stepping through every filter change. The default
// category leaves ?type= out.
const urlState = computed(() => {
  const query = shelfQueryFor({
    q: searchQuery.value.trim(),
    sort: sortBy.value,
    dir: sortDir.value,
    status: progressFilter.value,
    genre: genreFilter.value,
    added: addedWithin.value,
    group: groupBy.value,
    library: libraryId.value,
    collection: collectionId.value
  });
  if (activeType.value !== defaultType()) query.type = activeType.value;
  return query;
});

// What this view last wrote, so the route change it causes isn't read back as a new link
// (which could undo a keystroke typed while the replace was in flight).
let writtenQuery = null;
let urlTimer = null;

function writeUrl() {
  clearTimeout(urlTimer);
  urlTimer = null;
  if (route.path !== '/') return;
  const { type, ...shelf } = urlState.value;
  const query = mergeShelfQuery(route.query, shelf);
  if (type) query.type = type;
  else delete query.type;
  if (sameQuery(query, route.query)) return;
  writtenQuery = query;
  return router.replace({ query });
}

// A replace still waiting on the typing pause would cancel a navigation started meanwhile,
// so a card writes it first (Back then finds the search) and any other exit drops it.
async function flushUrl() {
  if (urlTimer) await writeUrl();
}
onBeforeRouteLeave(() => {
  clearTimeout(urlTimer);
  urlTimer = null;
});

// Typing waits for a pause (browsers limit how often history can be replaced).
watch(urlState, (next, prev) => {
  if (prev && next.q !== prev.q) {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(writeUrl, 300);
  } else {
    writeUrl();
  }
});

// Links within the app (?type=, ?library=, ?search= from another page's search box) update
// the shelf.
watch(() => route.query, (query) => {
  if (route.path !== '/') return;
  if (writtenQuery && sameQuery(writtenQuery, query)) return;
  writtenQuery = null;
  const next = readShelfQuery(query);
  activeType.value = query.type || defaultType();
  searchQuery.value = next.q;
  sortBy.value = next.sort;
  sortDir.value = next.dir;
  progressFilter.value = next.status;
  genreFilter.value = next.genre;
  addedWithin.value = next.added;
  groupBy.value = next.group;
  libraryId.value = next.library;
  collectionId.value = next.collection;
});

// Per category, so switching back doesn't pop the Genre select in after a round trip.
async function loadGenres() {
  const type = shelfType.value;
  if (cache.genres.has(type)) genres.value = cache.genres.get(type);
  try {
    const params = type !== 'all' ? { mediaType: type } : {};
    const res = await api.get('/items/genres', { params });
    cache.genres.set(type, res.data.genres || []);
    if (type !== shelfType.value) return;
    genres.value = res.data.genres || [];
    if (genreFilter.value && !genres.value.some((g) => g.name === genreFilter.value)) genreFilter.value = '';
  } catch (err) {
    if (type === shelfType.value) genres.value = [];
  }
}

// Items are fetched a page at a time so large libraries don't stall first paint.
const PAGE_SIZE = 1000;
// The server's largest page.
const MAX_PAGE = 5000;
// Rows kept mounted beyond the viewport so a fast scroll doesn't expose a gap.
const BUFFER_ROWS = 4;

const items = ref([]);
const hasMoreServerItems = ref(false);
const continueItems = ref(cache.rows.continueItems || []);
const loading = ref(true);
const loadError = ref('');
const activeMangaItem = ref(null);

const customFolders = ref([]);
const foldersLoaded = ref(false);
const quickFolderInput = ref('');
const allowedFilters = ref(['series', 'creator', 'disk_folder', 'custom_folder']);

// The title whose Add to library picker is open.
const selectedFolderItem = ref(null);

const showBookmarksModal = ref(false);
const selectedBookmarksItem = ref(null);

const showMetadataModal = ref(false);
const selectedMetadataItem = ref(null);

function openBookmarksModal(item) {
  selectedBookmarksItem.value = item;
  showBookmarksModal.value = true;
}

function openMetadataModal(item) {
  selectedMetadataItem.value = item;
  showMetadataModal.value = true;
}

function handleMangaJump({ item, page }) {
  activeMangaItem.value = { ...item, initialPage: page };
}

// Every title card on the page answers the same way.
const itemCardEvents = {
  select: handleItemSelect,
  refresh: refreshAfterChange,
  'add-to-folder': openAddToFolderModal,
  'open-bookmarks': openBookmarksModal,
  'edit-metadata': openMetadataModal
};
const entryGridEvents = { ...itemCardEvents, 'open-series': openSeriesView };

const { cardStyle, setCardStyle, locked: cardStyleLocked } = useShelfCardStyle();
const continueStyle = computed(() => continueRowStyle(cardStyle.value));
const scrollerCardStyle = computed(() => scrollerStyle(cardStyle.value));
// Inside one category every card would carry the same type badge.
const showTypeBadge = computed(() => shelfType.value === 'all');

// Allowed by the server and not hidden by the user (see utils/shelfModes).
const groupingModes = computed(() => {
  const serverModes = normalizeShelfModes(allowedFilters.value);
  const userModes = userShelfModes(authStore.user?.preferences?.enabledGroupingModes);
  const all = [
    // Id "series" kept for saved preferences; this is the A–Z view.
    { id: 'series', label: t('shelf.modes.alphabetical'), short: t('shelf.modes.alphabeticalShort'), icon: ArrowDownAZ },
    { id: 'creator', label: creatorLabel(shelfType.value), short: creatorLabel(shelfType.value), icon: User },
    { id: 'disk_folder', label: t('shelf.modes.diskFolders'), short: t('shelf.modes.diskFoldersShort'), icon: HardDrive },
    { id: 'custom_folder', label: t('shelf.modes.customFolders'), short: t('shelf.modes.customFoldersShort'), icon: FolderHeart }
  ];
  return all.filter((m) => serverModes.includes(m.id) && userModes.includes(m.id));
});

// Immediate, so a link to a mode this person can't use falls back at once.
watch(groupingModes, (newModes) => {
  if (newModes.length > 0 && !newModes.some(m => m.id === groupBy.value)) {
    groupBy.value = newModes[0].id;
  }
}, { immediate: true });

// One whole message per category, so each language can say "continue reading" its own way.
const typeKey = computed(() => (ALL_MEDIA_TYPES.includes(shelfType.value) ? shelfType.value : 'all'));
const continueTitle = computed(() => t(`shelf.continue.${typeKey.value}`));

const displayedContinueItems = computed(() => {
  const enabled = authStore.user?.preferences?.enabledMediaTypes || ALL_MEDIA_TYPES;
  return continueItems.value.filter(i => {
    if (!enabled.includes(i.media_type)) return false;
    if (activeType.value === 'all') return true;
    return i.media_type === activeType.value;
  });
});

// Pinned lists, filtered to the type being browsed; an empty one stays off Home.
const homeShelves = ref(cache.rows.homeShelves || []);
async function fetchHomeShelves() {
  try {
    const res = await api.get('/collections/home');
    homeShelves.value = res.data.shelves || [];
  } catch {
    homeShelves.value = [];
  }
  cache.rows.homeShelves = homeShelves.value;
}
const shownHomeShelves = computed(() => {
  const enabled = authStore.user?.preferences?.enabledMediaTypes || ALL_MEDIA_TYPES;
  return homeShelves.value
    .map((shelf) => ({
      ...shelf,
      items: shelf.items.filter((i) => enabled.includes(i.media_type) && (activeType.value === 'all' || i.media_type === activeType.value))
    }))
    .filter((shelf) => shelf.items.length);
});

// Plinthio's collections in season, cut to the films or shows being browsed.
const featuredRows = ref(cache.rows.featuredRows || []);
async function fetchFeaturedRows() {
  try {
    const res = await api.get('/featured/home');
    featuredRows.value = res.data.collections || [];
  } catch {
    featuredRows.value = [];
  }
  cache.rows.featuredRows = featuredRows.value;
}
const shownFeaturedRows = computed(() => {
  if (hiddenRows.value.includes('featured')) return [];
  const enabled = authStore.user?.preferences?.enabledMediaTypes || ALL_MEDIA_TYPES;
  const type = activeType.value;
  if (type !== 'all' && type !== 'movie' && type !== 'show') return [];
  return featuredRows.value
    .map((c) => ({ ...c, entries: c.entries.filter((e) => enabled.includes(e.kind) && (type === 'all' || e.kind === type)) }))
    .filter((c) => c.entries.length);
});

// The rows above the shelf: the person's order, and which they've hidden (Settings → Shelves).
const homeRowIds = computed(() => homeRowOrder(authStore.user?.preferences?.homeRows));
// (The Live TV row has its own switch, preferences.liveTv.showOnHome, which it reads itself.)
const hiddenRows = computed(() => hiddenHomeRows(authStore.user?.preferences?.homeRows));
// A hidden row's titles stay off Home on every tab: "watching" is video, "reading" the rest.
const shownContinueItems = computed(() => displayedContinueItems.value.filter(
  (i) => !hiddenRows.value.includes(VIDEO_TYPES.includes(i.media_type) ? 'watching' : 'reading')
));

// On "All", video gets its own Continue Watching row; a filtered view has just one row.
const continueWatchingItems = computed(() =>
  activeType.value === 'all'
    ? shownContinueItems.value.filter(i => VIDEO_TYPES.includes(i.media_type))
    : []
);
const continueReadingItems = computed(() =>
  activeType.value === 'all'
    ? shownContinueItems.value.filter(i => !VIDEO_TYPES.includes(i.media_type))
    : shownContinueItems.value
);

const sectionTitle = computed(() => (searchQuery.value
  ? t('shelf.sectionTitle.results', { query: searchQuery.value })
  : t(`shelf.sectionTitle.${typeKey.value}`)));

// The folder a collection link opens, alone.
const shownFolders = computed(() => (collectionId.value
  ? customFolders.value.filter((folder) => !folder.isDefault && String(folder.id) === collectionId.value)
  : customFolders.value));

// The library or collection the shelf is narrowed to, as removable chips in the toolbar.
const scopeChips = computed(() => {
  const chips = [];
  if (libraryId.value) {
    chips.push({ id: 'library', icon: LibraryBig, label: scopedLibrary.value?.name || t('shelf.scope.library') });
  }
  if (collectionId.value) {
    const name = shownFolders.value[0]?.name
      || navStore.lists.find((list) => String(list.id) === collectionId.value)?.name;
    chips.push({ id: 'collection', icon: FolderHeart, label: name || t('shelf.scope.collection') });
  }
  return chips;
});

const filteredItems = computed(() => {
  const enabled = authStore.user?.preferences?.enabledMediaTypes || ALL_MEDIA_TYPES;
  return items.value.filter(item => enabled.includes(item.media_type));
});

// Counted as the cards show them, so a series of four volumes counts once.
function entriesCount(entries) {
  const seriesCount = entries.filter((e) => e.kind === 'series').length;
  const singles = entries.length - seriesCount;
  const series = t('shelf.counts.series', { count: seriesCount });
  const titles = t('shelf.counts.titles', { count: singles });
  if (seriesCount && singles) return t('shelf.counts.seriesAndTitles', { series, titles });
  if (seriesCount) return series;
  return titles;
}

const displayItemCount = computed(() => {
  if (collectionId.value) {
    return entriesCount(folderViews.value[0]?.entries || []);
  }
  if (shelfMode.value === 'custom_folder') {
    return t('shelf.counts.folders', { count: customFolders.value.filter((folder) => !folder.isDefault).length });
  }
  if (shelfMode.value === 'series' && shelfEntries.value.length) {
    return entriesCount(shelfEntries.value);
  }
  return t('shelf.counts.items', { count: filteredItems.value.length });
});

// Movie collections show as one card, or with "All movies" every film on its own.
const EXPAND_KEY = 'plinthio_expand_collections';
const expandCollections = ref((() => { try { return localStorage.getItem(EXPAND_KEY) === '1'; } catch (e) { return false; } })());
watch(expandCollections, (on) => { try { localStorage.setItem(EXPAND_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } });
const shelfOptions = computed(() => ({
  alphabetical: sortBy.value === 'title',
  descending: sortDir.value === 'desc',
  ungroup: expandCollections.value ? (item) => item.media_type === 'movie' : null
}));
const hasMovieCollections = computed(() => filteredItems.value.some((i) => i.media_type === 'movie' && i.series));

const shelfEntries = computed(() => buildShelfEntries(filteredItems.value, shelfOptions.value));

// Windowed rendering: only rows near the viewport are mounted; spacers of exact height stand
// in for the rest so the scrollbar stays honest. Every card style keeps rows of one height.
const gridEl = ref(null);
const gridWrapEl = ref(null);
const gridColumns = ref(6);
const rowHeight = ref(300);
const windowStartRow = ref(0);
const windowEndRow = ref(BUFFER_ROWS * 2);

const totalGridRows = computed(() => Math.ceil(shelfEntries.value.length / gridColumns.value));

const displayedEntries = computed(() =>
  shelfEntries.value.slice(
    windowStartRow.value * gridColumns.value,
    windowEndRow.value * gridColumns.value
  )
);

// rowHeight includes one gap, so a spacer for N rows is exactly N*rowHeight.
const padTopHeight = computed(() =>
  windowStartRow.value > 0 ? windowStartRow.value * rowHeight.value : 0
);
const padBottomHeight = computed(() => {
  const rowsBelow = totalGridRows.value - windowEndRow.value;
  return rowsBelow > 0 ? rowsBelow * rowHeight.value : 0;
});

function resetGridWindow() {
  windowStartRow.value = 0;
  windowEndRow.value = BUFFER_ROWS * 2;
}

// Columns come from the grid's resolved template so CSS breakpoints stay the source of
// truth; row height is measured off a real card.
function measureGrid() {
  const el = gridEl.value;
  if (!el) return;

  const columns = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length;
  if (columns > 0) gridColumns.value = columns;

  const card = el.querySelector('[data-grid-card]');
  if (card) {
    const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
    const measured = card.getBoundingClientRect().height + gap;
    // Ignore sub-pixel jitter, which would re-trigger the render watcher forever.
    if (measured > 0 && Math.abs(measured - rowHeight.value) > 1) rowHeight.value = measured;
  }
}

function updateGridWindow() {
  const el = gridWrapEl.value;
  if (!el || rowHeight.value <= 0) return;

  // Measured from the wrapper, whose top doesn't move as the top spacer grows.
  const gridTop = el.getBoundingClientRect().top + window.scrollY;
  const scrolledIntoGrid = window.scrollY - gridTop;
  const firstVisibleRow = Math.floor(scrolledIntoGrid / rowHeight.value);
  const rowsOnScreen = Math.ceil(window.innerHeight / rowHeight.value);

  windowStartRow.value = Math.max(0, firstVisibleRow - BUFFER_ROWS);
  windowEndRow.value = Math.min(
    totalGridRows.value,
    Math.max(BUFFER_ROWS * 2, firstVisibleRow + rowsOnScreen + BUFFER_ROWS)
  );

  // Prefetch the next page before the window reaches the end of what's loaded.
  const renderedThrough = windowEndRow.value * gridColumns.value;
  if (renderedThrough > shelfEntries.value.length - PAGE_SIZE / 2) {
    loadMoreItems();
  }
}

function remeasureSoon() {
  nextTick(() => {
    measureGrid();
    updateGridWindow();
  });
}

let scrollFrame = null;
function onScroll() {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = null;
    measureGrid();
    updateGridWindow();
  });
}

const entriesByCreator = computed(() => groupEntries(shelfEntries.value, creatorHeading));

// Placeholder creators (folder names, "Unknown Author") go under one Unknown group; see realCreator.
function creatorHeading(entry) {
  return entry.kind === 'series'
    ? realCreator(entry.author, entry.name) || t('common.unknown')
    : realCreator(entry.item.author, entry.item.title) || t('common.unknown');
}

// A series goes under the folder all its titles share (see entryFolder).
const entriesByFolder = computed(() => groupEntries(shelfEntries.value, entryFolder));

const folderViews = computed(() => shownFolders.value.map((folder) => ({
  folder,
  entries: buildShelfEntries(folder.items, { ungroup: shelfOptions.value.ungroup })
})));

// Monotonic request id: a slower earlier request must never overwrite a newer result.
let fetchSeq = 0;
let searchDebounce = null;
// In-flight page fetch; a second request waits on it.
let loadingMore = null;

async function fetchItemPage(offset, limit = PAGE_SIZE) {
  const params = { limit, offset };
  if (fetchType.value !== 'all') params.mediaType = fetchType.value;
  if (libraryId.value) params.libraryId = libraryId.value;
  if (searchQuery.value) params.search = searchQuery.value;
  if (progressFilter.value) params.progress = progressFilter.value;
  if (genreFilter.value) params.genre = genreFilter.value;
  if (addedWithin.value) params.addedWithinDays = addedWithin.value;
  if (sortBy.value !== 'title') params.sort = sortBy.value;
  if (sortDir.value !== defaultDir(sortBy.value)) params.order = sortDir.value;

  const res = await api.get('/items', { params });
  return res.data.items || [];
}

// Bumped when a different view is shown; keys the results block to play the fade-in.
const shelfKey = ref(0);
const refreshing = ref(false);
let shownView = null;
let dimTimer = null;

function currentView() {
  return JSON.stringify([fetchType.value, libraryId.value, searchQuery.value, progressFilter.value, genreFilter.value, addedWithin.value, sortBy.value, sortDir.value]);
}

// Searches aren't kept: there are too many of them and each is cheap to ask again.
function rememberShelf(view) {
  if (searchQuery.value) return;
  cache.setView(view, { items: items.value, hasMore: hasMoreServerItems.value });
}

function showItems(list, hasMore, view) {
  items.value = list;
  hasMoreServerItems.value = hasMore;
  if (view !== shownView) {
    shownView = view;
    shelfKey.value++;
  }
}

async function fetchLibraryItems() {
  const seq = ++fetchSeq;
  const view = currentView();
  const cached = view !== shownView && cache.getView(view);
  clearTimeout(dimTimer);
  loadError.value = '';
  if (cached) {
    showItems(cached.items, cached.hasMore, view);
    loading.value = false;
    remeasureSoon();
  } else if (shownView === null) {
    // First visit: skeleton.
    loading.value = true;
  } else if (view !== shownView) {
    // Keep the current view up; only dim it if the answer is slow enough to notice.
    dimTimer = setTimeout(() => { if (seq === fetchSeq) refreshing.value = true; }, 150);
  }
  // A cached view is refreshed as deep as it had been scrolled, so the page doesn't shrink
  // under a restored scroll position.
  const limit = cached ? Math.min(MAX_PAGE, Math.ceil(cached.items.length / PAGE_SIZE) * PAGE_SIZE) || PAGE_SIZE : PAGE_SIZE;
  try {
    const page = await fetchItemPage(0, limit);
    if (seq !== fetchSeq) return;
    showItems(page, page.length === limit, view);
    rememberShelf(view);
    // Recompute from the actual scroll position rather than assuming the top.
    resetGridWindow();
    remeasureSoon();

    // Grouped modes bucket the whole set, so they need every page.
    if (shelfMode.value !== 'series') loadAllRemainingItems(seq);
  } catch (err) {
    console.error('Failed to fetch items:', err);
    if (seq === fetchSeq && view !== shownView) loadError.value = err.response?.data?.error || t('shelf.errors.load');
  } finally {
    if (seq === fetchSeq) {
      clearTimeout(dimTimer);
      loading.value = false;
      refreshing.value = false;
    }
  }
}

function loadMoreItems() {
  if (!loadingMore && hasMoreServerItems.value) {
    loadingMore = loadNextPage().finally(() => { loadingMore = null; });
  }
  return loadingMore;
}

// Resolves to false when the shelf on screen couldn't get its next page.
async function loadNextPage() {
  const seq = fetchSeq;
  try {
    const page = await fetchItemPage(items.value.length);
    if (seq !== fetchSeq) return; // Stale: the shelf changed.
    // A concurrent scan can shift offsets, so drop rows already loaded.
    const known = new Set(items.value.map((i) => i.id));
    items.value = items.value.concat(page.filter((i) => !known.has(i.id)));
    hasMoreServerItems.value = page.length === PAGE_SIZE;
    rememberShelf(shownView);
  } catch (err) {
    console.error('Failed to load more items:', err);
    if (seq === fetchSeq) return false;
  }
}

async function loadAllRemainingItems(seq) {
  while (hasMoreServerItems.value && seq === fetchSeq) {
    // A failed page stops here rather than asking again in a tight loop.
    if (await loadMoreItems() === false) return;
  }
}

async function fetchContinueItems() {
  try {
    const res = await api.get('/progress/continue');
    continueItems.value = res.data.items || [];
    cache.rows.continueItems = continueItems.value;
  } catch (err) {
    console.warn('Failed to fetch continue items:', err);
  }
}

let foldersRequest = 0;
async function loadCustomFolders() {
  const id = ++foldersRequest;
  try {
    const params = {};
    if (fetchType.value !== 'all') params.mediaType = fetchType.value;
    const res = await api.get('/collections/all-grouped', { params });
    if (id !== foldersRequest) return;
    customFolders.value = res.data.collections || [];
    foldersLoaded.value = true;
  } catch (err) {
    console.warn('Failed to load custom folders:', err);
  }
}

// The side bar recounts, and the watch on its change counter below reloads this view.
function foldersChanged() {
  navStore.changed();
}

async function loadFilterSettings() {
  try {
    const res = await api.get('/settings/filters');
    if (res.data.allowedGroupingModes) {
      allowedFilters.value = res.data.allowedGroupingModes;
    }
  } catch (err) {
    console.warn('Failed to load filter settings:', err);
  }
}

const creatingFolder = ref(false);
async function createQuickFolder() {
  if (!quickFolderInput.value.trim() || creatingFolder.value) return;
  creatingFolder.value = true;
  try {
    await api.post('/collections', { name: quickFolderInput.value.trim(), type: 'collection' });
    quickFolderInput.value = '';
    foldersChanged();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('shelf.errors.createFolder'));
  } finally {
    creatingFolder.value = false;
  }
}

async function deleteCustomFolder(folder) {
  const confirmed = await dialog.confirm({
    title: t('shelf.deleteFolder.title'),
    message: t('shelf.deleteFolder.message', { name: folder.name }),
    confirmText: t('shelf.deleteFolder.confirm'),
    danger: true
  });
  if (!confirmed) return;

  try {
    await api.delete(`/collections/${folder.id}`);
    if (String(folder.id) === collectionId.value) collectionId.value = '';
    foldersChanged();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('shelf.errors.deleteFolder'));
  }
}

// A series card removes every title of that series that's in the folder.
async function removeItemsFromCustomFolder(folderId, items) {
  try {
    for (const item of items) {
      await api.delete(`/collections/${folderId}/items/${item.id}`);
    }
    foldersChanged();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('shelf.errors.removeItem'));
  }
}

function openAddToFolderModal(item) {
  selectedFolderItem.value = item;
}

// Cards open a detail page; playback starts from there.
async function handleItemSelect(item) {
  await flushUrl();
  router.push(detailRoute(item));
}

async function openSeriesView(series) {
  await flushUrl();
  router.push({
    path: `/series/${encodeURIComponent(series.name)}`,
    query: { library: series.libraryId, type: series.mediaType }
  });
}

function closeMangaReader() {
  activeMangaItem.value = null;
  refreshShelf();
}

// After a card action. The allowed grouping modes can't have changed, so they aren't asked again.
function refreshShelf() {
  fetchLibraryItems();
  fetchContinueItems();
  fetchHomeShelves();
  if (shelfMode.value === 'custom_folder') {
    loadCustomFolders();
  }
}

// A card's menu can hide a title or series, which changes the side bar's counts.
function refreshAfterChange() {
  refreshShelf();
  navStore.refresh();
}

// Filter and category changes fetch immediately; search typing is debounced.
watch([progressFilter, genreFilter, addedWithin, sortBy, sortDir], () => {
  resetGridWindow();
  clearTimeout(searchDebounce);
  fetchLibraryItems();
});

watch([fetchType, libraryId, searchQuery], ([type, library], [prevType, prevLibrary]) => {
  resetGridWindow();
  if (type !== prevType || library !== prevLibrary) {
    clearTimeout(searchDebounce);
    fetchLibraryItems();
    // Folders are filtered by category too.
    if (shelfMode.value === 'custom_folder' && type !== prevType) loadCustomFolders();
  } else {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(fetchLibraryItems, 250);
  }
});

watch(shelfType, loadGenres);

// The side bar knows each library's name and type.
watch(libraryId, (id) => { if (id) navStore.load(); }, { immediate: true });

// A library changed anywhere: its Home row and the My libraries view follow.
watch(() => navStore.changes, () => {
  fetchHomeShelves();
  fetchFeaturedRows();
  if (shelfMode.value === 'custom_folder') loadCustomFolders();
});

// Grouping is client-side over the items already loaded.
watch(shelfMode, (mode) => {
  resetGridWindow();
  if (mode === 'custom_folder') {
    loadCustomFolders();
  } else if (mode !== 'series') {
    loadAllRemainingItems(fetchSeq);
  }
});

// A new card style changes the row height and, for the list, the column count.
// Poster size changes the column count without resizing the window.
const themeStore = useThemeStore();
watch(() => themeStore.posterSize, remeasureSoon);

watch(cardStyle, () => {
  resetGridWindow();
  remeasureSoon();
});

// Re-measure first: a resize can change both column count and card height.
function onResize() {
  measureGrid();
  updateGridWindow();
}

// Cards can only be measured once rendered.
watch(displayedEntries, remeasureSoon);

onMounted(() => {
  // A ?type= link wins over the default view.
  if (!route.query.type && authStore.user?.preferences?.defaultView) {
    activeType.value = authStore.user.preferences.defaultView;
  }
  // A search handed over as ?search= is rewritten as ?q=.
  if (route.query.search != null) writeUrl();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  loadGenres();
  window.addEventListener('resize', onResize, { passive: true });
  loadFilterSettings();
  fetchLibraryItems();
  fetchContinueItems();
  fetchHomeShelves();
  fetchFeaturedRows();
  if (shelfMode.value === 'custom_folder') loadCustomFolders();
  // Prefetch the title page chunk while idle so the first tap doesn't wait.
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  idle(() => import('./TitleView.vue').catch(() => {}));
});

onUnmounted(() => {
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('online', updateOnline);
  window.removeEventListener('offline', updateOnline);
  if (scrollFrame) cancelAnimationFrame(scrollFrame);
  clearTimeout(searchDebounce);
  clearTimeout(dimTimer);
  clearTimeout(urlTimer);
});
</script>
