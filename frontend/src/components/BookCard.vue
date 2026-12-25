<template>
  <div
    v-if="variant === 'list'"
    class="group relative flex items-center gap-3 min-w-0 bg-card border border-border hover:border-muted-foreground/30 rounded-xl p-2 pr-1.5 transition-colors cursor-pointer"
    :class="{ 'z-30': menuOpen }"
    @click="select"
  >
    <button type="button" class="flex-shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" :aria-label="item.title" @click.stop="select">
      <MediaPoster :src="cover" :name="item.title" :progress="progress" class="w-11 sm:w-12 aspect-[2/3] rounded-md border border-border/60" />
    </button>
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-1.5 min-w-0">
        <h3 class="text-sm font-semibold text-foreground truncate leading-snug" :title="item.title">{{ item.title }}</h3>
        <span v-if="volumeLabel" class="flex-shrink-0 text-[11px] font-mono font-bold bg-muted text-muted-foreground rounded px-1.5 py-0.5">{{ volumeLabel }}</span>
      </div>
      <p class="text-xs text-muted-foreground truncate mt-0.5">{{ creatorLine }}</p>
      <div class="mt-1 flex items-center gap-x-3 text-xs text-muted-foreground whitespace-nowrap overflow-hidden">
        <span v-if="showType" class="inline-flex items-center gap-1">
          <component :is="typeIcon" class="w-3 h-3" />{{ typeName }}
        </span>
        <span v-if="year" class="font-mono">{{ year }}</span>
        <span v-if="detail.text" class="font-mono" :class="detail.format ? 'uppercase text-[12px]' : ''">{{ detail.text }}</span>
        <span v-if="showMyRating" class="inline-flex items-center gap-1 text-foreground">
          <Star class="w-3 h-3 text-amber-400 fill-amber-400" />{{ $n(myRating) }}
        </span>
        <CheckCircle2 v-if="isDownloaded" class="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" :aria-label="$t('shelf.card.availableOffline')" />
        <Loader2 v-else-if="isDownloading" class="w-3.5 h-3.5 animate-spin flex-shrink-0" :aria-label="$t('shelf.card.downloading')" />
      </div>
    </div>
    <div class="flex-shrink-0 w-16 sm:w-24 flex flex-col items-end gap-1 text-xs text-muted-foreground">
      <span v-if="item.is_finished" class="text-foreground font-semibold flex items-center gap-1">
        <component :is="icons.finished" class="w-3 h-3 text-emerald-500" />
        <span class="hidden sm:inline">{{ $t('shelf.card.finished') }}</span>
      </span>
      <template v-else-if="progress > 0">
        <span class="font-medium font-mono text-foreground">{{ percent }}</span>
        <span class="hidden sm:block w-full h-1 rounded-full bg-muted overflow-hidden">
          <span class="block h-full bg-primary" :style="{ width: `${Math.min(progress, 100)}%` }" />
        </span>
      </template>
    </div>
    <ShelfCardMenu v-bind="menuProps" v-on="menuEvents" />
  </div>

  <div
    v-else
    class="group relative flex flex-col min-w-0"
    :class="[
      variant === 'detailed' ? 'bg-card border border-border hover:border-muted-foreground/30 rounded-xl p-2.5 transition-colors cursor-pointer' : '',
      { 'z-30': menuOpen }
    ]"
  >
    <button
      type="button"
      class="block w-full text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :aria-label="item.title"
      :title="variant === 'poster' ? item.title : undefined"
      @click="select"
    >
      <MediaPoster :src="cover" :name="item.title" :progress="progress" class="w-full aspect-[2/3] rounded-lg border border-border/60">
        <div v-if="showType" class="absolute top-2 left-2 z-10 pointer-events-none">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-background/85 text-foreground backdrop-blur-md text-[12px] font-medium border border-border/80 shadow-sm">
            <component :is="typeIcon" class="w-3 h-3 text-muted-foreground" />
            <span>{{ typeName }}</span>
          </span>
        </div>

        <div
          v-if="showMyRating || isDownloaded || isDownloading"
          class="absolute top-2 right-2 z-10 pointer-events-none flex items-center gap-1"
        >
          <span v-if="showMyRating" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-background/85 text-foreground backdrop-blur-md text-[12px] font-semibold border border-border/80 shadow-sm">
            <Star class="w-3 h-3 text-amber-400 fill-amber-400" />
            {{ $n(myRating) }}
          </span>
          <span
            v-if="isDownloaded || isDownloading"
            class="w-6 h-6 rounded-full bg-background/85 backdrop-blur-md border border-border/80 flex items-center justify-center shadow-sm"
            :title="isDownloaded ? $t('shelf.card.availableOffline') : $t('shelf.card.downloading')"
          >
            <CheckCircle2 v-if="isDownloaded" class="w-3.5 h-3.5 text-emerald-500" />
            <Loader2 v-else class="w-3.5 h-3.5 animate-spin text-muted-foreground" />
          </span>
        </div>

        <div class="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <div class="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg">
            <Play v-if="isTimeBased(item.media_type)" class="w-5 h-5 fill-current ml-0.5" />
            <Book v-else-if="!item.is_finished && !progress" class="w-5 h-5" />
            <BookOpen v-else class="w-5 h-5" />
          </div>
        </div>

        <!-- Without the detailed footer, finished shows on the poster itself. -->
        <span
          v-if="variant !== 'detailed' && item.is_finished"
          class="absolute bottom-2.5 left-2 z-10 w-6 h-6 rounded-full bg-background/85 backdrop-blur-md border border-border/80 flex items-center justify-center shadow-sm pointer-events-none"
          :title="$t('shelf.card.finished')"
        >
          <component :is="icons.finished" class="w-3.5 h-3.5 text-emerald-500" />
        </span>
      </MediaPoster>
    </button>

    <div v-if="variant === 'poster'" class="absolute bottom-2.5 right-1.5 z-20">
      <ShelfCardMenu v-bind="menuProps" v-on="menuEvents" overlay />
    </div>

    <div v-else :class="variant === 'detailed' ? 'mt-2.5 px-1 flex flex-col flex-1' : 'mt-1.5 px-0.5'">
      <div class="flex justify-between gap-1.5" :class="variant === 'detailed' ? 'items-start' : 'items-center'">
        <h3
          @click="select"
          class="text-sm font-semibold text-foreground truncate leading-snug hover:underline underline-offset-2 flex-1 cursor-pointer"
          :title="item.title"
        >
          {{ item.title }}
        </h3>
        <span
          v-if="volumeLabel"
          class="flex-shrink-0 text-[11px] font-mono font-bold bg-muted text-muted-foreground rounded px-1.5 py-0.5 ml-1 self-start mt-0.5"
        >{{ volumeLabel }}</span>
        <ShelfCardMenu v-bind="menuProps" v-on="menuEvents" :class="variant === 'detailed' ? '-mr-1 -my-0.5' : '-mr-1 -my-1'" />
      </div>

      <template v-if="variant === 'detailed'">
        <p class="text-xs text-muted-foreground truncate mt-1">{{ creatorLine }}</p>

        <div class="mt-auto pt-2 flex items-center justify-between text-xs text-muted-foreground">
          <span class="font-mono" :class="detail.format ? 'uppercase text-[12px]' : ''">{{ detail.text }}</span>
          <span v-if="item.is_finished" class="text-foreground font-semibold flex items-center gap-1">
            <component :is="icons.finished" class="w-3 h-3 text-emerald-500" />
            {{ $t('shelf.card.finished') }}
          </span>
          <span v-else-if="progress > 0" class="font-medium font-mono text-foreground">{{ percent }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Book, Play, BookOpen, CheckCircle2, Loader2, Star } from '@lucide/vue';
