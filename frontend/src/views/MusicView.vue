<template>
  <!-- Music: Home (rows of albums, songs and artists), Albums, Artists, Songs and Genres, with
       search across all of them. Album and artist pages are routes of their own
       (MusicAlbumView, MusicArtistView). -->
  <div class="min-h-screen bg-background transition-colors" :class="isSidebarLayout ? 'flex flex-col md:flex-row' : 'flex flex-col'">
    <Sidebar v-if="isSidebarLayout" active-type="music" @filter-type="goToShelf" @update:searchQuery="searchShelf" />
    <Navbar v-else active-type="music" @filter-type="goToShelf" @update:searchQuery="searchShelf" />

    <main class="page-width mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-40 flex-1 flex flex-col gap-6 min-w-0">
      <div class="flex flex-wrap items-center gap-3 justify-between">
        <h1 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('music.title') }}</h1>
        <div class="relative w-full sm:w-72">
          <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input v-model="query" type="search" class="field pl-9 w-full" :placeholder="$t('music.search')" :aria-label="$t('music.search')" />
        </div>
      </div>

      <div v-if="!query" class="flex items-center gap-1 bg-muted/50 p-1 rounded-xl border border-border overflow-x-auto no-scrollbar self-start max-w-full" role="tablist">
        <button
          v-for="tab in TABS"
          :key="tab"
          role="tab"
          :aria-selected="String(active === tab)"
          class="h-9 px-3.5 rounded-lg text-sm font-medium whitespace-nowrap transition"
          :class="active === tab ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
          @click="setTab(tab)"
        >{{ $t(`music.tabs.${tab}`) }}</button>
      </div>

      <div v-if="loading && !loaded" class="h-40 flex items-center justify-center"><Loader2 class="w-5 h-5 animate-spin text-muted-foreground" /></div>
      <p v-else-if="failed" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('music.failed') }}</p>

      <!-- ─── Search ─────────────────────────────────────────────────────────────── -->
      <template v-else-if="query">
        <p v-if="!results.artists.length && !results.albums.length && !results.tracks.length" class="text-sm text-muted-foreground">{{ $t('music.noResults', { query }) }}</p>
        <section v-if="results.tracks.length">
          <h2 class="section-title">{{ $t('music.tabs.songs') }}</h2>
          <SongList :songs="results.tracks" covers @play="(i) => music.playSongs(results.tracks, i)" />
        </section>
        <section v-if="results.albums.length">
          <h2 class="section-title">{{ $t('music.tabs.albums') }}</h2>
          <div class="card-grid">
            <AlbumCard v-for="a in results.albums" :key="a.id" :to="`/music/album/${a.id}`" :title="a.name" :subtitle="a.artist" :cover="albumCover(a)" @play="playAlbum(a.id)" />
          </div>
        </section>
        <section v-if="results.artists.length">
          <h2 class="section-title">{{ $t('music.tabs.artists') }}</h2>
          <div class="card-grid">
            <AlbumCard v-for="a in results.artists" :key="a.id" :to="`/music/artist/${a.id}`" :title="a.name" :cover="albumCover(a)" round @play="music.playMix(a.id)" />
          </div>
        </section>
      </template>

      <!-- ─── Home ───────────────────────────────────────────────────────────────── -->
      <template v-else-if="active === 'home'">
        <div v-if="!home.counts.tracks" class="bg-card border border-border rounded-xl p-6 text-center flex flex-col items-center gap-2">
          <Music2 class="w-8 h-8 text-muted-foreground" />
          <p class="font-medium text-foreground">{{ $t('music.empty.title') }}</p>
          <p class="text-sm text-muted-foreground max-w-md">{{ authStore.user?.role === 'admin' ? $t('music.empty.admin') : $t('music.empty.user') }}</p>
        </div>
        <template v-else>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-primary" @click="shuffleAll"><Shuffle class="w-4 h-4" />{{ $t('music.shuffleAll') }}</button>
            <span class="text-sm text-muted-foreground self-center">{{ $t('music.libraryCounts', { songs: $t('music.count.songs', { count: home.counts.tracks, value: n(home.counts.tracks) }), albums: $t('music.count.albums', { count: home.counts.albums, value: n(home.counts.albums) }) }) }}</span>
          </div>

          <section v-if="home.recentlyPlayed.length">
            <h2 class="section-title">{{ $t('music.home.recentlyPlayed') }}</h2>
            <div class="row-scroll no-scrollbar">
              <AlbumCard v-for="a in home.recentlyPlayed" :key="a.id" class="w-36 sm:w-44 flex-shrink-0" :to="`/music/album/${a.id}`" :title="a.name" :subtitle="a.artist" :cover="albumCover(a)" @play="playAlbum(a.id)" />
            </div>
          </section>

          <section v-if="home.mostPlayed.length">
            <div class="flex items-center justify-between">
              <h2 class="section-title">{{ $t('music.home.mostPlayed') }}</h2>
              <button type="button" class="btn btn-ghost h-8 text-xs" @click="music.playSongs(home.mostPlayed, 0)"><Play class="w-3.5 h-3.5" />{{ $t('music.playAll') }}</button>
            </div>
            <SongList :songs="home.mostPlayed.slice(0, 10)" covers show-plays @play="(i) => music.playSongs(home.mostPlayed, i)" />
          </section>

          <section v-if="home.recentlyAdded.length">
            <h2 class="section-title">{{ $t('music.home.recentlyAdded') }}</h2>
            <div class="row-scroll no-scrollbar">
              <AlbumCard v-for="a in home.recentlyAdded" :key="a.id" class="w-36 sm:w-44 flex-shrink-0" :to="`/music/album/${a.id}`" :title="a.name" :subtitle="a.artist" :cover="albumCover(a)" @play="playAlbum(a.id)" />
            </div>
          </section>

          <section v-if="home.topArtists.length">
            <h2 class="section-title">{{ $t('music.home.topArtists') }}</h2>
            <div class="row-scroll no-scrollbar">
              <AlbumCard v-for="a in home.topArtists" :key="a.id" class="w-32 sm:w-36 flex-shrink-0" :to="`/music/artist/${a.id}`" :title="a.name" :cover="albumCover(a)" round @play="music.playMix(a.id)" />
            </div>
          </section>

          <section v-if="home.rediscover.length">
            <div class="flex items-center justify-between">
              <div>
                <h2 class="section-title !mb-0">{{ $t('music.home.rediscover') }}</h2>
                <p class="text-xs text-muted-foreground mb-3">{{ $t('music.home.rediscoverDesc') }}</p>
              </div>
              <button type="button" class="btn btn-ghost h-8 text-xs" @click="music.playSongs(home.rediscover, 0)"><Play class="w-3.5 h-3.5" />{{ $t('music.playAll') }}</button>
            </div>
            <SongList :songs="home.rediscover.slice(0, 8)" covers @play="(i) => music.playSongs(home.rediscover, i)" />
          </section>
        </template>
      </template>

      <!-- ─── Albums / Artists / Songs ───────────────────────────────────────────── -->
      <template v-else-if="active === 'albums' || active === 'artists' || active === 'songs'">
        <div class="flex flex-wrap items-center gap-2">
          <label class="sr-only" for="music-sort">{{ $t('music.sortBy') }}</label>
          <select v-if="active !== 'artists'" id="music-sort" v-model="sort" class="field field-sm w-auto">
            <option v-for="s in SORTS[active]" :key="s" :value="s">{{ $t(`music.sort.${s}`) }}</option>
          </select>
          <label v-if="active === 'artists'" class="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <input v-model="allArtists" type="checkbox" class="w-4 h-4 rounded border-border" />
            {{ $t('music.includeFeatured') }}
          </label>
          <span v-if="genre" class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-primary/10 text-primary text-sm">
            {{ genre }}
            <button type="button" :aria-label="$t('music.clearGenre')" @click="genre = ''"><X class="w-3.5 h-3.5" /></button>
          </span>
          <button v-if="active === 'songs' && list.length" type="button" class="btn btn-secondary h-8 ml-auto" @click="music.playSongs(list, 0, { shuffle: true })"><Shuffle class="w-3.5 h-3.5" />{{ $t('music.shuffle') }}</button>
        </div>

        <div v-if="active === 'albums'" class="card-grid">
          <AlbumCard v-for="a in list" :key="a.id" :to="`/music/album/${a.id}`" :title="a.name" :subtitle="[a.artist, a.year].filter(Boolean).join(' · ')" :cover="albumCover(a)" @play="playAlbum(a.id)" />
        </div>
        <div v-else-if="active === 'artists'" class="card-grid">
          <AlbumCard v-for="a in list" :key="a.id" :to="`/music/artist/${a.id}`" :title="a.name" :subtitle="a.albumCount ? $t('music.count.albums', { count: a.albumCount, value: n(a.albumCount) }) : ''" :cover="albumCover(a)" round @play="music.playMix(a.id)" />
        </div>
        <SongList v-else :songs="list" covers :show-plays="sort === 'plays'" @play="(i) => music.playSongs(list, i)" />

        <p v-if="!loading && !list.length" class="text-sm text-muted-foreground">{{ $t('music.nothingHere') }}</p>
        <div ref="more" class="h-10 flex items-center justify-center">
          <Loader2 v-if="loading && loaded" class="w-4 h-4 animate-spin text-muted-foreground" />
        </div>
      </template>

      <!-- ─── Genres ─────────────────────────────────────────────────────────────── -->
      <template v-else-if="active === 'genres'">
        <div class="flex flex-wrap gap-2">
          <div v-for="g in genres" :key="g.name" class="inline-flex items-center rounded-xl border border-border bg-card overflow-hidden">
            <button type="button" class="px-3 py-2 text-sm font-medium text-foreground hover:bg-muted transition" @click="openGenre(g.name)">
              {{ g.name }} <span class="text-xs text-muted-foreground font-mono ml-1">{{ n(g.count) }}</span>
            </button>
            <button type="button" class="px-2.5 py-2 border-l border-border text-muted-foreground hover:text-foreground hover:bg-muted transition" :aria-label="$t('music.mixOf', { name: g.name })" :title="$t('music.mixOf', { name: g.name })" @click="music.playMix(`genre:${g.name}`)">
              <Radio class="w-4 h-4" />
            </button>
          </div>
        </div>
        <p v-if="!genres.length" class="text-sm text-muted-foreground">{{ $t('music.nothingHere') }}</p>
      </template>
    </main>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Search, Loader2, Shuffle, Play, Radio, X, Music2 } from '@lucide/vue';
