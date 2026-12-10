<template>
  <div
    class="group relative flex flex-col bg-card border border-border hover:border-muted-foreground/30 rounded-xl p-2.5 transition-colors cursor-pointer"
    :class="{ 'z-30': showMenu }"
  >
    <div
      @click="$emit('select', item)"
      class="relative w-full aspect-[2/3] rounded-lg overflow-hidden bg-muted/40 border border-border/60"
    >
      <!-- Skeleton shimmer while cover loads -->
      <div
        v-if="!imgLoaded"
        class="absolute inset-0 bg-muted/60 animate-pulse rounded-lg"
      />
      <img
        :src="coverUrl"
        :alt="item.title"
        loading="lazy"
        decoding="async"
        class="w-full h-full object-cover transition-opacity duration-300"
        :class="imgLoaded ? 'opacity-100' : 'opacity-0'"
        @load="imgLoaded = true"
        @error="imgLoaded = true"
      />

      <div class="absolute top-2 left-2 z-10 pointer-events-none">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-background/85 text-foreground backdrop-blur-md text-[12px] font-medium border border-border/80 shadow-sm">
          <component :is="badgeIcon" class="w-3 h-3 text-muted-foreground" />
          <span>{{ typeLabel }}</span>
        </span>
      </div>

      <!-- Top-right badges: your star rating (when you've given one) and offline state -->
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

      <!-- Quick Action Overlay on Hover -->
      <div class="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
        <div class="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg">
          <Play v-if="item.media_type === 'audiobook' || item.media_type === 'podcast' || item.media_type === 'show' || item.media_type === 'movie' || item.media_type === 'anime'" class="w-5 h-5 fill-current ml-0.5" />
          <Book v-else-if="!item.is_finished && !hasProgress" class="w-5 h-5" />
          <BookOpen v-else class="w-5 h-5" />
        </div>
      </div>

      <!-- Reading / Playback Progress Bar -->
      <div v-if="hasProgress" class="absolute bottom-0 inset-x-0 h-1.5 bg-background/70">
        <div
          class="h-full bg-primary transition-all duration-300"
          :style="{ width: `${item.progress_percent}%` }"
        ></div>
      </div>
    </div>

    <div class="mt-2.5 px-1 flex flex-col flex-1">
      <div class="flex items-start justify-between gap-1.5">
        <h3
          @click="$emit('select', item)"
          class="text-sm font-semibold text-foreground truncate leading-snug hover:underline underline-offset-2 flex-1"
          :title="item.title"
        >
          {{ item.title }}
        </h3>
        <!-- Volume number pill — shown for manga/book items inside a series -->
        <span
          v-if="item.volume != null && (item.media_type === 'manga' || item.media_type === 'book')"
          class="flex-shrink-0 text-[11px] font-mono font-bold bg-muted text-muted-foreground rounded px-1.5 py-0.5 ml-1 self-start mt-0.5"
        >{{ $t('vocab.manga.entry', { number: item.volume % 1 === 0 ? Math.trunc(item.volume) : item.volume }) }}</span>

        <!-- Menu trigger (always visible on touch, 34px target) -->
        <div class="relative">
          <button :aria-label="$t('shelf.card.options')"
            type="button"
            @click.stop="showMenu = !showMenu"
            class="w-9 h-9 -mr-1 -my-0.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted/70 flex items-center justify-center transition opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 active:scale-95"
            :title="$t('shelf.card.options')"
          >
            <MoreVertical class="w-4 h-4" />
          </button>

          <!-- Menu: a dropdown beside the button, or a sheet on a phone. -->
          <ActionSheet
            v-model:open="showMenu"
            :title="item.title"
            :label="$t('shelf.card.optionsFor', { title: item.title })"
            v-slot="{ itemClass }"
          >
            <div class="pb-1">
              <button
                type="button"
                @click="toggleFinished"
                :class="itemClass"
              >
                <component :is="item.is_finished ? inProgressIcon : finishedIcon" class="w-4 h-4 text-muted-foreground" />
                <span>{{ item.is_finished ? $t('shelf.card.markInProgress') : $t('shelf.card.markFinished') }}</span>
              </button>
              <button
                type="button"
                @click="openFolderDialog"
                :class="itemClass"
              >
                <FolderPlus class="w-4 h-4 text-muted-foreground" />
                <span>{{ $t('shelf.card.addToFolder') }}</span>
              </button>
              <button
                v-if="inCustomFolder"
                type="button"
                @click="$emit('remove-from-folder', item)"
                :class="[itemClass, 'text-destructive']"
              >
                <FolderMinus class="w-4 h-4" />
                <span>{{ $t('shelf.card.removeFromFolder') }}</span>
              </button>
              <button
                type="button"
                @click="openBookmarksDialog"
                :class="itemClass"
              >
                <Bookmark class="w-4 h-4 text-muted-foreground" />
                <span>{{ $t('shelf.card.bookmarks') }}</span>
              </button>
              <button
                v-if="downloads.canDownload(item)"
                type="button"
                @click="toggleDownload"
                :class="itemClass"
              >
                <component :is="isDownloaded ? Trash2 : (isDownloading ? X : Download)" class="w-4 h-4 text-muted-foreground" />
                <span>{{ isDownloaded ? $t('shelf.card.removeDownload') : (isDownloading ? $t('shelf.card.cancelDownload') : $t('shelf.card.downloadOffline')) }}</span>
              </button>
              <button
                v-if="authStore.isEditor"
                type="button"
                @click="openMetadataDialog"
                :class="itemClass"
              >
                <Search class="w-4 h-4 text-muted-foreground" />
                <span>{{ $t('shelf.card.editMetadata') }}</span>
              </button>
            </div>
            <div class="pt-1">
              <button
                type="button"
                @click="hideItem"
                :class="[itemClass, 'text-destructive']"
              >
                <EyeOff class="w-4 h-4" />
                <span>{{ $t('shelf.card.hide') }}</span>
              </button>
              <button
                v-if="item.series"
                type="button"
                @click="hideWhole('series')"
                :class="[itemClass, 'text-destructive']"
              >
                <EyeOff class="w-4 h-4" />
                <span>{{ vocabFor(item.media_type).hideSeries }}</span>
              </button>
              <button
                v-if="hideableCreator"
                type="button"
                @click="hideWhole('author')"
                :class="[itemClass, 'text-destructive']"
              >
                <EyeOff class="w-4 h-4" />
                <span>{{ vocabFor(item.media_type).hideCreator }}</span>
              </button>
            </div>
          </ActionSheet>
        </div>
      </div>

      <p class="text-xs text-muted-foreground truncate mt-1">
        {{ creator || vocabFor(item.media_type).typeSingular }}
      </p>

      <!-- Details footer (duration, pages, or format) -->
      <div class="mt-auto pt-2 flex items-center justify-between text-xs text-muted-foreground">
        <span v-if="(item.media_type === 'audiobook' || item.media_type === 'podcast') && item.duration" class="font-mono">
          {{ formatDuration(item.duration) }}
        </span>
        <span v-else-if="item.total_pages" class="font-mono">
          {{ $t('shelf.card.pages', { count: item.total_pages }) }}
        </span>
        <span v-else class="uppercase font-mono text-[12px]">
          {{ item.format }}
        </span>

        <span v-if="item.is_finished" class="text-foreground font-semibold flex items-center gap-1">
          <component :is="finishedIcon" class="w-3 h-3 text-emerald-500" />
          {{ $t('shelf.card.finished') }}
        </span>
        <span v-else-if="hasProgress" class="font-medium font-mono text-foreground">
          {{ n(Math.round(item.progress_percent) / 100, { style: 'percent' }) }}
        </span>
      </div>
    </div>

  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import ActionSheet from './ActionSheet.vue';
import api from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import { coverUrl as buildCoverUrl } from '../utils/cover';
import {
  Headphones,
  Podcast,
  FileImage,
  Book,
  Play,
  BookOpen,
  BookCheck,
  MonitorPlay,
  MonitorCheck,
  MoreVertical,
  EyeOff,
  FolderPlus,
  FolderMinus,
  Bookmark,
  Tv,
  Film,
  Sparkles,
  Search,
  Download,
  Trash2,
  X,
  CheckCircle2,
  Loader2,
  Star
} from '@lucide/vue';
import { useDownloadsStore } from '../stores/downloads';
import { realCreator, vocabFor } from '../utils/mediaVocab';
import { useHiding } from '../composables/useHiding';
import { t, te, n } from '../i18n';

const props = defineProps({
  item: { type: Object, required: true },
  inCustomFolder: { type: Boolean, default: false }
});

const authStore = useAuthStore();
const customizationStore = useCustomizationStore();

const emit = defineEmits(['select', 'refresh', 'add-to-folder', 'remove-from-folder', 'open-bookmarks', 'edit-metadata']);

const showMenu = ref(false);
const imgLoaded = ref(false);

function openFolderDialog() {
  showMenu.value = false;
  emit('add-to-folder', props.item);
}

function openBookmarksDialog() {
  showMenu.value = false;
  emit('open-bookmarks', props.item);
}

const downloads = useDownloadsStore();
const isDownloaded = computed(() => downloads.isDownloaded(props.item.id));
const isDownloading = computed(() => downloads.isDownloading(props.item.id));

function toggleDownload() {
  showMenu.value = false;
  if (isDownloaded.value) downloads.remove(props.item.id);
  else if (isDownloading.value) downloads.cancel(props.item.id);
  else downloads.download(props.item);
}

// Your rating is set from the header of the title page / player; the card just shows it.
const myRating = computed(() => props.item.user_rating ?? null);
const showMyRating = computed(() => customizationStore.ratings.showPersonal && !!myRating.value);

function openMetadataDialog() {
  showMenu.value = false;
  emit('edit-metadata', props.item);
}

const coverUrl = computed(() => {
  return buildCoverUrl(props.item, { width: 360 });
});

const hasProgress = computed(() => {
  return props.item.progress_percent && props.item.progress_percent > 0;
});

// The type's name in the reader's language (an unknown type shows as stored).
const typeLabel = computed(() => {
  const key = `common.mediaType.${props.item.media_type}`;
  return te(key) ? t(key) : props.item.media_type;
});

const badgeIcon = computed(() => {
  switch (props.item.media_type) {
    case 'audiobook': return Headphones;
    case 'podcast': return Podcast;
    case 'manga': return FileImage;
    case 'show': return Tv;
    case 'movie': return Film;
    case 'anime': return Sparkles;
    default: return Book;
  }
});

// Status icons: book/book-open/book-check for readables, monitor/monitor-play/monitor-check for watchables
const isWatchable = computed(() => ['show', 'movie', 'anime'].includes(props.item.media_type));
const finishedIcon = computed(() => isWatchable.value ? MonitorCheck : BookCheck);
const inProgressIcon = computed(() => isWatchable.value ? MonitorPlay : BookOpen);

function formatDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return t('shelf.card.durationHours', { hours: h, minutes: m });
  return t('shelf.card.durationMinutes', { minutes: m });
}

