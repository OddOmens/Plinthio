<template>
  <!-- Songs as rows: number (or cover), title and artist, album, length, and a menu to play
       next, add to the queue, start a mix or go to the album or artist. Double-click or the
       play button plays the list from that song. -->
  <ol class="divide-y divide-border/60">
    <li
      v-for="(song, i) in songs"
      :key="`${song.id}-${i}`"
      class="group flex items-center gap-3 px-2 sm:px-3 py-2 rounded-lg hover:bg-muted/50 transition"
      :class="isCurrent(song) ? 'bg-primary/5' : ''"
      @dblclick="$emit('play', i)"
    >
      <div class="w-8 flex-shrink-0 flex items-center justify-center text-xs font-mono text-muted-foreground">
        <img v-if="covers" :src="songCover(song, 80)" alt="" loading="lazy" class="w-8 h-8 rounded object-cover bg-muted" @error="($event.target.style.visibility = 'hidden')" />
        <template v-else>
          <span class="group-hover:hidden" :class="isCurrent(song) ? 'text-primary' : ''">
            <AudioLines v-if="isCurrent(song) && music.isPlaying" class="w-4 h-4" />
            <template v-else>{{ numbered ? (song.track || i + 1) : i + 1 }}</template>
          </span>
        </template>
      </div>
      <button
        type="button"
        class="w-8 h-8 -ml-11 rounded-full flex-shrink-0 items-center justify-center text-foreground hidden group-hover:flex focus:flex"
        :class="covers ? 'bg-black/50 text-white' : ''"
        :aria-label="$t('music.playNamed', { name: song.title })"
        @click="$emit('play', i)"
      >
        <Play class="w-3.5 h-3.5 fill-current" />
      </button>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium truncate" :class="isCurrent(song) ? 'text-primary' : 'text-foreground'">{{ song.title }}</p>
        <p class="text-xs text-muted-foreground truncate">
          <template v-for="(a, j) in artistsOf(song)" :key="a">
            <router-link :to="{ path: '/music/artist/by-name', query: { name: a } }" class="hover:underline">{{ a }}</router-link><span v-if="j < artistsOf(song).length - 1">, </span>
          </template>
          <template v-if="showAlbum && song.album"> · <router-link v-if="song.albumId" :to="`/music/album/${song.albumId}`" class="hover:underline">{{ song.album }}</router-link><span v-else>{{ song.album }}</span></template>
        </p>
      </div>
      <span v-if="song.lossless" class="hidden sm:inline text-[10px] font-semibold uppercase tracking-wide text-muted-foreground border border-border rounded px-1">{{ $t('music.lossless') }}</span>
      <span v-if="showPlays && song.playCount" class="hidden sm:inline text-xs text-muted-foreground font-mono">{{ $t('music.count.plays', { count: song.playCount, value: n(song.playCount) }) }}</span>
      <span class="text-xs text-muted-foreground font-mono tabular-nums w-11 text-right">{{ formatDuration(song.duration) }}</span>
      <div class="relative">
        <button type="button" class="btn btn-ghost btn-icon h-8 w-8" :aria-label="$t('music.moreFor', { name: song.title })" :aria-expanded="String(menuFor === i)" @click="menuFor = menuFor === i ? -1 : i">
          <MoreHorizontal class="w-4 h-4" />
        </button>
        <div v-if="menuFor === i" class="absolute right-0 top-9 z-30 w-52 bg-popover border border-border rounded-xl shadow-xl p-1 text-sm" @mouseleave="menuFor = -1">
          <button type="button" class="menu-item" @click="act(() => music.playNext(song))"><ListStart class="w-4 h-4" />{{ $t('music.playNext') }}</button>
          <button type="button" class="menu-item" @click="act(() => music.addToQueue(song))"><ListPlus class="w-4 h-4" />{{ $t('music.addToQueue') }}</button>
          <button type="button" class="menu-item" @click="act(() => music.playMix(song.id))"><Radio class="w-4 h-4" />{{ $t('music.startMix') }}</button>
          <router-link v-if="song.albumId" :to="`/music/album/${song.albumId}`" class="menu-item" @click="menuFor = -1"><Disc3 class="w-4 h-4" />{{ $t('music.goToAlbum') }}</router-link>
          <router-link v-if="artistsOf(song)[0]" :to="{ path: '/music/artist/by-name', query: { name: artistsOf(song)[0] } }" class="menu-item" @click="menuFor = -1"><User class="w-4 h-4" />{{ $t('music.goToArtist') }}</router-link>
        </div>
      </div>
    </li>
  </ol>
</template>

<script setup>
import { ref } from 'vue';
import { Play, MoreHorizontal, ListStart, ListPlus, Radio, Disc3, User, AudioLines } from '@lucide/vue';
import { useMusicStore, songCover } from '../../stores/music';
import { n } from '../../i18n';
import { formatDuration } from '../../utils/musicFormat';

defineProps({
  songs: { type: Array, default: () => [] },
  // Disc track numbers instead of positions (an album).
  numbered: { type: Boolean, default: false },
  covers: { type: Boolean, default: false },
  showAlbum: { type: Boolean, default: true },
  showPlays: { type: Boolean, default: false }
});
defineEmits(['play']);

const music = useMusicStore();
const menuFor = ref(-1);
const isCurrent = (song) => music.current?.id === song.id;
const artistsOf = (song) => (song.artists?.length ? song.artists : [song.artist || song.albumArtist].filter(Boolean));

function act(fn) {
  menuFor.value = -1;
  fn();
}
</script>

<style scoped>
.menu-item {
  @apply w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-foreground hover:bg-muted transition;
}
</style>