import MediaPoster from './shelf/MediaPoster.vue';
import ShelfCardMenu from './shelf/ShelfCardMenu.vue';
import { statusIcons, typeLabel, itemDetail, releaseYear } from './shelf/cardInfo';
import { useCustomizationStore } from '../stores/customization';
import { useDownloadsStore } from '../stores/downloads';
import { coverUrl } from '../utils/cover';
import { realCreator, vocabFor, isTimeBased } from '../utils/mediaVocab';
import { mediaTypeIcon } from '../constants/media';
import { t, n } from '../i18n';

const props = defineProps({
  item: { type: Object, required: true },
  inCustomFolder: { type: Boolean, default: false },
  // One of CARD_STYLES (constants/appearance.js).
  variant: { type: String, default: 'detailed' },
  // Off inside a one-type shelf, where every card would say the same thing.
  showType: { type: Boolean, default: true }
});

const emit = defineEmits(['select', 'refresh', 'add-to-folder', 'remove-from-folder', 'open-bookmarks', 'edit-metadata']);

const customizationStore = useCustomizationStore();
const downloads = useDownloadsStore();

const menuOpen = ref(false);
const menuProps = computed(() => ({ item: props.item, inCustomFolder: props.inCustomFolder, open: menuOpen.value }));
const menuEvents = {
  'update:open': (value) => { menuOpen.value = value; },
  refresh: () => emit('refresh'),
  'add-to-folder': (item) => emit('add-to-folder', item),
  'remove-from-folder': (item) => emit('remove-from-folder', item),
  'open-bookmarks': (item) => emit('open-bookmarks', item),
  'edit-metadata': (item) => emit('edit-metadata', item)
};

function select() {
  emit('select', props.item);
}

const cover = computed(() => coverUrl(props.item, { width: 360 }));
const progress = computed(() => props.item.progress_percent || 0);
const percent = computed(() => n(Math.round(progress.value) / 100, { style: 'percent' }));

const isDownloaded = computed(() => downloads.isDownloaded(props.item.id));
const isDownloading = computed(() => downloads.isDownloading(props.item.id));

// Your rating is set from the header of the title page / player; the card just shows it.
const myRating = computed(() => props.item.user_rating ?? null);
const showMyRating = computed(() => customizationStore.ratings.showPersonal && !!myRating.value);

const typeName = computed(() => typeLabel(props.item.media_type));
const typeIcon = computed(() => mediaTypeIcon(props.item.media_type));
const icons = computed(() => statusIcons(props.item.media_type));
const detail = computed(() => itemDetail(props.item));
const year = computed(() => releaseYear(props.item));

// For manga and books inside a series.
const volumeLabel = computed(() => {
  const { volume, media_type: type } = props.item;
  if (volume == null || (type !== 'manga' && type !== 'book')) return '';
  return t('vocab.manga.entry', { number: volume % 1 === 0 ? Math.trunc(volume) : volume });
});

// The real author, not a placeholder ("Unknown Author") or the title repeated.
const creatorLine = computed(() => realCreator(props.item.author, props.item.title) || vocabFor(props.item.media_type).typeSingular);
</script>
