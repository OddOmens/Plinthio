<template>
  <div
    @click="$emit('select', series)"
    class="group relative min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    :class="[rootClass, { 'z-30': menuOpen }]"
    role="link"
    tabindex="0"
    :aria-label="$t('shelf.series.ariaLabel', { name: series.name, units: countLabel })"
    :title="variant === 'poster' ? series.name : undefined"
    @keydown.enter="$emit('select', series)"
  >
    <template v-if="variant === 'list'">
      <MediaPoster :src="cover" :name="series.name" :progress="overallProgress" :done="overallProgress >= 100" class="flex-shrink-0 w-11 sm:w-12 aspect-[2/3] rounded-md border border-border/60" />
      <div class="min-w-0 flex-1">
        <h3 class="text-sm font-semibold text-foreground truncate leading-snug">{{ series.name }}</h3>
        <p class="text-xs text-muted-foreground truncate mt-0.5">{{ creator || vocab.series }}</p>
        <div class="mt-1 flex items-center gap-x-3 text-xs text-muted-foreground whitespace-nowrap overflow-hidden">
          <span v-if="showType" class="inline-flex items-center gap-1">
            <component :is="typeIcon" class="w-3 h-3" />{{ vocab.type }}
          </span>
          <span class="font-mono">{{ countLabel }}</span>
        </div>
      </div>
      <div class="flex-shrink-0 w-16 sm:w-24 flex flex-col items-end gap-1 text-xs text-muted-foreground whitespace-nowrap">
        <span v-if="allDone" class="text-emerald-500 font-semibold flex items-center gap-1">
          <BookCheck class="w-3 h-3" /><span class="hidden sm:inline">{{ doneLabel }}</span>
        </span>
        <template v-else-if="doneCount > 0">
          <span class="font-mono">{{ progressLabel }}</span>
          <span class="hidden sm:block w-full h-1 rounded-full bg-muted overflow-hidden">
            <span class="block h-full bg-primary" :style="{ width: `${overallProgress}%` }" />
          </span>
        </template>
      </div>
      <button v-if="removable" type="button" :class="removeClass" class="flex-shrink-0" v-bind="removeAttrs" @click.stop="$emit('remove', series)" @keydown.enter.stop>
        <FolderMinus class="w-3.5 h-3.5" />
      </button>
      <ShelfCardMenu v-bind="menuProps" v-on="menuEvents" />
    </template>

    <template v-else>
      <div class="relative w-full aspect-[2/3]">
        <!-- Cards peeking out behind the cover say "more than one". -->
        <div
          v-if="series.volumes.length > 2"
          class="absolute inset-0 rounded-lg bg-muted/60 border border-border/40"
          style="transform: translate(5px, -5px) rotate(2deg); z-index: 1"
        />
        <div
          v-if="series.volumes.length > 1"
          class="absolute inset-0 rounded-lg bg-muted/80 border border-border/60"
          style="transform: translate(2px, -2px) rotate(1deg); z-index: 2"
        />

        <MediaPoster
          :src="cover"
          :name="series.name"
          :progress="overallProgress"
          :done="overallProgress >= 100"
          class="!absolute inset-0 rounded-lg border border-border/60"
          style="z-index: 3"
        >
          <div v-if="showType" class="absolute top-2 left-2 z-10 pointer-events-none">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-background/85 text-foreground backdrop-blur-md text-[12px] font-medium border border-border/80 shadow-sm">
              <component :is="typeIcon" class="w-3 h-3 text-muted-foreground" />
              <span>{{ vocab.type }}</span>
            </span>
          </div>

          <!-- Series cards have no folder entry in their menu, so removal sits on the cover. -->
          <button
            v-if="removable"
            type="button"
            @click.stop="$emit('remove', series)"
            @keydown.enter.stop
            class="absolute top-2 right-2 z-20"
            :class="removeClass"
            v-bind="removeAttrs"
          >
            <FolderMinus class="w-3.5 h-3.5" />
          </button>

          <!-- The poster style keeps the bottom-right corner for its menu button. -->
          <div class="absolute bottom-2 z-10 pointer-events-none" :class="variant === 'poster' ? 'left-2' : 'right-2'">
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[12px] font-mono font-bold backdrop-blur-sm">
              {{ countLabel }}
            </span>
          </div>

          <div class="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <div class="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg">
              <Layers class="w-5 h-5" />
            </div>
          </div>
        </MediaPoster>

        <div v-if="variant === 'poster'" class="absolute bottom-2.5 right-1.5 z-20">
          <ShelfCardMenu v-bind="menuProps" v-on="menuEvents" overlay />
        </div>
      </div>

      <div v-if="variant !== 'poster'" :class="variant === 'detailed' ? 'mt-2.5 px-1 flex flex-col flex-1' : 'mt-1.5 px-0.5'">
        <div class="flex justify-between gap-1.5" :class="variant === 'detailed' ? 'items-start' : 'items-center'">
          <h3 class="text-sm font-semibold text-foreground truncate leading-snug flex-1" :title="series.name">
            {{ series.name }}
          </h3>
          <ShelfCardMenu v-bind="menuProps" v-on="menuEvents" class="-mr-1 -my-1.5" />
        </div>
        <template v-if="variant === 'detailed'">
          <p class="text-xs text-muted-foreground truncate mt-0.5">
            {{ creator || vocab.series }}
          </p>
          <!-- One line, always: on a narrow phone card the count gives way to the progress (the
               poster's badge already shows the count) instead of both wrapping into a jumble. -->
          <div class="mt-auto pt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground whitespace-nowrap">
            <span class="font-mono truncate min-w-0" :class="doneCount > 0 ? 'hidden sm:block' : ''">{{ countLabel }}</span>
            <span v-if="allDone" class="text-emerald-500 font-semibold flex items-center gap-1 flex-shrink-0">
              <BookCheck class="w-3 h-3" /> {{ doneLabel }}
            </span>
            <span v-else-if="doneCount > 0" class="font-mono flex-shrink-0" :title="skippedCount ? $t('shelf.series.skipped', { count: skippedCount }) : undefined">
              {{ progressLabel }}
            </span>
          </div>
        </template>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Layers, BookCheck, FolderMinus } from '@lucide/vue';
