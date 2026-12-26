<template>
  <!-- One title in a collection from Plinthio: on the server (opens its page), kept as history,
       or a suggestion the server doesn't have, greyed out with Request and Add to library. -->
  <router-link v-if="entry.item" :to="to" class="group flex flex-col min-w-0">
    <div class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border border-border group-hover:border-muted-foreground/40 transition">
      <img
        v-if="cover && !broken"
        :src="cover"
        :alt="entry.title"
        loading="lazy"
        referrerpolicy="no-referrer"
        class="w-full h-full object-cover"
        :class="entry.item.offloaded_at ? 'art-offloaded' : ''"
        @error="broken = true"
      />
      <div v-else class="w-full h-full flex items-center justify-center text-muted-foreground"><ImageOff class="w-6 h-6" aria-hidden="true" /></div>
      <AvailabilityBadge v-if="entry.item.offloaded_at" kind="offloaded" :since="entry.item.offloaded_at" small class="absolute top-2 left-2" />
      <span v-if="entry.item.is_finished" class="absolute top-2 right-2 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow" :title="$t('featured.watched')">
        <Check class="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
        <span class="sr-only">{{ $t('featured.watched') }}</span>
      </span>
    </div>
    <p class="mt-2 text-sm font-medium text-foreground line-clamp-2 group-hover:underline">{{ entry.title }}</p>
    <p v-if="year" class="text-xs text-muted-foreground">{{ year }}</p>
  </router-link>

  <div v-else class="flex flex-col min-w-0">
    <div class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border-2 border-dashed border-muted-foreground/30">
      <img
        v-if="entry.posterUrl && !broken"
        :src="entry.posterUrl"
        :alt="entry.title"
        loading="lazy"
        referrerpolicy="no-referrer"
        class="w-full h-full object-cover art-not-owned"
        @error="broken = true"
      />
      <div v-else class="w-full h-full flex items-center justify-center text-muted-foreground"><ImageOff class="w-6 h-6" aria-hidden="true" /></div>
      <AvailabilityBadge kind="not-owned" small class="absolute top-2 left-2" />
    </div>
    <p class="mt-2 text-sm font-medium text-muted-foreground line-clamp-2">{{ entry.title }}</p>
    <p v-if="year" class="text-xs text-muted-foreground">{{ year }}</p>
    <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
      <MissingFilmAction :part="part" :media-type="mediaType" compact />
      <AddToLibraryButton :payload="payload" compact />
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Check, ImageOff } from '@lucide/vue';
import AvailabilityBadge from '../AvailabilityBadge.vue';
import MissingFilmAction from '../MissingFilmAction.vue';
import AddToLibraryButton from '../libraries/AddToLibraryButton.vue';
import { coverUrl } from '../../utils/cover';
import { detailRoute } from '../../utils/mediaVocab';

// `entry`: one of GET /featured/:id's entries.
const props = defineProps({
  entry: { type: Object, required: true }
});

const broken = ref(false);
const mediaType = computed(() => (props.entry.kind === 'show' ? 'show' : 'movie'));
const year = computed(() => (props.entry.releaseDate || '').slice(0, 4));
// A film's own art; a show's first episode would only have a still, so its poster stands in.
const cover = computed(() => {
  const item = props.entry.item;
  if (item && item.media_type === 'movie' && item.cover_path) return coverUrl(item, { width: 360 });
  return props.entry.posterUrl || (item?.cover_path ? coverUrl(item, { width: 360 }) : '');
});
const to = computed(() => detailRoute(props.entry.item));
// What the request button and the library picker take.
const part = computed(() => ({ ...props.entry, upcoming: false }));
const payload = computed(() => ({
  mediaType: mediaType.value,
  source: 'tmdb',
  externalId: props.entry.tmdbId,
  title: props.entry.title,
  subtitle: null,
  author: null,
  releaseDate: props.entry.releaseDate || null,
  overview: props.entry.overview || null,
  coverUrl: props.entry.posterUrl || null
}));
</script>
