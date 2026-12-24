<template>
  <!-- Clicks and Enter stay here so they don't also open the card. -->
  <div class="relative" @click.stop @keydown.enter.stop>
    <button
      type="button"
      :class="overlay ? overlayClass : inlineClass"
      :aria-label="$t('shelf.card.optionsFor', { title: name })"
      :title="$t('shelf.card.options')"
      aria-haspopup="menu"
      :aria-expanded="String(open)"
      @click="setOpen(!open)"
    >
      <MoreVertical class="w-4 h-4" />
    </button>

    <ActionSheet
      :open="open"
      :title="name"
      :label="$t('shelf.card.optionsFor', { title: name })"
      dropdown-class="top-9 w-52"
      v-slot="{ itemClass }"
      @update:open="setOpen"
    >
      <template v-if="item">
        <div class="pb-1">
          <button type="button" @click="toggleFinished" :class="itemClass">
            <component :is="item.is_finished ? icons.inProgress : icons.finished" class="w-4 h-4 text-muted-foreground" />
            <span>{{ item.is_finished ? $t('shelf.card.markInProgress') : $t('shelf.card.markFinished') }}</span>
          </button>
          <button type="button" @click="act('add-to-folder')" :class="itemClass">
            <FolderPlus class="w-4 h-4 text-muted-foreground" />
            <span>{{ $t('shelf.card.addToFolder') }}</span>
          </button>
          <button v-if="inCustomFolder" type="button" @click="act('remove-from-folder')" :class="[itemClass, 'text-destructive']">
            <FolderMinus class="w-4 h-4" />
            <span>{{ $t('shelf.card.removeFromFolder') }}</span>
          </button>
          <button type="button" @click="act('open-bookmarks')" :class="itemClass">
            <Bookmark class="w-4 h-4 text-muted-foreground" />
            <span>{{ $t('shelf.card.bookmarks') }}</span>
          </button>
          <button v-if="downloads.canDownload(item)" type="button" @click="toggleDownload" :class="itemClass">
            <component :is="isDownloaded ? Trash2 : (isDownloading ? X : Download)" class="w-4 h-4 text-muted-foreground" />
            <span>{{ isDownloaded ? $t('shelf.card.removeDownload') : (isDownloading ? $t('shelf.card.cancelDownload') : $t('shelf.card.downloadOffline')) }}</span>
          </button>
          <button v-if="authStore.isEditor" type="button" @click="act('edit-metadata')" :class="itemClass">
            <Pencil class="w-4 h-4 text-muted-foreground" />
            <span>{{ $t('shelf.card.editMetadata') }}</span>
          </button>
        </div>
        <div class="pt-1">
          <button type="button" @click="hideItem" :class="[itemClass, 'text-destructive']">
            <EyeOff class="w-4 h-4" />
            <span>{{ $t('shelf.card.hide') }}</span>
          </button>
          <button v-if="item.series" type="button" @click="hideWhole('series')" :class="[itemClass, 'text-destructive']">
            <EyeOff class="w-4 h-4" />
            <span>{{ vocab.hideSeries }}</span>
          </button>
          <button v-if="hideableCreator" type="button" @click="hideWhole('author')" :class="[itemClass, 'text-destructive']">
            <EyeOff class="w-4 h-4" />
            <span>{{ vocab.hideCreator }}</span>
          </button>
        </div>
      </template>
      <div v-else class="py-0.5">
        <button type="button" @click="hideWhole('series')" :class="[itemClass, 'text-destructive']">
          <EyeOff class="w-4 h-4" />
          <span>{{ vocab.hideSeries }}</span>
        </button>
        <button v-if="hideableCreator" type="button" @click="hideWhole('author')" :class="[itemClass, 'text-destructive']">
          <EyeOff class="w-4 h-4" />
          <span>{{ vocab.hideCreator }}</span>
        </button>
      </div>
    </ActionSheet>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { MoreVertical, EyeOff, FolderPlus, FolderMinus, Bookmark, Download, Trash2, X, Pencil } from '@lucide/vue';
