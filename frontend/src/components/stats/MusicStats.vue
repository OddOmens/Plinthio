<template>
  <!-- Music in a period: plays, time and how much was heard, then the top songs, artists,
       albums and genres. Songs are ranked by plays rather than time. -->
  <div class="flex flex-col gap-5">
    <dl class="grid grid-cols-2 sm:grid-cols-5 gap-3">
      <div v-for="tile in tiles" :key="tile.key" class="rounded-xl bg-muted/50 border border-border px-3 py-2.5 min-w-0">
        <dt class="text-[11px] text-muted-foreground truncate">{{ tile.label }}</dt>
        <dd class="text-lg font-semibold text-foreground tabular-nums truncate">{{ tile.value }}</dd>
      </div>
    </dl>

    <p v-if="music.mostPlayed" class="text-sm text-muted-foreground">
      <I18nT keypath="music.stats.onRepeat" tag="span">
        <template #title>
          <span class="font-medium text-foreground">{{ music.mostPlayed.title }}</span>
        </template>
        <template #count>{{ $t('music.count.plays', { count: music.mostPlayed.plays, value: n(music.mostPlayed.plays) }) }}</template>
      </I18nT>
    </p>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
      <section v-if="top.songs?.length" class="min-w-0">
        <h4 class="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{{ $t('music.stats.topSongs') }}</h4>
        <ol class="space-y-2">
          <li v-for="(s, i) in top.songs" :key="s.key" class="flex items-center gap-3 min-w-0">
            <span class="w-4 text-xs font-mono text-muted-foreground text-right flex-shrink-0">{{ i + 1 }}</span>
            <img :src="coverUrl({ id: s.itemId }, { width: 80 })" alt="" loading="lazy" class="w-9 h-9 rounded object-cover bg-muted flex-shrink-0" @error="($event.target.style.visibility = 'hidden')" />
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-foreground truncate">{{ s.title }}</p>
              <p class="text-xs text-muted-foreground truncate">{{ [s.artist, s.album].filter(Boolean).join(' · ') }}</p>
            </div>
            <span class="text-xs font-mono text-muted-foreground flex-shrink-0">{{ $t('music.count.plays', { count: s.finishes, value: n(s.finishes) }) }}</span>
          </li>
        </ol>
      </section>

      <div class="flex flex-col gap-5 min-w-0">
        <section v-if="top.artists?.length">
          <h4 class="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{{ $t('music.stats.topArtists') }}</h4>
          <ol class="space-y-1.5">
            <li v-for="(a, i) in top.artists" :key="a.key" class="flex items-center gap-3 min-w-0">
              <span class="w-4 text-xs font-mono text-muted-foreground text-right flex-shrink-0">{{ i + 1 }}</span>
              <router-link :to="{ path: '/music/artist/by-name', query: { name: a.title } }" class="text-sm font-medium text-foreground truncate hover:underline flex-1 min-w-0">{{ a.title }}</router-link>
              <span class="text-xs font-mono text-muted-foreground flex-shrink-0">{{ $t('music.count.plays', { count: a.finishes, value: n(a.finishes) }) }}</span>
            </li>
          </ol>
        </section>
        <section v-if="top.albums?.length">
          <h4 class="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{{ $t('music.stats.topAlbums') }}</h4>
          <ol class="space-y-2">
            <li v-for="(a, i) in top.albums" :key="a.key" class="flex items-center gap-3 min-w-0">
              <span class="w-4 text-xs font-mono text-muted-foreground text-right flex-shrink-0">{{ i + 1 }}</span>
              <img :src="coverUrl({ id: a.itemId }, { width: 80 })" alt="" loading="lazy" class="w-9 h-9 rounded object-cover bg-muted flex-shrink-0" @error="($event.target.style.visibility = 'hidden')" />
              <div class="min-w-0 flex-1">
                <router-link :to="`/music/album/${a.albumId}`" class="text-sm font-medium text-foreground truncate block hover:underline">{{ a.title }}</router-link>
                <p v-if="a.artist" class="text-xs text-muted-foreground truncate">{{ a.artist }}</p>
              </div>
              <span class="text-xs font-mono text-muted-foreground flex-shrink-0">{{ $t('music.count.plays', { count: a.finishes, value: n(a.finishes) }) }}</span>
            </li>
          </ol>
        </section>
        <p v-if="top.genres?.length" class="text-sm text-muted-foreground">
          <span class="text-xs font-semibold uppercase tracking-wide mr-2">{{ $t('music.stats.topGenres') }}</span>
          {{ top.genres.map((g) => g.title).join(' · ') }}
        </p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { t, n } from '../../i18n';
import { coverUrl } from '../../utils/cover';
import { hoursText } from '../../utils/recap';

const props = defineProps({
  // report.music
  music: { type: Object, required: true }
});

const top = computed(() => props.music.top || {});
const tiles = computed(() => [
  { key: 'time', label: t('music.stats.time'), value: hoursText(props.music.seconds || 0) },
  { key: 'plays', label: t('music.stats.plays'), value: n(props.music.plays || 0) },
  { key: 'songs', label: t('music.stats.songs'), value: n(props.music.songs || 0) },
  { key: 'artists', label: t('music.stats.artists'), value: n(props.music.artists || 0) },
  { key: 'albums', label: t('music.stats.albums'), value: n(props.music.albums || 0) }
]);
</script>
