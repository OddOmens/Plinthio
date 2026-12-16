<template>
  <!-- One album: cover, artist, year, genres and length, then its songs by disc. -->
  <div class="min-h-screen bg-background transition-colors" :class="isSidebarLayout ? 'flex flex-col md:flex-row' : 'flex flex-col'">
    <Sidebar v-if="isSidebarLayout" active-type="music" @filter-type="goToShelf" @update:searchQuery="searchShelf" />
    <Navbar v-else active-type="music" @filter-type="goToShelf" @update:searchQuery="searchShelf" />

    <main class="page-width mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-40 flex-1 flex flex-col gap-6 min-w-0">
      <router-link to="/music" class="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 self-start">
        <ArrowLeft class="w-4 h-4" />{{ $t('music.title') }}
      </router-link>

      <div v-if="loading" class="h-40 flex items-center justify-center"><Loader2 class="w-5 h-5 animate-spin text-muted-foreground" /></div>
      <p v-else-if="!album" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('music.albumMissing') }}</p>

      <template v-else>
        <header class="flex flex-col sm:flex-row gap-6 sm:items-end">
          <div class="w-48 sm:w-56 aspect-square rounded-2xl overflow-hidden bg-muted border border-border shadow-xl flex-shrink-0">
            <img v-if="cover" :src="cover" alt="" class="w-full h-full object-cover" />
            <div v-else class="w-full h-full flex items-center justify-center"><Disc3 class="w-16 h-16 text-muted-foreground/60" /></div>
          </div>
          <div class="min-w-0 flex flex-col gap-2">
            <p class="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{{ $t('music.album') }}</p>
            <h1 class="text-3xl sm:text-4xl font-black tracking-tight text-foreground">{{ album.name }}</h1>
            <p class="text-sm text-muted-foreground">
              <router-link v-if="album.artistId" :to="`/music/artist/${album.artistId}`" class="font-semibold text-foreground hover:underline">{{ album.artist }}</router-link>
              <span v-else-if="album.artist" class="font-semibold text-foreground">{{ album.artist }}</span>
              <template v-if="album.year"> · {{ album.year }}</template>
              · {{ songsAndLength(tracks.length, totalSeconds) }}
            </p>
            <p v-if="album.genres?.length" class="flex flex-wrap gap-1.5">
              <router-link v-for="g in album.genres" :key="g" :to="{ path: '/music', query: { tab: 'albums', genre: g } }" class="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground hover:text-foreground">{{ g }}</router-link>
            </p>
            <div class="flex flex-wrap gap-2 mt-2">
              <button type="button" class="btn btn-primary" @click="music.playSongs(tracks, 0)"><Play class="w-4 h-4 fill-current" />{{ $t('music.play') }}</button>
              <button type="button" class="btn btn-secondary" @click="music.playSongs(tracks, 0, { shuffle: true })"><Shuffle class="w-4 h-4" />{{ $t('music.shuffle') }}</button>
              <button type="button" class="btn btn-secondary" @click="music.playNext(tracks)"><ListStart class="w-4 h-4" />{{ $t('music.playNext') }}</button>
              <button type="button" class="btn btn-secondary" @click="music.addToQueue(tracks)"><ListPlus class="w-4 h-4" />{{ $t('music.addToQueue') }}</button>
              <button type="button" class="btn btn-ghost" @click="music.playMix(album.id)"><Radio class="w-4 h-4" />{{ $t('music.startMix') }}</button>
            </div>
          </div>
        </header>

        <p v-if="album.description" class="text-sm text-muted-foreground max-w-3xl whitespace-pre-line">{{ album.description }}</p>

        <section v-for="disc in discs" :key="disc.number">
          <h2 v-if="discs.length > 1" class="text-sm font-semibold text-muted-foreground mb-1 flex items-center gap-2"><Disc3 class="w-4 h-4" />{{ $t('music.disc', { number: disc.number }) }}</h2>
          <SongList :songs="disc.songs" numbered :show-album="false" @play="(i) => music.playSongs(tracks, disc.offset + i)" />
        </section>
      </template>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, Loader2, Disc3, Play, Shuffle, ListStart, ListPlus, Radio } from '@lucide/vue';
import api from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import { useMusicStore } from '../stores/music';
import { coverUrl } from '../utils/cover';
import { songsAndLength } from '../utils/musicFormat';
import Navbar from '../components/Navbar.vue';
import Sidebar from '../components/Sidebar.vue';
import SongList from '../components/music/SongList.vue';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const customizationStore = useCustomizationStore();
const music = useMusicStore();
const isSidebarLayout = computed(() => customizationStore.effectiveLayoutMode(authStore.user) === 'sidebar');

const loading = ref(true);
const album = ref(null);
const tracks = ref([]);

const cover = computed(() => (album.value?.coverId ? coverUrl({ id: album.value.coverId }, { width: 720 }) : ''));
const totalSeconds = computed(() => tracks.value.reduce((s, t) => s + (t.duration || 0), 0));
// Songs grouped by disc; `offset` is where a disc starts in the album's play order.
const discs = computed(() => {
  const out = [];
  tracks.value.forEach((song, i) => {
    const number = song.disc || 1;
    let disc = out.find((d) => d.number === number);
    if (!disc) {
      disc = { number, songs: [], offset: i };
      out.push(disc);
    }
    disc.songs.push(song);
  });
  return out;
});

function goToShelf(type) {
  router.push({ path: '/', query: { type } });
}
function searchShelf(q) {
  router.push({ path: '/', query: { search: q } });
}

async function load() {
  loading.value = true;
  try {
    const res = await api.get(`/music/albums/${route.params.id}`);
    album.value = res.data.album;
    tracks.value = res.data.tracks || [];
    // Opened from a song (search, stats): play from that song.
    if (route.query.play === '1' && route.query.song) {
      const i = tracks.value.findIndex((t) => t.id === route.query.song);
      if (i >= 0) music.playSongs(tracks.value, i);
    }
  } catch {
    album.value = null;
    tracks.value = [];
  } finally {
    loading.value = false;
  }
}

watch(() => route.params.id, (id) => { if (id) load(); }, { immediate: true });
</script>
