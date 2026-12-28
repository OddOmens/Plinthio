<template>
  <AppShell>
    <main class="page-width mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-24 flex-1 flex flex-col gap-6 min-w-0">
      <!-- ─── All libraries ───────────────────────────────────────────────────── -->
      <template v-if="!openListId">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0 max-w-2xl">
            <h1 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('lists.title') }}</h1>
            <p class="text-sm text-muted-foreground mt-1">
              {{ $t('lists.intro') }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              @click="creatingOpen = true"
              class="h-9 px-3 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold flex items-center gap-1.5 transition whitespace-nowrap"
            >
              <Plus class="w-4 h-4" />
              {{ $t('lists.newList') }}
            </button>
            <button
              v-if="authStore.isEditor"
              type="button"
              @click="trackingOpen = true"
              class="h-9 px-3 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 text-sm font-medium flex items-center gap-2 transition whitespace-nowrap"
            >
              <History class="w-4 h-4" aria-hidden="true" />
              {{ $t('lists.tracked.button') }}
            </button>
            <router-link
              to="/requests"
              class="h-9 px-3 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 text-sm font-medium flex items-center gap-2 transition whitespace-nowrap"
            >
              <Inbox class="w-4 h-4" />
              {{ $t('lists.requests') }}
            </router-link>
          </div>
        </div>

        <FeaturedStrip v-if="category === 'all' || category === 'movies' || category === 'shows'" />

        <!-- What the libraries hold, and their names -->
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex flex-wrap items-center gap-1 bg-muted/50 p-1 rounded-xl border border-border max-w-full" role="group" :aria-label="$t('lists.index.filter')">
            <button
              v-for="cat in FILTERS"
              :key="cat.id"
              type="button"
              :aria-pressed="String(category === cat.id)"
              @click="setCategory(cat.id)"
              class="h-8.5 px-3 rounded-lg text-sm font-medium transition flex items-center gap-1.5 flex-shrink-0 whitespace-nowrap"
              :class="category === cat.id ? 'bg-background text-foreground shadow-sm font-semibold' : 'text-muted-foreground hover:text-foreground'"
            >
              <component :is="FILTER_ICONS[cat.id]" class="w-4 h-4" aria-hidden="true" />
              {{ cat.label }}
            </button>
          </div>
          <label class="relative flex-1 min-w-[min(17rem,100%)] max-w-sm">
            <span class="sr-only">{{ $t('lists.index.search') }}</span>
            <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
            <input
              v-model="nameQuery"
              type="search"
              :placeholder="$t('lists.index.search')"
              class="w-full h-9 pl-9 pr-3 rounded-xl bg-background border border-border text-sm text-foreground"
            />
          </label>
        </div>

        <p v-if="error" class="text-sm text-destructive">{{ error }}</p>

        <div v-if="loading" class="poster-grid gap-3 sm:gap-4">
          <div v-for="n in 6" :key="n" class="aspect-[2/3] rounded-xl bg-muted/50 animate-pulse" />
        </div>

        <div v-else-if="!lists.length && !error" class="py-16 px-4 text-center border border-dashed border-border rounded-2xl bg-card/50">
          <FolderHeart class="w-7 h-7 mx-auto text-muted-foreground" />
          <p class="text-sm font-medium text-foreground mt-3">{{ $t('lists.index.none') }}</p>
          <button
            type="button"
            @click="creatingOpen = true"
            class="mt-4 h-9 px-3 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <Plus class="w-4 h-4" />
            {{ $t('lists.newList') }}
          </button>
        </div>

        <p v-else-if="!shownLists.length && !error" class="py-10 text-center text-sm text-muted-foreground">{{ $t('lists.index.noMatch') }}</p>

        <div v-else-if="!error" class="poster-grid gap-x-3 gap-y-6 sm:gap-x-4">
          <!-- Each library as a card: a collage of its first few titles -->
          <button
            v-for="list in shownLists"
            :key="list.id"
            type="button"
            @click="openList(list.id)"
            class="group flex flex-col min-w-0 text-left"
          >
            <div class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border border-border group-hover:border-muted-foreground/40 transition grid grid-cols-2 grid-rows-2 gap-px">
              <template v-if="list.previews?.length">
                <div v-for="n in 4" :key="n" class="bg-muted overflow-hidden">
                  <img
                    v-if="list.previews[n - 1] && previewCover(list.previews[n - 1])"
                    :src="previewCover(list.previews[n - 1])"
                    alt=""
                    loading="lazy"
                    referrerpolicy="no-referrer"
                    class="w-full h-full object-cover"
                    :class="previewClass(list.previews[n - 1])"
                    @error="($event.target.style.visibility = 'hidden')"
                  />
                </div>
              </template>
              <div v-else class="col-span-2 row-span-2 flex items-center justify-center text-muted-foreground">
                <component :is="libraryIcon(list)" class="w-8 h-8" aria-hidden="true" />
              </div>
            </div>
            <p class="mt-2 text-sm font-semibold text-foreground truncate group-hover:underline flex items-center gap-1">
              <Wand2 v-if="list.type === 'smart'" class="w-3.5 h-3.5 text-primary flex-shrink-0" aria-hidden="true" />
              <span class="truncate">{{ list.name }}</span>
              <span v-if="list.type === 'smart'" class="sr-only">, {{ $t('features.smart.badge') }}</span>
            </p>
            <p class="text-xs text-muted-foreground truncate">
              {{ $t('lists.titleCount', { count: list.item_count }) }}<template v-if="scopeLabel(list)"> · {{ scopeLabel(list) }}</template>
            </p>
          </button>

          <!-- The tile carries no words: a narrow column can't fit every language's label. -->
          <button
            type="button"
            @click="creatingOpen = true"
            :aria-label="$t('lists.newList')"
            :title="$t('lists.newList')"
            class="aspect-[2/3] rounded-xl border-2 border-dashed border-border hover:border-muted-foreground/50 hover:bg-muted/30 transition flex items-center justify-center text-muted-foreground"
          >
            <Plus class="w-7 h-7" />
          </button>
        </div>
      </template>

      <!-- ─── One library ─────────────────────────────────────────────────────── -->
      <template v-else>
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0 flex items-start gap-3">
            <button
              type="button"
              @click="closeList"
              class="w-9 h-9 mt-0.5 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 flex items-center justify-center transition active:scale-95 flex-shrink-0"
              :title="$t('lists.allLists')"
              :aria-label="$t('lists.allLists')"
            >
              <ArrowLeft class="w-4 h-4" />
            </button>
            <div class="min-w-0">
              <form v-if="renaming" @submit.prevent="saveRename" class="flex flex-wrap items-center gap-2">
                <input
                  ref="renameInput"
                  v-model="renameValue"
                  type="text"
                  maxlength="200"
                  :aria-label="$t('lists.libraryName')"
                  class="flex-1 min-w-[12rem] h-9 px-3 rounded-xl bg-background border border-border text-base font-semibold text-foreground"
                  @keydown.esc="renaming = false"
                />
                <button type="submit" :disabled="!renameValue.trim() || savingName" class="h-9 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-semibold whitespace-nowrap disabled:opacity-50">
                  {{ $t('common.save') }}
                </button>
                <button type="button" @click="renaming = false" class="h-9 px-3 rounded-xl text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted whitespace-nowrap">
                  {{ $t('common.cancel') }}
                </button>
              </form>
              <h1 v-else class="text-2xl font-bold tracking-tight text-foreground truncate">{{ openListInfo?.name || $t('lists.listFallback') }}</h1>
              <p class="text-sm text-muted-foreground mt-0.5">
                {{ $t('lists.titleCount', { count: entries.length }) }}<template v-if="notOwnedCount"> · {{ $t('lists.notInLibrary', { count: notOwnedCount }) }}</template>
              </p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-if="openListInfo"
              type="button"
              @click="togglePinned"
              class="h-9 px-3 rounded-xl text-sm font-medium flex items-center gap-1.5 transition whitespace-nowrap"
              :class="openListInfo.pinned_home ? 'bg-primary/15 text-primary' : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'"
              :aria-pressed="String(!!openListInfo.pinned_home)"
              :aria-label="$t('features.home.showOnHome')"
              :title="$t('features.home.showOnHomeHint')"
            >
              <Pin class="w-4 h-4" />
              <span class="hidden sm:inline">{{ openListInfo.pinned_home ? $t('features.home.onHome') : $t('features.home.showOnHome') }}</span>
            </button>
            <button
              v-if="isSmart"
              type="button"
              @click="smartEditor = { list: openListInfo, category: openListInfo.category || 'all' }"
              class="h-9 px-3 rounded-xl text-sm font-medium flex items-center gap-1.5 transition bg-secondary text-secondary-foreground hover:bg-secondary/80 whitespace-nowrap"
            >
              <Wand2 class="w-4 h-4" />
              {{ $t('features.smart.editRules') }}
            </button>
            <button
              v-if="canAddExternal"
              type="button"
              @click="showSearch = !showSearch"
              class="h-9 px-3 rounded-xl text-sm font-medium flex items-center gap-1.5 transition whitespace-nowrap"
              :class="showSearch ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'"
            >
              <Plus class="w-4 h-4" />
              {{ $t('lists.addTitles') }}
            </button>
            <button
              v-if="openListInfo"
              type="button"
              @click="startRename"
              class="h-9 px-3 rounded-xl text-sm font-medium flex items-center gap-1.5 transition bg-secondary text-secondary-foreground hover:bg-secondary/80 whitespace-nowrap"
              :aria-label="$t('lists.rename')"
            >
              <Pencil class="w-4 h-4" />
              <span class="hidden sm:inline">{{ $t('lists.rename') }}</span>
            </button>
            <button
              type="button"
              @click="deleteList"
              class="h-9 px-3 rounded-xl text-sm font-medium text-muted-foreground hover:text-destructive hover:bg-muted flex items-center gap-1.5 transition whitespace-nowrap"
              :aria-label="$t('lists.deleteList')"
            >
              <Trash2 class="w-4 h-4" />
              <span class="hidden sm:inline">{{ $t('lists.deleteList') }}</span>
            </button>
          </div>
        </div>

        <p v-if="isSmart" class="text-xs text-muted-foreground -mt-3">{{ $t('features.smart.liveHint') }}</p>

        <div v-if="showSearch && canAddExternal" class="rounded-2xl border border-border bg-card p-4">
          <LibraryTitleSearch
            :list-id="openListId"
            :entries="entries"
            :media-types="listMediaTypes"
            :search-types="searchTypes"
            :allow-tracking="authStore.isEditor"
            @changed="searchChanged"
          />
        </div>

        <!-- Find a title in a long library, or pick several to take out at once. -->
        <div v-if="entries.length && !isSmart" class="flex flex-wrap items-center gap-2">
          <label v-if="entries.length > 6" class="relative flex-1 min-w-[min(15rem,100%)] max-w-sm">
            <span class="sr-only">{{ $t('lists.filter.placeholder') }}</span>
            <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
            <input
              v-model="entryQuery"
              type="search"
              :placeholder="$t('lists.filter.placeholder')"
              class="w-full h-9 pl-9 pr-3 rounded-xl bg-background border border-border text-sm text-foreground"
            />
          </label>
          <template v-if="selecting">
            <span class="text-sm text-muted-foreground whitespace-nowrap" aria-live="polite">{{ $t('lists.select.count', { count: selected.size }) }}</span>
            <button type="button" @click="selectAllShown" class="h-9 px-3 rounded-xl text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted whitespace-nowrap">
              {{ allShownSelected ? $t('lists.select.none') : $t('lists.select.all') }}
            </button>
            <button
              type="button"
              @click="removeSelected"
              :disabled="!selected.size || bulkRemoving"
              class="h-9 px-3 rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90 text-sm font-semibold flex items-center gap-1.5 transition whitespace-nowrap disabled:opacity-50"
            >
              <Trash2 class="w-4 h-4" aria-hidden="true" /> {{ $t('lists.select.remove') }}
            </button>
          </template>
          <button
            type="button"
            @click="toggleSelecting"
            :aria-pressed="String(selecting)"
            class="h-9 px-3 rounded-xl text-sm font-medium flex items-center gap-1.5 transition whitespace-nowrap"
            :class="selecting ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'"
          >
            <ListChecks class="w-4 h-4" aria-hidden="true" />
            {{ selecting ? $t('lists.select.done') : $t('lists.select.start') }}
          </button>
        </div>

        <p v-if="error" class="text-sm text-destructive">{{ error }}</p>

        <div v-if="loadingEntries" class="poster-grid gap-3 sm:gap-4">
          <div v-for="n in 6" :key="n" class="aspect-[2/3] rounded-xl bg-muted/50 animate-pulse" />
        </div>
        <div v-else-if="openListInfo && entries.length === 0" class="py-16 text-center border border-dashed border-border rounded-2xl bg-card/50">
          <ListOrdered class="w-7 h-7 mx-auto text-muted-foreground" />
          <p class="text-sm font-medium text-foreground mt-3">{{ $t('lists.empty.title') }}</p>
          <template v-if="canAddExternal">
            <I18nT keypath="lists.empty.hint" tag="p" class="text-xs text-muted-foreground mt-1">
              <template #addTitles><strong>{{ $t('lists.addTitles') }}</strong></template>
            </I18nT>
            <I18nT keypath="lists.empty.mixedHint" tag="p" class="text-xs text-muted-foreground mt-1">
              <template #dots><strong>...</strong></template>
            </I18nT>
          </template>
          <p v-else-if="isSmart" class="text-xs text-muted-foreground mt-1">{{ $t('lists.empty.smart') }}</p>
        </div>

        <p v-else-if="!shownEntries.length" class="py-10 text-center text-sm text-muted-foreground">{{ $t('lists.filter.noMatch') }}</p>

        <div v-else class="poster-grid gap-x-3 gap-y-6 sm:gap-x-4">
          <div v-for="{ entry, index } in shownEntries" :key="`${entry.kind}:${entry.id}`" class="group flex flex-col min-w-0">
            <component
              :is="selecting ? 'button' : entryLink(entry) ? 'router-link' : 'div'"
              :to="!selecting && entryLink(entry) ? entryLink(entry) : undefined"
              :type="selecting ? 'button' : undefined"
              :role="selecting ? 'checkbox' : undefined"
              :aria-checked="selecting ? String(selected.has(entryKey(entry))) : undefined"
              :aria-label="selecting ? $t('lists.select.toggle', { title: entryTitle(entry) }) : undefined"
              @click="selecting && toggleSelected(entry)"
              class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted transition text-left"
              :class="[
                entryState(entry) === 'not-owned' ? 'border-2 border-dashed border-muted-foreground/30' : 'border border-border group-hover:border-muted-foreground/40',
                selecting && selected.has(entryKey(entry)) ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
              ]"
            >
              <img
                v-if="entryCover(entry) && !brokenCovers.has(entryKey(entry))"
                :src="entryCover(entry)"
                :alt="entryTitle(entry)"
                loading="lazy"
                referrerpolicy="no-referrer"
                class="w-full h-full object-cover"
                :class="entryState(entry) === 'offloaded' ? 'art-offloaded' : entryState(entry) === 'not-owned' ? 'art-not-owned' : ''"
                @error="coverFailed(entry)"
              />
              <div v-else class="w-full h-full flex items-center justify-center text-muted-foreground"><ImageOff class="w-6 h-6" /></div>

              <AvailabilityBadge v-if="entryState(entry) === 'offloaded'" kind="offloaded" :since="entry.kind === 'item' ? entry.item.offloaded_at : null" small class="absolute top-2 left-2" />
              <AvailabilityBadge v-else-if="entryState(entry) === 'not-owned' && !entry.external.request_status" kind="not-owned" small class="absolute top-2 left-2" />
              <span
                v-else-if="entryState(entry) === 'not-owned'"
                class="absolute top-2 left-2 text-[10px] font-semibold px-1.5 py-1 rounded-full leading-none backdrop-blur"
                :class="REQUEST_STATUSES[entry.external.request_status]?.tone"
              >{{ REQUEST_STATUSES[entry.external.request_status]?.label }}</span>
              <span v-if="selecting" class="absolute top-2 right-2 w-6 h-6 rounded-md border-2 flex items-center justify-center shadow" :class="selected.has(entryKey(entry)) ? 'bg-primary border-primary text-primary-foreground' : 'bg-background/80 border-white/80'" aria-hidden="true">
                <Check v-if="selected.has(entryKey(entry))" class="w-3.5 h-3.5 stroke-[3]" />
              </span>
              <span v-else-if="entry.kind === 'item' && entry.item.is_finished" class="absolute top-2 right-2 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                <Check class="w-3.5 h-3.5 stroke-[3]" />
              </span>

              <!-- Order and remove: on hover with a mouse, always on a phone. Not while picking
                   several, nor while a search hides the neighbours a move would swap with. -->
              <div v-if="!isSmart && !selecting" class="absolute bottom-0 inset-x-0 p-1.5 flex items-center justify-between gap-1 bg-gradient-to-t from-black/70 to-transparent sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition">
                <div class="flex gap-1">
                  <template v-if="!filtering">
                    <button type="button" :aria-label="$t('lists.moveEarlier')" :title="$t('lists.moveEarlier')" @click.prevent.stop="move(index, -1)" :disabled="index === 0 || reordering" class="entry-btn"><ChevronLeft class="w-4 h-4" /></button>
                    <button type="button" :aria-label="$t('lists.moveLater')" :title="$t('lists.moveLater')" @click.prevent.stop="move(index, 1)" :disabled="index === entries.length - 1 || reordering" class="entry-btn"><ChevronRight class="w-4 h-4" /></button>
                  </template>
                </div>
                <button type="button" :aria-label="$t('lists.removeFromList')" :title="$t('lists.removeFromList')" @click.prevent.stop="removeEntry(entry)" :disabled="removing.has(entryKey(entry))" class="entry-btn hover:!bg-destructive"><X class="w-4 h-4" /></button>
              </div>
            </component>

            <p class="mt-2 text-sm font-medium line-clamp-2" :class="entryState(entry) === 'owned' ? 'text-foreground' : 'text-muted-foreground'">
              <span class="text-muted-foreground font-mono text-xs mr-1">{{ index + 1 }}.</span>{{ entryTitle(entry) }}
            </p>
            <p v-if="entrySubtitle(entry)" class="text-xs text-muted-foreground truncate">{{ entrySubtitle(entry) }}</p>
            <div v-if="!selecting && (canRequest(entry) || canTrackEntry(entry))" class="mt-1.5 flex flex-wrap items-center gap-1.5">
              <button
                v-if="canRequest(entry)"
                type="button"
                @click="requestEntry(entry)"
                :disabled="requesting.has(entry.id)"
                class="h-7 px-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold flex items-center gap-1 disabled:opacity-50 transition whitespace-nowrap"
                :title="$t('lists.requestHint')"
              >
                <Send class="w-3.5 h-3.5" /> {{ $t('lists.request') }}
              </button>
              <button
                v-if="canTrackEntry(entry)"
                type="button"
                @click="trackEntry(entry)"
                :disabled="trackingEntries.has(entry.id)"
                class="h-7 px-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold flex items-center gap-1 disabled:opacity-50 transition whitespace-nowrap"
                :title="$t('lists.tracked.hint')"
              >
                <History class="w-3.5 h-3.5" /> {{ trackVerb(entry.external.media_type) }}
              </button>
            </div>
          </div>
        </div>
      </template>
    </main>
    <NewLibraryDialog v-if="creatingOpen" @close="creatingOpen = false" @created="created" @smart="startSmart" />
    <TrackTitleDialog v-if="trackingOpen" @close="trackingOpen = false" />
    <Teleport to="body">
      <div v-if="smartEditor" @keydown.escape.stop="smartEditor = null">
        <SmartListEditor
          :list="smartEditor.list"
          :name="smartEditor.name"
          :category="smartEditor.category"
          @close="smartEditor = null"
          @saved="smartSaved"
        />
      </div>
    </Teleport>
  </AppShell>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ListOrdered, ChevronLeft, ChevronRight, X, ArrowLeft, Plus, Check, Trash2, Send, Inbox, ImageOff,
  Wand2, Pin, Pencil, Search, LayoutGrid, FolderHeart, History, ListChecks
} from '@lucide/vue';
import SmartListEditor from '../components/features/SmartListEditor.vue';
import NewLibraryDialog from '../components/libraries/NewLibraryDialog.vue';
import api from '../api/client';
import { coverUrl as buildCoverUrl } from '../utils/cover';
import { SOURCE_LABELS } from '../utils/externalTitle';
import { LIST_CATEGORIES, REQUEST_STATUSES } from '../constants/media';
import { LIST_CATEGORY_ICONS, libraryIcon } from '../composables/useNavItems';
import { useDialogStore } from '../stores/dialog';
import { useNavStore } from '../stores/nav';
import LibraryTitleSearch from '../components/libraries/LibraryTitleSearch.vue';
import TrackTitleDialog from '../components/libraries/TrackTitleDialog.vue';
import FeaturedStrip from '../components/featured/FeaturedStrip.vue';
import { TRACKABLE, trackVerb } from '../components/libraries/tracking';
import { useAuthStore } from '../stores/auth';
import AvailabilityBadge from '../components/AvailabilityBadge.vue';
import AppShell from '../components/AppShell.vue';
import { t } from '../i18n';
import I18nT from '../i18n/I18nT.vue';