import api from '../api/client';
import { n } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import { useMusicStore } from '../stores/music';
import { coverUrl } from '../utils/cover';
import Navbar from '../components/Navbar.vue';
import Sidebar from '../components/Sidebar.vue';
import AlbumCard from '../components/music/AlbumCard.vue';
import SongList from '../components/music/SongList.vue';

const TABS = ['home', 'albums', 'artists', 'songs', 'genres'];
const SORTS = {
  albums: ['title', 'artist', 'added', 'released', 'played', 'plays', 'random'],
  songs: ['title', 'artist', 'added', 'plays', 'played', 'random']
};
const PAGE = 60;

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const customizationStore = useCustomizationStore();
const music = useMusicStore();
const isSidebarLayout = computed(() => customizationStore.effectiveLayoutMode(authStore.user) === 'sidebar');

const active = ref(TABS.includes(route.query.tab) ? route.query.tab : 'home');
const sort = ref(route.query.sort || 'title');
const genre = ref(route.query.genre || '');
const allArtists = ref(false);
const query = ref('');

const loading = ref(false);
const loaded = ref(false);
const failed = ref(false);
const home = reactive({ counts: { tracks: 0, albums: 0 }, recentlyAdded: [], recentlyPlayed: [], mostPlayed: [], rediscover: [], topArtists: [] });
const list = ref([]);
const hasMore = ref(false);
const genres = ref([]);
const results = reactive({ artists: [], albums: [], tracks: [] });
const more = ref(null);

