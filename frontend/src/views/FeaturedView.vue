<template>
  <AppShell>
    <main class="page-width mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-24 flex-1 flex flex-col gap-6 min-w-0">
      <!-- ─── Every collection ────────────────────────────────────────────────── -->
      <template v-if="!collectionId">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0 max-w-2xl">
            <h1 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('featured.title') }}</h1>
            <p class="text-sm text-muted-foreground mt-1">{{ $t('featured.intro') }}</p>
          </div>
          <router-link to="/lists" class="h-9 px-3 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 text-sm font-medium flex items-center gap-2 transition whitespace-nowrap">
            <FolderHeart class="w-4 h-4" aria-hidden="true" />
            {{ $t('lists.title') }}
          </router-link>
        </div>

        <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
        <div v-if="loading" class="poster-grid gap-3 sm:gap-4">
          <div v-for="n in 6" :key="n" class="aspect-[2/3] rounded-xl bg-muted/50 animate-pulse" />
        </div>
        <p v-else-if="!collections.length && !error" class="py-12 px-4 text-center text-sm text-muted-foreground border border-dashed border-border rounded-2xl bg-card/50">
          {{ $t('featured.empty') }}
        </p>
        <div v-else class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          <router-link
            v-for="c in collections"
            :key="c.id"
            :to="`/collections/${c.id}`"
            class="group rounded-2xl border border-border bg-card hover:border-muted-foreground/40 transition p-4 flex gap-4 min-w-0"
          >
            <div class="grid grid-cols-2 grid-rows-2 gap-px w-24 sm:w-28 aspect-[2/3] rounded-lg overflow-hidden bg-muted flex-shrink-0">
              <div v-for="n in 4" :key="n" class="bg-muted overflow-hidden">
                <img
                  v-if="c.entries[n - 1] && previewCover(c.entries[n - 1])"
                  :src="previewCover(c.entries[n - 1])"
                  alt=""
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  class="w-full h-full object-cover"
                  :class="c.entries[n - 1].item ? '' : 'art-not-owned'"
                  @error="($event.target.style.visibility = 'hidden')"
                />
              </div>
            </div>
            <div class="min-w-0 flex flex-col gap-1">
              <p class="text-base font-semibold text-foreground flex items-center gap-1.5 group-hover:underline">
                <component :is="featuredIcon(c.icon)" class="w-4 h-4 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                {{ $t(`featured.names.${c.id}`) }}
              </p>
              <p class="text-xs text-muted-foreground">{{ $t(`featured.descriptions.${c.id}`) }}</p>
              <p class="text-xs text-muted-foreground mt-auto pt-2">
                {{ $t('featured.onServer', { count: c.ownedCount }) }}<template v-if="c.suggestionCount"> · {{ $t('featured.suggestions', { count: c.suggestionCount }) }}</template>
              </p>
              <span v-if="c.inSeason" class="self-start text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/15 text-primary">{{ $t('featured.inSeason') }}</span>
              <span v-else class="text-[11px] text-muted-foreground">{{ seasonLabel(c) }}</span>
            </div>
          </router-link>
        </div>
      </template>

      <!-- ─── One collection ──────────────────────────────────────────────────── -->
      <template v-else>
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0 flex items-start gap-3">
            <router-link
              to="/collections"
              class="w-9 h-9 mt-0.5 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 flex items-center justify-center transition flex-shrink-0"
              :title="$t('featured.allCollections')"
              :aria-label="$t('featured.allCollections')"
            >
              <ArrowLeft class="w-4 h-4" />
            </router-link>
            <div class="min-w-0 max-w-2xl">
              <h1 class="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <component v-if="collection" :is="featuredIcon(collection.icon)" class="w-5 h-5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                {{ $t(`featured.names.${collectionId}`) }}
              </h1>
              <p class="text-sm text-muted-foreground mt-0.5">{{ $t(`featured.descriptions.${collectionId}`) }}</p>
              <p v-if="collection" class="text-xs text-muted-foreground mt-1">
                {{ $t('featured.onServer', { count: collection.ownedCount }) }}<template v-if="collection.suggestionCount"> · {{ $t('featured.suggestions', { count: collection.suggestionCount }) }}</template>
                <template v-if="seasonLabel(collection)"> · {{ seasonLabel(collection) }}</template>
              </p>
            </div>
          </div>
          <div v-if="collection" class="flex flex-wrap items-center gap-2">
            <router-link
              v-if="savedId"
              :to="{ path: '/lists', query: { list: savedId } }"
              class="h-9 px-3 rounded-xl bg-primary/15 text-primary text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Check class="w-4 h-4" aria-hidden="true" /> {{ $t('featured.savedTitle') }}
            </router-link>
            <button
              v-else
              type="button"
              @click="saveAsLibrary"
              :disabled="saving"
              :title="$t('featured.saveHint')"
              class="h-9 px-3 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 text-sm font-medium flex items-center gap-1.5 transition whitespace-nowrap disabled:opacity-50"
            >
              <BookmarkPlus class="w-4 h-4" aria-hidden="true" /> {{ $t('featured.saveAsLibrary') }}
            </button>
          </div>
        </div>

        <div v-if="collection && collection.suggestionCount && collection.ownedCount" class="flex flex-wrap items-center gap-1 bg-muted/50 p-1 rounded-xl border border-border self-start max-w-full" role="group" :aria-label="$t('featured.filters.label')">
          <button
            v-for="f in FILTERS"
            :key="f"
            type="button"
            :aria-pressed="String(filter === f)"
            @click="filter = f"
            class="h-8 px-3 rounded-lg text-sm font-medium transition whitespace-nowrap"
            :class="filter === f ? 'bg-background text-foreground shadow-sm font-semibold' : 'text-muted-foreground hover:text-foreground'"
          >
            {{ $t(`featured.filters.${f}`) }}
          </button>
        </div>

        <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
        <div v-if="loading" class="poster-grid gap-3 sm:gap-4">
          <div v-for="n in 12" :key="n" class="aspect-[2/3] rounded-xl bg-muted/50 animate-pulse" />
        </div>
        <template v-else-if="collection">
          <p v-if="!collection.entries.length" class="py-12 text-center text-sm text-muted-foreground">{{ $t('featured.empty') }}</p>
          <p v-else-if="filter === 'owned' && !shown.length" class="py-12 text-center text-sm text-muted-foreground">{{ $t('featured.noneOwned') }}</p>
          <div v-else class="poster-grid gap-x-3 gap-y-6 sm:gap-x-4">
            <FeaturedEntryCard v-for="entry in shown" :key="entry.position" :entry="entry" />
          </div>
        </template>
      </template>
    </main>
  </AppShell>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { ArrowLeft, BookmarkPlus, Check, FolderHeart } from '@lucide/vue';