async function toggleFinished() {
  showMenu.value = false;
  try {
    const isFinished = props.item.is_finished ? 0 : 1;
    // Marking finished jumps to the end; un-marking restores the last saved position rather
    // than resetting to the start, so real progress isn't lost.
    const payload = isFinished
      ? {
          currentTime: props.item.duration || 1,
          duration: props.item.duration || 1,
          currentPage: props.item.total_pages || 1,
          totalPages: props.item.total_pages || 1,
          isFinished: 1,
          mark: true
        }
      : {
          currentTime: props.item.current_time || 0,
          duration: props.item.duration || 1,
          currentPage: props.item.current_page || 0,
          totalPages: props.item.total_pages || 1,
          progressPercent: props.item.progress_percent || 0,
          isFinished: 0,
          mark: true
        };
    await api.post(`/progress/${props.item.id}`, payload);
    emit('refresh');
  } catch (err) {
    console.error('Failed to update progress:', err);
  }
}

// The real author, not a placeholder ("Unknown Author") or the title repeated.
const creator = computed(() => realCreator(props.item.author, props.item.title));
// A show's episodes often name the show as their creator: hiding the series covers that.
const hideableCreator = computed(() => !!creator.value && creator.value.toLowerCase() !== String(props.item.series || '').toLowerCase());
const hiding = useHiding();

async function hideWhole(kind) {
  showMenu.value = false;
  const done = kind === 'series' ? await hiding.hideSeries(props.item.series) : await hiding.hideAuthor(props.item.author);
  if (done) emit('refresh');
}

async function hideItem() {
  showMenu.value = false;
  try {
    await api.post(`/items/${props.item.id}/hide`);
    emit('refresh');
  } catch (err) {
    console.error('Failed to hide item:', err);
  }
}
</script>