const albumCover = (a) => (a.coverId ? coverUrl({ id: a.coverId }, { width: 360 }) : '');

function goToShelf(type) {
  router.push({ path: '/', query: { type } });
}
function searchShelf(q) {
  query.value = q;
}

function setTab(tab) {
  active.value = tab;
  if (tab === 'albums' && !SORTS.albums.includes(sort.value)) sort.value = 'title';
  if (tab === 'songs' && !SORTS.songs.includes(sort.value)) sort.value = 'title';
}

function openGenre(name) {
  genre.value = name;
  active.value = 'albums';
}

async function playAlbum(id) {
  const res = await api.get(`/music/albums/${id}`);
  music.playSongs(res.data.tracks || [], 0);
}

async function shuffleAll() {
  const res = await api.get('/music/tracks', { params: { sort: 'random', limit: 300 } });
  music.playSongs(res.data.items || [], 0);
}

// One request at a time per view; a newer one makes an older one's answer stale.
let ticket = 0;
async function load({ append = false } = {}) {
  const mine = ++ticket;
  loading.value = true;
  failed.value = false;
  try {
    if (active.value === 'home') {
      const res = await api.get('/music/home');
      if (mine !== ticket) return;
      Object.assign(home, res.data);
    } else if (active.value === 'genres') {
      const res = await api.get('/music/genres');
      if (mine !== ticket) return;
      genres.value = res.data.genres || [];
    } else {
      const path = { albums: '/music/albums', artists: '/music/artists', songs: '/music/tracks' }[active.value];
      const params = { offset: append ? list.value.length : 0, limit: PAGE };
      if (active.value !== 'artists') params.sort = sort.value;
      if (active.value === 'artists' && allArtists.value) params.all = 1;
      if (genre.value) params.genre = genre.value;
      const res = await api.get(path, { params });
      if (mine !== ticket) return;
      list.value = append ? [...list.value, ...(res.data.items || [])] : (res.data.items || []);
      hasMore.value = !!res.data.hasMore;
    }
    loaded.value = true;
  } catch (err) {
    if (mine === ticket) failed.value = true;
  } finally {
    if (mine === ticket) loading.value = false;
  }
}

