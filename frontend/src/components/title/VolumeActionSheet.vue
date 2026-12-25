<template>
  <Teleport to="body">
    <Transition name="sheet" :duration="260">
      <div
        v-if="volume"
        class="sheet-backdrop fixed inset-0 z-[60] bg-black/50 flex items-end"
        @click.self="$emit('close')"
        @keydown.esc="$emit('close')"
      >
        <div
          ref="sheetEl"
          role="dialog"
          aria-modal="true"
          :aria-label="$t('title.volume.actions', { label: entryLabel(volume) })"
          tabindex="-1"
          class="sheet-panel w-full max-h-[85vh] overflow-y-auto rounded-t-2xl border-t border-border bg-card shadow-2xl px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] focus:outline-none"
        >
          <div class="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
          <div class="flex items-center gap-3 px-1 pb-3 border-b border-border/60">
            <img :src="cover" alt="" class="w-10 h-14 rounded-md object-cover bg-muted flex-shrink-0" />
            <div class="min-w-0">
              <p class="text-sm font-semibold text-foreground truncate">{{ volume.title }}</p>
              <p class="text-xs text-muted-foreground">
                {{ entryLabel(volume) }} ·
                <span v-if="volume.is_finished" class="text-emerald-500 font-medium">{{ vocab.done }}</span>
                <span v-else-if="isSkipped(volume)" class="text-sky-500 font-medium">{{ $t('title.status.skipped') }}</span>
                <span v-else-if="hasStarted(volume)" class="text-primary font-medium">{{ positionLabel(volume, true) }}</span>
                <span v-else>{{ $t('title.status.notStarted') }}</span>
              </p>
            </div>
          </div>

          <div class="flex flex-col py-1.5">
            <button type="button" class="sheet-item" @click="run('open')">
              <Play v-if="hasStarted(volume) && !volume.is_finished" class="w-5 h-5 text-primary fill-current" />
              <BookOpen v-else class="w-5 h-5 text-primary" />
              <span class="font-semibold">{{ volume.is_finished ? typed('againLower') : (hasStarted(volume) ? $t('common.resume') : vocab.verb) }}</span>
            </button>
            <button type="button" class="sheet-item" @click="run('toggle-read')">
              <BookCheck v-if="!volume.is_finished" class="w-5 h-5 text-emerald-500" />
              <RotateCcw v-else class="w-5 h-5 text-muted-foreground" />
              <span>{{ volume.is_finished ? $t('title.volume.markNotStarted') : typed('markAs') }}</span>
            </button>
            <button v-if="!volume.is_finished" type="button" class="sheet-item" @click="run('toggle-skip')">
              <FastForward class="w-5 h-5 text-sky-500" />
              <span>{{ isSkipped(volume) ? $t('title.skip.unskip') : typed('skipThis') }}</span>
            </button>
            <button type="button" class="sheet-item" @click="run('bookmarks')">
              <Bookmark class="w-5 h-5 text-muted-foreground" />
              <span>{{ $t('title.bookmarks.label') }}</span>
            </button>
            <button v-if="downloads.canDownload(volume)" type="button" class="sheet-item" @click="run('download')">
              <CheckCircle2 v-if="downloads.isDownloaded(volume.id)" class="w-5 h-5 text-emerald-500" />
              <Loader2 v-else-if="downloads.isDownloading(volume.id)" class="w-5 h-5 animate-spin text-muted-foreground" />
              <Download v-else class="w-5 h-5 text-muted-foreground" />
              <span>{{ downloadLabel(volume) }}</span>
            </button>
            <button v-if="canRate" type="button" class="sheet-item" @click="run('rate')">
              <Star class="w-5 h-5" :class="volume.user_rating ? 'text-amber-400 fill-amber-400' : 'text-muted-foreground'" />
              <span>{{ volume.user_rating ? $t('title.rating.yourRatingChange', { rating: $n(volume.user_rating) }) : typed('rateThis') }}</span>
            </button>
            <button v-if="canEdit" type="button" class="sheet-item" @click="run('edit')">
              <Pencil class="w-5 h-5 text-muted-foreground" />
              <span>{{ $t('title.volume.edit') }}</span>
            </button>
          </div>

          <button type="button" @click="$emit('close')" class="w-full h-11 rounded-xl bg-muted text-sm font-medium text-foreground active:scale-[0.98] transition">
            {{ $t('common.cancel') }}
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import {
  Play, BookOpen, BookCheck, RotateCcw, FastForward, Bookmark, CheckCircle2, Loader2, Download, Star, Pencil
} from '@lucide/vue';
import { entryLabel } from '../../utils/mediaVocab';
import { coverUrl } from '../../utils/cover';
import { placeholderCover } from '../../utils/placeholder';
import { useDownloadsStore } from '../../stores/downloads';

// One volume's or episode's actions on a phone, as a bottom sheet. Each action closes the
// sheet first, so it slides away while the reader, editor or rating bar takes over.
const props = defineProps({
  volume: { type: Object, default: null },
  vocab: { type: Object, required: true },
  typed: { type: Function, required: true },
  isSkipped: { type: Function, required: true },
  hasStarted: { type: Function, required: true },
  positionLabel: { type: Function, required: true },
  downloadLabel: { type: Function, required: true },
  canRate: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'open', 'toggle-read', 'toggle-skip', 'bookmarks', 'download', 'rate', 'edit']);

const downloads = useDownloadsStore();
const sheetEl = ref(null);
const cover = computed(() => (props.volume?.cover_path ? coverUrl(props.volume, { width: 360 }) : placeholderCover(props.volume?.title?.charAt(0))));

watch(() => props.volume, (volume) => {
  if (volume) nextTick(() => sheetEl.value?.focus());
});

function run(action) {
  const volume = props.volume;
  emit('close');
  if (volume) emit(action, volume);
}
</script>