import MediaPoster from './shelf/MediaPoster.vue';
import ShelfCardMenu from './shelf/ShelfCardMenu.vue';
import { vocabFor, realCreator } from '../utils/mediaVocab';
import { coverUrl } from '../utils/cover';
import { mediaTypeIcon } from '../constants/media';
import { t } from '../i18n';

const props = defineProps({
  // { name, author, mediaType, libraryId, volumes: [ ...items ] } — any media type
  series: { type: Object, required: true },
  removable: { type: Boolean, default: false },
  // One of CARD_STYLES (constants/appearance.js).
  variant: { type: String, default: 'detailed' },
  // Off inside a one-type shelf, where every card would say the same thing.
  showType: { type: Boolean, default: true }
});

const emit = defineEmits(['select', 'remove', 'hidden']);

const ROOT_CLASSES = {
  poster: 'flex flex-col rounded-lg',
  title: 'flex flex-col rounded-lg',
  detailed: 'flex flex-col bg-card border border-border hover:border-muted-foreground/30 rounded-xl p-2.5 transition-colors',
  list: 'flex items-center gap-3 bg-card border border-border hover:border-muted-foreground/30 rounded-xl p-2 pr-1.5 transition-colors'
};
const rootClass = computed(() => ROOT_CLASSES[props.variant] || ROOT_CLASSES.detailed);

const removeClass = 'w-7 h-7 rounded-full bg-background/85 backdrop-blur-md border border-border/80 text-muted-foreground hover:text-destructive flex items-center justify-center shadow-sm transition';
const removeAttrs = computed(() => ({
  'aria-label': t('shelf.series.removeFromThisFolder', { name: props.series.name }),
  title: t('shelf.series.removeFromFolder')
}));

const menuOpen = ref(false);
const menuProps = computed(() => ({ series: props.series, open: menuOpen.value }));
const menuEvents = {
  'update:open': (value) => { menuOpen.value = value; },
  refresh: () => emit('hidden')
};

const mediaType = computed(() => props.series.mediaType || props.series.volumes[0]?.media_type || 'manga');
const vocab = computed(() => vocabFor(mediaType.value));
const typeIcon = computed(() => mediaTypeIcon(mediaType.value, Layers));
const countLabel = computed(() => vocab.value.count(props.series.volumes.length));
const creator = computed(() => realCreator(props.series.author, props.series.name));

// The first volume's cover (volumes are sorted); a stand-in when it has none.
const cover = computed(() => {
  const first = props.series.volumes[0];
  return first?.cover_path ? coverUrl(first, { width: 360 }) : '';
});

const finishedCount = computed(() => props.series.volumes.filter((v) => v.is_finished).length);
// Skipped (e.g. covered by the anime) counts toward "done" but not toward "read".
const skippedCount = computed(() => props.series.volumes.filter((v) => !v.is_finished && v.is_skipped).length);
const doneCount = computed(() => finishedCount.value + skippedCount.value);
const allDone = computed(() => doneCount.value === props.series.volumes.length);
const doneLabel = computed(() => (skippedCount.value ? t('shelf.series.caughtUp') : t(`vocab.${vocab.value.mediaType}.allDone`)));
const progressLabel = computed(() => t(
  skippedCount.value ? 'shelf.series.doneCount' : `vocab.${vocab.value.mediaType}.progress`,
  { count: doneCount.value, total: props.series.volumes.length }
));

const overallProgress = computed(() => {
  const vols = props.series.volumes;
  if (!vols.length) return 0;
  const total = vols.reduce((sum, v) => sum + (v.is_finished || v.is_skipped ? 100 : (v.progress_percent || 0)), 0);
  return Math.round(total / vols.length);
});
</script>