let searchTimer;
watch(query, (q) => {
  clearTimeout(searchTimer);
  if (!q.trim()) return;
  searchTimer = setTimeout(async () => {
    try {
      const res = await api.get('/music/search', { params: { q: q.trim(), limit: 24 } });
      if (query.value === q) Object.assign(results, res.data);
    } catch {
      // Keep the last results.
    }
  }, 250);
});

watch([active, sort, genre, allArtists], () => {
  const q = { ...route.query, tab: active.value === 'home' ? undefined : active.value };
  q.sort = ['albums', 'songs'].includes(active.value) && sort.value !== 'title' ? sort.value : undefined;
  q.genre = genre.value || undefined;
  router.replace({ query: q });
  list.value = [];
  load();
});

// Endless lists: the next page loads as the bottom comes into view.
let observer;
onMounted(async () => {
  load();
  await nextTick();
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting) && hasMore.value && !loading.value) load({ append: true });
  }, { rootMargin: '400px' });
  watch(more, (el, old) => {
    if (old) observer.unobserve(old);
    if (el) observer.observe(el);
  }, { immediate: true });
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<style scoped>
.section-title {
  @apply text-lg font-semibold text-foreground mb-3;
}
.card-grid {
  @apply grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4;
}
.row-scroll {
  @apply flex gap-4 overflow-x-auto pb-2 -mx-1 px-1;
}
</style>
