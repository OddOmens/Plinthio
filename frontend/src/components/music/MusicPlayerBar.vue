<template>
  <!-- The music player: a bar along the bottom (cover, song, controls, progress, volume) and a
       queue panel above it. Sits over the audiobook player's spot; only one plays at a time. -->
  <div v-if="music.current" class="fixed inset-x-0 z-50 safe-bottom pointer-events-none" :style="{ bottom: books.currentItem ? '7.25rem' : '0' }">
    <div class="mx-auto max-w-5xl px-3 sm:px-6 pb-3 flex flex-col gap-2">
      <!-- Queue -->
      <div v-if="music.showQueue" class="pointer-events-auto bg-card/95 backdrop-blur-xl border border-border shadow-2xl rounded-2xl max-h-[55vh] flex flex-col overflow-hidden" role="dialog" :aria-label="$t('music.queue.title')">
        <div class="flex items-center justify-between px-4 py-3 border-b border-border">
          <h2 class="text-sm font-semibold text-foreground">{{ $t('music.queue.title') }}</h2>
          <div class="flex items-center gap-1">
            <button type="button" class="btn btn-ghost h-8 text-xs" :disabled="!music.upNext.length" @click="clearUpNext">{{ $t('music.queue.clear') }}</button>
            <button type="button" class="btn btn-ghost btn-icon h-8 w-8" :aria-label="$t('common.close')" @click="music.showQueue = false"><X class="w-4 h-4" /></button>
          </div>
        </div>
        <ol class="overflow-y-auto p-2">
          <li
            v-for="(song, i) in music.queue"
            :key="`${song.id}-${i}`"
            class="group flex items-center gap-3 px-2 py-1.5 rounded-lg"
            :class="i === music.index ? 'bg-primary/10' : i < music.index ? 'opacity-50 hover:opacity-100' : 'hover:bg-muted/50'"
          >
            <img :src="songCover(song, 80)" alt="" loading="lazy" class="w-9 h-9 rounded object-cover bg-muted flex-shrink-0" @error="($event.target.style.visibility = 'hidden')" />
            <button type="button" class="min-w-0 flex-1 text-left" @click="music.jumpTo(i)">
              <p class="text-sm font-medium truncate" :class="i === music.index ? 'text-primary' : 'text-foreground'">{{ song.title }}</p>
              <p class="text-xs text-muted-foreground truncate">{{ song.artist || song.albumArtist }}</p>
            </button>
            <span class="text-xs font-mono text-muted-foreground">{{ formatDuration(song.duration) }}</span>
            <!-- Fixed width, empty on the playing row, so every duration lines up. -->
            <div class="flex w-[5.25rem] flex-shrink-0 justify-end">
            <template v-if="i !== music.index">
              <button type="button" class="btn btn-ghost btn-icon h-7 w-7 opacity-0 group-hover:opacity-100 focus:opacity-100" :disabled="i === 0" :aria-label="$t('music.queue.moveUp', { name: song.title })" @click="music.moveInQueue(i, i - 1)"><ChevronUp class="w-3.5 h-3.5" /></button>
              <button type="button" class="btn btn-ghost btn-icon h-7 w-7 opacity-0 group-hover:opacity-100 focus:opacity-100" :disabled="i === music.queue.length - 1" :aria-label="$t('music.queue.moveDown', { name: song.title })" @click="music.moveInQueue(i, i + 1)"><ChevronDown class="w-3.5 h-3.5" /></button>
              <button type="button" class="btn btn-ghost btn-icon h-7 w-7 opacity-0 group-hover:opacity-100 focus:opacity-100" :aria-label="$t('music.queue.remove', { name: song.title })" @click="music.removeAt(i)"><X class="w-3.5 h-3.5" /></button>
            </template>
            </div>
          </li>
        </ol>
      </div>

      <!-- Bar -->
      <div class="pointer-events-auto bg-card/95 backdrop-blur-xl border border-border shadow-2xl rounded-2xl p-3 flex flex-col gap-2">
        <div class="flex items-center gap-3">
          <router-link :to="song.albumId ? `/music/album/${song.albumId}` : '/music'" class="flex items-center gap-3 min-w-0 flex-1 group">
            <div class="w-11 h-11 rounded-lg overflow-hidden bg-muted flex-shrink-0 border border-border">
              <img :src="songCover(song, 180)" alt="" class="w-full h-full object-cover" @error="($event.target.style.visibility = 'hidden')" />
            </div>
            <div class="min-w-0">
              <p class="text-sm font-semibold text-foreground truncate group-hover:text-primary transition">{{ song.title }}</p>
              <p class="text-[12px] text-muted-foreground truncate">{{ [song.artist || song.albumArtist, song.album].filter(Boolean).join(' · ') }}</p>
            </div>
          </router-link>

          <div class="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            <button type="button" class="ctl hidden sm:flex" :class="music.shuffle ? 'text-primary' : ''" :aria-pressed="String(music.shuffle)" :aria-label="$t('music.shuffle')" :title="$t('music.shuffle')" @click="music.toggleShuffle()"><Shuffle class="w-4 h-4" /></button>
            <button type="button" class="ctl" :aria-label="$t('music.previous')" :title="$t('music.previous')" @click="music.previous()"><SkipBack class="w-4 h-4 fill-current" /></button>
            <button type="button" class="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md active:scale-95 transition" :aria-label="music.isPlaying ? $t('common.pause') : $t('common.play')" @click="music.togglePlay()">
              <Pause v-if="music.isPlaying" class="w-4 h-4 fill-current" />
              <Play v-else class="w-4 h-4 fill-current ml-0.5" />
            </button>
            <button type="button" class="ctl" :aria-label="$t('music.next')" :title="$t('music.next')" :disabled="!music.hasNext" @click="music.next()"><SkipForward class="w-4 h-4 fill-current" /></button>
            <button type="button" class="ctl hidden sm:flex" :class="music.repeat !== 'off' ? 'text-primary' : ''" :aria-label="$t(`music.repeat.${music.repeat}`)" :title="$t(`music.repeat.${music.repeat}`)" @click="music.cycleRepeat()">
              <Repeat1 v-if="music.repeat === 'one'" class="w-4 h-4" />
              <Repeat v-else class="w-4 h-4" />
            </button>
          </div>

          <div class="hidden md:flex items-center gap-2 flex-shrink-0 w-36">
            <button type="button" class="ctl" :aria-label="music.volume ? $t('music.mute') : $t('music.unmute')" @click="toggleMute">
              <VolumeX v-if="!music.volume" class="w-4 h-4" />
              <Volume2 v-else class="w-4 h-4" />
            </button>
            <input type="range" min="0" max="1" step="0.02" :value="music.volume" class="w-full h-1 accent-primary" :aria-label="$t('music.volume')" @input="music.setVolume(parseFloat($event.target.value))" />
          </div>

          <button type="button" class="ctl" :class="music.showQueue ? 'text-primary' : ''" :aria-expanded="String(music.showQueue)" :aria-label="$t('music.queue.title')" :title="$t('music.queue.title')" @click="music.showQueue = !music.showQueue"><ListMusic class="w-4 h-4" /></button>
          <button type="button" class="ctl" :aria-label="$t('music.closePlayer')" :title="$t('music.closePlayer')" @click="music.stop()"><X class="w-4 h-4" /></button>
        </div>

        <div class="flex items-center gap-2 px-1">
          <span class="text-[11px] text-muted-foreground tabular-nums font-mono w-10 text-right">{{ formatDuration(music.currentTime) }}</span>
          <input type="range" min="0" :max="music.duration || song.duration || 1" step="1" :value="music.currentTime" class="flex-1 h-1 accent-primary cursor-pointer" :aria-label="$t('music.position')" @input="music.seek(parseFloat($event.target.value))" />
          <span class="text-[11px] text-muted-foreground tabular-nums font-mono w-10">{{ formatDuration(music.duration || song.duration) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount } from 'vue';
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1, ListMusic, X, Volume2, VolumeX, ChevronUp, ChevronDown } from '@lucide/vue';
import { useMusicStore, songCover } from '../../stores/music';
import { usePlayerStore } from '../../stores/player';
import { formatDuration } from '../../utils/musicFormat';

const music = useMusicStore();
// The audiobook player keeps the bottom spot; this one sits above it while both are open.
const books = usePlayerStore();
const song = computed(() => music.current || {});

let lastVolume = 1;
function toggleMute() {
  if (music.volume) {
    lastVolume = music.volume;
    music.setVolume(0);
  } else {
    music.setVolume(lastVolume || 1);
  }
}

function clearUpNext() {
  music.queue.splice(music.index + 1);
  music.saveQueue();
}

// Space plays and pauses, outside text fields, while music is loaded.
function onKey(e) {
  if (e.code !== 'Space' || !music.current) return;
  const tag = (e.target?.tagName || '').toLowerCase();
  if (['input', 'textarea', 'select', 'button'].includes(tag) || e.target?.isContentEditable) return;
  if (document.querySelector('video')) return;
  e.preventDefault();
  music.togglePlay();
}
onMounted(() => {
  music.restoreQueue();
  window.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.ctl {
  @apply w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition active:scale-95 disabled:opacity-40;
}
</style>
