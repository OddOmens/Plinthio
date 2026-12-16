<template>
  <!-- One artist: their most played songs, their albums, and albums they appear on. -->
  <div class="min-h-screen bg-background transition-colors" :class="isSidebarLayout ? 'flex flex-col md:flex-row' : 'flex flex-col'">
    <Sidebar v-if="isSidebarLayout" active-type="music" @filter-type="goToShelf" @update:searchQuery="searchShelf" />
    <Navbar v-else active-type="music" @filter-type="goToShelf" @update:searchQuery="searchShelf" />

    <main class="page-width mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-40 flex-1 flex flex-col gap-6 min-w-0">
      <router-link to="/music?tab=artists" class="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 self-start">
        <ArrowLeft class="w-4 h-4" />{{ $t('music.tabs.artists') }}
      </router-link>

      <div v-if="loading" class="h-40 flex items-center justify-center"><Loader2 class="w-5 h-5 animate-spin text-muted-foreground" /></div>
      <p v-else-if="!artist" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('music.artistMissing') }}</p>

      <template v-else>
        <header class="flex flex-col sm:flex-row gap-6 sm:items-end">
          <div class="w-40 sm:w-48 aspect-square rounded-full overflow-hidden bg-muted border border-border shadow-xl flex-shrink-0">
            <img v-if="artist.coverId" :src="coverUrl({ id: artist.coverId }, { width: 480 })" alt="" class="w-full h-full object-cover" />
            <div v-else class="w-full h-full flex items-center justify-center"><User class="w-14 h-14 text-muted-foreground/60" /></div>
          </div>
          <div class="min-w-0 flex flex-col gap-2">
            <p class="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{{ $t('music.artist') }}</p>
            <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-foreground">{{ artist.name }}</h1>
            <p class="text-sm text-muted-foreground">
              {{ [
                artist.albumCount ? $t('music.count.albums', { count: artist.albumCount, value: n(artist.albumCount) }) : null,
                artist.trackCount ? $t('music.count.songs', { count: artist.trackCount, value: n(artist.trackCount) }) : null,
                artist.playCount ? $t('music.count.plays', { count: artist.playCount, value: n(artist.playCount) }) : null
              ].filter(Boolean).join(' · ') }}
            </p>
            <div class="flex flex-wrap gap-2 mt-2">
              <button type="button" class="btn btn-primary" @click="shuffleArtist"><Shuffle class="w-4 h-4" />{{ $t('music.shuffle') }}</button>
              <button type="button" class="btn btn-secondary" @click="music.playMix(artist.id)"><Radio class="w-4 h-4" />{{ $t('music.startMix') }}</button>
            </div>
          </div>
        </header>

        <section v-if="topTracks.length">
          <h2 class="text-lg font-semibold text-foreground mb-2">{{ $t('music.popular') }}</h2>
          <SongList :songs="topTracks" covers show-plays @play="(i) => music.playSongs(topTracks, i)" />
        </section>

        <section v-if="albums.length">
          <h2 class="text-lg font-semibold text-foreground mb-3">{{ $t('music.tabs.albums') }}</h2>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            <AlbumCard v-for="a in albums" :key="a.id" :to="`/music/album/${a.id}`" :title="a.name" :subtitle="a.year ? String(a.year) : ''" :cover="a.coverId ? coverUrl({ id: a.coverId }, { width: 360 }) : ''" @play="playAlbum(a.id)" />
          </div>
        </section>

        <section v-if="appearsOn.length">
          <h2 class="text-lg font-semibold text-foreground mb-3">{{ $t('music.appearsOn') }}</h2>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            <AlbumCard v-for="a in appearsOn" :key="a.id" :to="`/music/album/${a.id}`" :title="a.name" :subtitle="a.artist" :cover="a.coverId ? coverUrl({ id: a.coverId }, { width: 360 }) : ''" @play="playAlbum(a.id)" />
          </div>
        </section>
      </template>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, Loader2, User, Shuffle, Radio } from '@lucide/vue';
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

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const customizationStore = useCustomizationStore();
const music = useMusicStore();
const isSidebarLayout = computed(() => customizationStore.effectiveLayoutMode(authStore.user) === 'sidebar');

const loading = ref(true);
const artist = ref(null);
const albums = ref([]);
const appearsOn = ref([]);
const topTracks = ref([]);

function goToShelf(type) {
  router.push({ path: '/', query: { type } });
}
function searchShelf(q) {
  router.push({ path: '/', query: { search: q } });
}

async function playAlbum(id) {
  const res = await api.get(`/music/albums/${id}`);
  music.playSongs(res.data.tracks || [], 0);
}

async function shuffleArtist() {
  const res = await api.get(`/music/artists/${artist.value.id}/tracks`);
  music.playSongs(res.data.tracks || [], 0, { shuffle: true });
}

async function load() {
  loading.value = true;
  try {
    // Stats and song lists link by name (/music/artist/by-name?name=…).
    const id = route.params.id;
    const res = await api.get(`/music/artists/${id}`, { params: id === 'by-name' ? { name: route.query.name } : {} });
    artist.value = res.data.artist;
    albums.value = res.data.albums || [];
    appearsOn.value = res.data.appearsOn || [];
    topTracks.value = res.data.topTracks || [];
  } catch {
    artist.value = null;
  } finally {
    loading.value = false;
  }
}

watch(() => [route.params.id, route.query.name], () => { if (route.params.id) load(); }, { immediate: true });
</script>