import AppShell from '../components/AppShell.vue';
import FeaturedEntryCard from '../components/featured/FeaturedEntryCard.vue';
import { featuredIcon } from '../components/featured/featuredIcons';
import api from '../api/client';
import { coverUrl } from '../utils/cover';
import { useNavStore } from '../stores/nav';
import { t, d } from '../i18n';

const route = useRoute();
const navStore = useNavStore();
const FILTERS = ['all', 'owned', 'suggested'];

const collectionId = computed(() => (typeof route.params.id === 'string' && route.params.id ? route.params.id : null));
const collections = ref([]);
const collection = ref(null);
const loading = ref(true);
const error = ref('');
const filter = ref('all');
const saving = ref(false);
const savedId = ref(null);
let requestId = 0;

const shown = computed(() => {
  const entries = collection.value?.entries || [];
  if (filter.value === 'owned') return entries.filter((e) => e.item);
  if (filter.value === 'suggested') return entries.filter((e) => !e.item);
  return entries;
});

function previewCover(entry) {
  if (entry.item?.media_type === 'movie' && entry.item.cover_path) return coverUrl(entry.item, { width: 180 });
  return entry.posterUrl;
}

const dateLabel = (iso) => d(new Date(`${iso}T12:00:00`), { month: 'long', day: 'numeric' });
function seasonLabel(c) {
  if (!c?.seasonal || !c.season) return c?.seasonal ? '' : t('featured.anyTime');
  return c.inSeason ? t('featured.onHomeUntil', { date: dateLabel(c.season.end) }) : t('featured.onHomeFrom', { date: dateLabel(c.season.start) });
}

async function load() {
  const id = ++requestId;
  loading.value = true;
  error.value = '';
  savedId.value = null;
  filter.value = 'all';
  try {
    if (collectionId.value) {
      collection.value = null;
      const res = await api.get(`/featured/${encodeURIComponent(collectionId.value)}`);
      if (id !== requestId) return;
      collection.value = res.data.collection;
    } else {
      const res = await api.get('/featured');
      if (id !== requestId) return;
      collections.value = res.data.collections || [];
    }
  } catch (err) {
    if (id !== requestId) return;
    error.value = err.response?.status === 404 ? t('featured.gone') : t('featured.loadFailed');
  } finally {
    if (id === requestId) loading.value = false;
  }
}

async function saveAsLibrary() {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const res = await api.post(`/featured/${encodeURIComponent(collectionId.value)}/save`, {
      name: t(`featured.names.${collectionId.value}`)
    });
    savedId.value = res.data.collection?.id || null;
    navStore.changed();
  } catch (err) {
    error.value = err.response?.data?.error || t('featured.saveFailed');
  } finally {
    saving.value = false;
  }
}

watch(collectionId, load);
onMounted(load);
</script>