import ActionSheet from '../ActionSheet.vue';
import api from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import { useDownloadsStore } from '../../stores/downloads';
import { useHiding } from '../../composables/useHiding';
import { realCreator, vocabFor } from '../../utils/mediaVocab';
import { statusIcons } from './cardInfo';

// The ⋮ menu of a title card (`item`) or a series card (`series`).
const props = defineProps({
  item: { type: Object, default: null },
  series: { type: Object, default: null },
  inCustomFolder: { type: Boolean, default: false },
  // A round button over the poster, for the cards with no text row to sit in.
  overlay: { type: Boolean, default: false },
  open: { type: Boolean, default: false }
});

const emit = defineEmits(['update:open', 'refresh', 'add-to-folder', 'remove-from-folder', 'open-bookmarks', 'edit-metadata']);

// Always visible on touch; on a mouse it shows on hover or keyboard focus, and stays while open.
const reveal = '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 focus-visible:opacity-100';
const inlineClass = computed(() => [
  'w-9 h-9 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted/70 flex items-center justify-center transition active:scale-95',
  props.open ? '' : reveal
]);
const overlayClass = computed(() => [
  'w-8 h-8 rounded-full bg-background/85 backdrop-blur-md border border-border/80 text-foreground shadow-sm flex items-center justify-center transition active:scale-95',
  props.open ? '' : reveal
]);

const authStore = useAuthStore();
const downloads = useDownloadsStore();
const hiding = useHiding();

const name = computed(() => (props.item ? props.item.title : props.series?.name) || '');
const mediaType = computed(() => props.item?.media_type || props.series?.mediaType || props.series?.volumes?.[0]?.media_type);
const vocab = computed(() => vocabFor(mediaType.value));
const icons = computed(() => statusIcons(mediaType.value));
const author = computed(() => (props.item ? props.item.author : props.series?.author));
const seriesName = computed(() => (props.item ? props.item.series : props.series?.name));

// A show's episodes often name the show as their creator: hiding the series covers that.
const hideableCreator = computed(() => {
  const creator = realCreator(author.value, name.value);
  return !!creator && creator.toLowerCase() !== String(seriesName.value || '').toLowerCase();
});

const isDownloaded = computed(() => !!props.item && downloads.isDownloaded(props.item.id));
const isDownloading = computed(() => !!props.item && downloads.isDownloading(props.item.id));

function setOpen(value) {
  emit('update:open', value);
}

function act(event) {
  setOpen(false);
  emit(event, props.item);
}

function toggleDownload() {
  setOpen(false);
  if (isDownloaded.value) downloads.remove(props.item.id);
  else if (isDownloading.value) downloads.cancel(props.item.id);
  else downloads.download(props.item);
}

async function toggleFinished() {
  setOpen(false);
  const item = props.item;
  try {
    // Marking finished jumps to the end; un-marking restores the last saved position rather
    // than resetting to the start, so real progress isn't lost.
    const payload = item.is_finished
      ? {
          currentTime: item.current_time || 0,
          duration: item.duration || 1,
          currentPage: item.current_page || 0,
          totalPages: item.total_pages || 1,
          progressPercent: item.progress_percent || 0,
          isFinished: 0,
          mark: true
        }
      : {
          currentTime: item.duration || 1,
          duration: item.duration || 1,
          currentPage: item.total_pages || 1,
          totalPages: item.total_pages || 1,
          isFinished: 1,
          mark: true
        };
    await api.post(`/progress/${item.id}`, payload);
    emit('refresh');
  } catch (err) {
    console.error('Failed to update progress:', err);
  }
}

async function hideWhole(kind) {
  setOpen(false);
  const done = kind === 'series' ? await hiding.hideSeries(seriesName.value) : await hiding.hideAuthor(author.value);
  if (done) emit('refresh');
}

async function hideItem() {
  setOpen(false);
  try {
    await api.post(`/items/${props.item.id}/hide`);
    emit('refresh');
  } catch (err) {
    console.error('Failed to hide item:', err);
  }
}
</script>