const route = useRoute();
const router = useRouter();
const dialog = useDialogStore();
const authStore = useAuthStore();
const trackingOpen = ref(false);
// The side bar counts libraries and their titles, and says when one changed elsewhere.
const navStore = useNavStore();

// Every library is on one page; these only narrow it to what a library holds (or is kept to).
const ALL = 'all';
const FILTERS = [{ id: ALL, mediaTypes: [], get label() { return t('lists.categories.all'); } }, ...LIST_CATEGORIES];
const FILTER_ICONS = { ...LIST_CATEGORY_ICONS, [ALL]: LayoutGrid };
// ?category= from older links (including the old "mixed" tab) still lands on a filter.
const category = computed(() => (FILTERS.some((c) => c.id === route.query.category) ? route.query.category : ALL));
const categoryQuery = () => (category.value === ALL ? {} : { category: category.value });
// Titles from outside the server can be of any kind the library takes.
const ALL_SEARCH_TYPES = [...new Map(LIST_CATEGORIES.flatMap((c) => c.searchTypes).map((type) => [type.id, type])).values()];

const lists = ref([]);
const loading = ref(true);
const error = ref('');
const nameQuery = ref('');

function holds(list, filter) {
  if (filter.id === ALL) return true;
  if (list.category) return list.category === filter.id;
  return (list.media_types || []).some((type) => filter.mediaTypes.includes(type));
}
const shownLists = computed(() => {
  const filter = FILTERS.find((c) => c.id === category.value);
  const query = nameQuery.value.trim().toLocaleLowerCase();
  return lists.value
    .filter((list) => holds(list, filter) && (!query || list.name.toLocaleLowerCase().includes(query)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
});
const scopeLabel = (list) => LIST_CATEGORIES.find((c) => c.id === list.category)?.label || '';

// The open library lives in the URL (?list=…), so Back and shared links work.
const openListId = computed(() => (typeof route.query.list === 'string' ? route.query.list : null));
const openListInfo = ref(null);
const entries = ref([]);
const loadingEntries = ref(false);
const showSearch = ref(false);
const reordering = ref(false);
const requesting = ref(new Set());
const removing = ref(new Set());
// Outside covers can be gone or blocked; those cards fall back to the placeholder.
const brokenCovers = ref(new Set());
function coverFailed(entry) {
  brokenCovers.value = new Set(brokenCovers.value).add(entryKey(entry));
}
// Bumped by every load of either page, so a slow answer for the one left behind is dropped.
let requestId = 0;

function setCategory(id) {
  if (id === category.value) return;
  router.replace({ query: id === ALL ? {} : { category: id } });
}

function openList(id) {
  router.push({ query: { ...categoryQuery(), list: id } });
}
function closeList() {
  router.push({ query: categoryQuery() });
}

watch(openListId, (id) => {
  showSearch.value = false;
  renaming.value = false;
  entryQuery.value = '';
  selecting.value = false;
  selected.value = new Set();
  if (id) loadEntries(id);
  else loadLists();
});

// A library made, renamed, filled or deleted anywhere else (the side bar, a title's menu).
// This page's own changes are already on screen, and reloading for them could undo a newer
// reorder still being saved.
let ownChange = -1;
function announce() {
  navStore.changed();
  ownChange = navStore.changes;
}
watch(() => navStore.changes, (value) => {
  if (value === ownChange) return;
  if (openListId.value) refreshOpen();
  else loadLists({ quiet: true });
});

async function loadLists({ quiet = false } = {}) {
  const id = ++requestId;
  if (!quiet) loading.value = true;
  error.value = '';
  try {
    const res = await api.get('/collections');
    if (id !== requestId) return;
    lists.value = res.data.collections || [];
  } catch (err) {
    if (id !== requestId) return;
    lists.value = [];
    error.value = t('lists.errors.loadLists');
  } finally {
    if (id === requestId) loading.value = false;
  }
}

function previewCover(preview) {
  return preview.item ? buildCoverUrl(preview.item, { width: 180 }) : preview.coverUrl;
}
function previewClass(preview) {
  if (preview.external) return 'art-not-owned';
  return preview.item?.offloaded ? 'art-offloaded' : '';
}

// ─── Creating ───────────────────────────────────────────────────────────────
const creatingOpen = ref(false);

function created(library) {
  announce();
  if (library?.id) openList(library.id);
}
function startSmart(draft) {
  creatingOpen.value = false;
  smartEditor.value = { list: null, name: draft.name, category: draft.category };
}

// ─── One library ────────────────────────────────────────────────────────────
async function loadEntries(listId) {
  const id = ++requestId;
  loadingEntries.value = true;
  error.value = '';
  // Not the last library's name over this one while it loads.
  openListInfo.value = null;
  entries.value = [];
  try {
    const res = await api.get(`/collections/${listId}`);
    if (id !== requestId) return;
    openListInfo.value = res.data.collection;
    entries.value = res.data.entries || [];
  } catch (err) {
    if (id !== requestId) return;
    error.value = err.response?.status === 404 ? t('lists.errors.gone') : t('lists.errors.loadList');
  } finally {
    if (id === requestId) loadingEntries.value = false;
  }
}

async function refreshEntries() {
  const listId = openListId.value;
  const res = await api.get(`/collections/${listId}`);
  if (listId !== openListId.value) return;
  entries.value = res.data.entries || [];
}

// After a change made elsewhere: the open library's name, Home pin and titles, kept in place.
async function refreshOpen() {
  const listId = openListId.value;
  try {
    const res = await api.get(`/collections/${listId}`);
    if (listId !== openListId.value) return;
    openListInfo.value = res.data.collection;
    entries.value = res.data.entries || [];
  } catch (err) {
    if (listId === openListId.value && err.response?.status === 404) closeList();
  }
}

// Smart libraries: their rules pick the titles, so there's nothing to add, order or remove by hand.
const smartEditor = ref(null);
const isSmart = computed(() => openListInfo.value?.type === 'smart');
// Every library filled by hand can keep titles the server doesn't have, of the kinds it takes.
const canAddExternal = computed(() => !!openListInfo.value && !isSmart.value);
const searchTypes = computed(() => LIST_CATEGORIES.find((c) => c.id === openListInfo.value?.category)?.searchTypes || ALL_SEARCH_TYPES);
const listMediaTypes = computed(() => LIST_CATEGORIES.find((c) => c.id === openListInfo.value?.category)?.mediaTypes || []);

// The search panel added or took out a title: the grid follows, and so does the side bar.
async function searchChanged() {
  try {
    await refreshEntries();
  } catch (err) {
    error.value = t('lists.errors.loadList');
  }
  announce();
}

// ─── Finding and picking titles in the open library ─────────────────────────
const entryQuery = ref('');
const filtering = computed(() => !!entryQuery.value.trim());
// Each with its place in the whole library, which moving and numbering use.
const shownEntries = computed(() => {
  const query = entryQuery.value.trim().toLocaleLowerCase();
  const all = entries.value.map((entry, index) => ({ entry, index }));
  if (!query) return all;
  return all.filter(({ entry }) => [entryTitle(entry), entrySubtitle(entry)].join(' ').toLocaleLowerCase().includes(query));
});

const selecting = ref(false);
const selected = ref(new Set());
const bulkRemoving = ref(false);
function toggleSelecting() {
  selecting.value = !selecting.value;
  selected.value = new Set();
}
function toggleSelected(entry) {
  const next = new Set(selected.value);
  const key = entryKey(entry);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  selected.value = next;
}
const allShownSelected = computed(() => shownEntries.value.length > 0 && shownEntries.value.every(({ entry }) => selected.value.has(entryKey(entry))));
function selectAllShown() {
  selected.value = allShownSelected.value ? new Set() : new Set(shownEntries.value.map(({ entry }) => entryKey(entry)));
}
async function removeSelected() {
  const chosen = entries.value.filter((e) => selected.value.has(entryKey(e)));
  if (!chosen.length || bulkRemoving.value) return;
  const ok = await dialog.confirm({
    title: t('lists.select.confirmTitle'),
    message: t('lists.select.confirmMessage', { count: chosen.length }),
    confirmText: t('lists.select.remove'),
    danger: true
  });
  if (!ok) return;
  bulkRemoving.value = true;
  error.value = '';
  const listId = openListId.value;
  const gone = new Set();
  for (const entry of chosen) {
    try {
      await api.delete(entry.kind === 'item' ? `/collections/${listId}/items/${entry.id}` : `/collections/${listId}/external/${entry.id}`);
      gone.add(entryKey(entry));
    } catch (err) {
      error.value = t('lists.errors.remove');
    }
  }
  if (listId === openListId.value) {
    entries.value = entries.value.filter((e) => !gone.has(entryKey(e)));
    selected.value = new Set([...selected.value].filter((key) => !gone.has(key)));
    if (!selected.value.size) selecting.value = false;
  }
  bulkRemoving.value = false;
  announce();
}

// ─── Watched or read, though not on the server ──────────────────────────────
const trackingEntries = ref(new Set());
function canTrackEntry(entry) {
  return authStore.isEditor && entry.kind === 'external' && !entry.external.library_item && TRACKABLE(entry.external.media_type, entry.external.source);
}
async function trackEntry(entry) {
  const ext = entry.external;
  if (trackingEntries.value.has(entry.id)) return;
  trackingEntries.value = new Set(trackingEntries.value).add(entry.id);
  error.value = '';
  try {
    await api.post('/tracked', {
      mediaType: ext.media_type,
      source: ext.source,
      externalId: ext.external_id,
      title: ext.title,
      author: ext.author,
      releaseDate: ext.release_date,
      overview: ext.overview,
      coverUrl: ext.cover_url,
      listId: openListId.value,
      replaceEntryId: entry.id
    });
    await refreshEntries();
    announce();
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.tracked.failed');
  } finally {
    const next = new Set(trackingEntries.value);
    next.delete(entry.id);
    trackingEntries.value = next;
  }
}
function smartSaved(saved) {
  announce();
  if (saved?.id === openListId.value) refreshOpen();
  else if (saved?.id) openList(saved.id);
}
async function togglePinned() {
  const list = openListInfo.value;
  if (!list) return;
  try {
    const res = await api.put(`/collections/${list.id}`, { pinnedHome: !list.pinned_home });
    openListInfo.value = { ...list, pinned_home: !!res.data.collection?.pinned_home };
    announce();
  } catch (err) {
    error.value = err.response?.data?.error || err.message;
  }
}

const renaming = ref(false);
const renameValue = ref('');
const savingName = ref(false);
const renameInput = ref(null);

async function startRename() {
  renameValue.value = openListInfo.value?.name || '';
  renaming.value = true;
  await nextTick();
  renameInput.value?.select();
}

async function saveRename() {
  const list = openListInfo.value;
  const name = renameValue.value.trim();
  if (!list || !name || savingName.value) return;
  savingName.value = true;
  error.value = '';
  try {
    const res = await api.put(`/collections/${list.id}`, { name });
    openListInfo.value = { ...list, name: res.data.collection?.name || name };
    renaming.value = false;
    announce();
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.errors.rename');
  } finally {
    savingName.value = false;
  }
}

async function deleteList() {
  const list = openListInfo.value;
  const ok = await dialog.confirm({
    title: t('lists.deleteDialog.title'),
    message: t('lists.deleteDialog.message', { name: list?.name || t('lists.deleteDialog.thisList') }),
    confirmText: t('common.delete'),
    danger: true
  });
  if (!ok) return;
  error.value = '';
  try {
    await api.delete(`/collections/${openListId.value}`);
    closeList();
    announce();
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.errors.deleteList');
  }
}

// owned (on the server), offloaded (was, and isn't now) or not-owned (never was).
function entryState(entry) {
  if (entry.kind === 'item') return entry.item.offloaded_at ? 'offloaded' : 'owned';
  if (!entry.external.library_item) return 'not-owned';
  return entry.external.library_item.offloaded ? 'offloaded' : 'owned';
}
const notOwnedCount = computed(() => entries.value.filter((e) => entryState(e) === 'not-owned').length);

function entryLink(entry) {
  if (entry.kind === 'item') return `/title/${entry.item.id}`;
  return entry.external.library_item ? `/title/${entry.external.library_item.id}` : null;
}
function entryTitle(entry) {
  return entry.kind === 'item' ? (entry.item.series && entry.item.media_type !== 'movie' ? t('lists.seriesTitle', { series: entry.item.series, title: entry.item.title }) : entry.item.title) : entry.external.title;
}
function entryCover(entry) {
  return entry.kind === 'item' ? buildCoverUrl(entry.item, { width: 360 }) : entry.external.cover_url;
}
function entrySubtitle(entry) {
  if (entry.kind === 'item') return entry.item.release_date?.slice(0, 4) || entry.item.author || '';
  const ext = entry.external;
  return [ext.release_date?.slice(0, 4), SOURCE_LABELS[ext.source] || ext.source].filter(Boolean).join(' · ');
}

// Only external titles the library doesn't have can be requested, and only when nobody has
// an open request for it already (a rejected one can be asked for again).
function canRequest(entry) {
  if (entry.kind !== 'external' || entry.external.library_item) return false;
  const status = entry.external.request_status;
  return !status || status === 'rejected';
}

async function requestEntry(entry) {
  const ext = entry.external;
  requesting.value = new Set(requesting.value).add(entry.id);
  error.value = '';
  try {
    const res = await api.post('/requests', {
      mediaType: ext.media_type,
      source: ext.source,
      externalId: ext.external_id,
      title: ext.title,
      subtitle: ext.subtitle,
      author: ext.author,
      releaseDate: ext.release_date,
      overview: ext.overview,
      coverUrl: ext.cover_url
    });
    ext.request_status = res.data.request?.status || 'pending';
  } catch (err) {
    // Someone else already asked for it — show where that request is at.
    if (err.response?.status === 409 && err.response.data?.status) {
      ext.request_status = err.response.data.status;
    } else {
      error.value = err.response?.data?.error || t('lists.errors.request');
    }
  } finally {
    const next = new Set(requesting.value);
    next.delete(entry.id);
    requesting.value = next;
  }
}

// The new order is applied locally first so the grid doesn't visibly lag a tap, then
// persisted as the full ordering (which is what the reorder endpoint expects).
async function move(index, delta) {
  const target = index + delta;
  if (reordering.value || target < 0 || target >= entries.value.length) return;
  const before = entries.value;
  const reordered = [...before];
  [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
  entries.value = reordered;
  reordering.value = true;
  error.value = '';
  try {
    await api.put(`/collections/${openListId.value}/reorder`, {
      entries: reordered.map((e) => ({ kind: e.kind, id: e.id }))
    });
    // Home shows a pinned library in this order too.
    announce();
  } catch (err) {
    // Put the grid back to the order the server still has.
    if (entries.value === reordered) entries.value = before;
    error.value = t('lists.errors.reorder');
  } finally {
    reordering.value = false;
  }
}

function entryKey(entry) {
  return `${entry.kind}:${entry.id}`;
}

async function removeEntry(entry) {
  const key = entryKey(entry);
  if (removing.value.has(key)) return;
  removing.value = new Set(removing.value).add(key);
  error.value = '';
  try {
    await api.delete(
      entry.kind === 'item'
        ? `/collections/${openListId.value}/items/${entry.id}`
        : `/collections/${openListId.value}/external/${entry.id}`
    );
    entries.value = entries.value.filter((e) => !(e.kind === entry.kind && e.id === entry.id));
    announce();
  } catch (err) {
    error.value = t('lists.errors.remove');
  } finally {
    const next = new Set(removing.value);
    next.delete(key);
    removing.value = next;
  }
}

onMounted(() => {
  if (openListId.value) loadEntries(openListId.value);
  else loadLists();
});
</script>

<style scoped>
.entry-btn {
  @apply w-7 h-7 rounded-lg bg-black/60 text-white flex items-center justify-center transition hover:bg-black/80 disabled:opacity-30;
}
</style>
