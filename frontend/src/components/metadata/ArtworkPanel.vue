<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-col sm:flex-row gap-5">
      <div class="flex flex-col items-center gap-2 flex-shrink-0">
        <div
          class="relative w-36 sm:w-44 aspect-[2/3] rounded-xl overflow-hidden bg-muted/40 border transition"
          :class="dragging ? 'border-primary ring-2 ring-primary/30' : 'border-border'"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="onDrop"
        >
          <img v-if="shownUrl" :src="shownUrl" :alt="artwork ? $t('editor.artwork.newPoster') : $t('editor.artwork.currentPoster')" class="w-full h-full object-cover" referrerpolicy="no-referrer" @error="previewFailed = true" />
          <div v-else class="w-full h-full flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
            <ImageOff class="w-6 h-6" />
            <span class="text-[11px]">{{ $t('editor.artwork.none') }}</span>
          </div>
          <span v-if="artwork" class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[11px] font-semibold shadow">
            {{ $t('editor.artwork.newTag') }}
          </span>
        </div>
        <p v-if="artwork" class="text-[12px] text-muted-foreground text-center max-w-[12rem]">{{ $t('editor.artwork.staged') }}</p>
        <p v-if="previewFailed && artwork?.kind === 'url'" class="text-[12px] text-destructive text-center max-w-[12rem]" role="alert">{{ $t('editor.artwork.previewFailed') }}</p>
        <button v-if="artwork" type="button" class="btn btn-ghost h-8" :disabled="disabled" @click="$emit('clear')">
          <Undo2 class="w-3.5 h-3.5" /> {{ $t('editor.artwork.keepCurrent') }}
        </button>
      </div>

      <div class="flex-1 min-w-0 flex flex-col gap-4">
        <div class="flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5" :class="lock?.locked ? 'border-amber-500/30 bg-amber-500/5' : 'border-border'">
          <div class="min-w-0 text-xs">
            <p class="font-medium text-foreground flex items-center gap-1.5">
              <Lock v-if="lock?.locked" class="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <LockOpen v-else class="w-3.5 h-3.5 text-muted-foreground" />
              {{ lock?.locked ? (lock.some ? $t('editor.lock.tagSome') : $t('editor.artwork.lockedTitle')) : $t('editor.artwork.unlockedTitle') }}
            </p>
            <p class="text-muted-foreground mt-0.5">{{ lock?.locked ? $t('editor.artwork.lockedHint') : $t('editor.artwork.unlockedHint') }}</p>
          </div>
          <button type="button" class="btn btn-secondary h-8 flex-shrink-0" :disabled="disabled" @click="$emit('toggle-lock')">
            {{ lock?.locked ? $t('editor.artwork.removeLock') : $t('editor.artwork.addLock') }}
          </button>
        </div>

        <div>
          <p class="field-label">{{ $t('editor.artwork.uploadLabel') }}</p>
          <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFile" />
          <button type="button" class="btn btn-secondary" :disabled="disabled" @click="fileInput?.click()">
            <Upload class="w-3.5 h-3.5" /> {{ $t('editor.artwork.upload') }}
          </button>
          <p class="field-hint">{{ many ? $t('editor.artwork.uploadHintMany') : $t('editor.artwork.uploadHint') }}</p>
          <p v-if="fileError" class="text-[12px] text-destructive mt-1" role="alert">{{ fileError }}</p>
        </div>

        <form @submit.prevent="useLink">
          <label :for="`${uid}-url`" class="field-label">{{ $t('editor.artwork.linkLabel') }}</label>
          <div class="flex gap-2">
            <input :id="`${uid}-url`" v-model="link" type="url" inputmode="url" placeholder="https://" :disabled="disabled" class="field flex-1 min-w-0" />
            <button type="submit" class="btn btn-secondary flex-shrink-0" :disabled="disabled || !link.trim()">{{ $t('editor.artwork.useLink') }}</button>
          </div>
          <p v-if="linkError" class="text-[12px] text-destructive mt-1" role="alert">{{ linkError }}</p>
        </form>
      </div>
    </div>

    <div v-if="searchable">
      <p class="field-label">{{ $t('editor.artwork.fromSearch') }}</p>
      <div v-if="choices.length" class="grid grid-cols-3 min-[480px]:grid-cols-4 sm:grid-cols-6 gap-2.5">
        <button
          v-for="choice in choices"
          :key="choice.key"
          type="button"
          class="relative aspect-[2/3] rounded-lg overflow-hidden border bg-muted transition focus-visible:ring-2 focus-visible:ring-ring"
          :class="artwork?.url === choice.url ? 'border-primary ring-2 ring-primary/40' : 'border-border hover:border-muted-foreground/40'"
          :aria-pressed="String(artwork?.url === choice.url)"
          :aria-label="$t('editor.artwork.useFrom', { title: choice.title, source: choice.source })"
          :disabled="disabled"
          @click="$emit('url', choice.url, choice.from)"
        >
          <img :src="choice.url" alt="" loading="lazy" referrerpolicy="no-referrer" class="w-full h-full object-cover" @error="$emit('cover-error', choice.url)" />
        </button>
      </div>
      <p v-else class="text-xs text-muted-foreground">{{ $t('editor.artwork.searchFirst') }}</p>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, useId } from 'vue';
import { ImageOff, Upload, Lock, LockOpen, Undo2 } from '@lucide/vue';
import { t } from '../../i18n';
import { resultKey, sourceLabel } from '../../composables/useMetadataSearch';

// The poster: what's there now, and a new one from a file, a link or a search result. A new
// poster only waits here; Save writes it.
const props = defineProps({
  currentUrl: { type: String, default: '' },
  artwork: { type: Object, default: null },
  lock: { type: Object, default: null },
  results: { type: Array, default: () => [] },
  hasCover: { type: Function, required: true },
  many: { type: Boolean, default: false },
  // Whether the editor has an Identify search whose posters can be picked here.
  searchable: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false }
});
const emit = defineEmits(['file', 'url', 'clear', 'toggle-lock', 'cover-error']);

const MAX_BYTES = 15 * 1024 * 1024;
const uid = useId();
const fileInput = ref(null);
const fileError = ref('');
const link = ref('');
const linkError = ref('');
const dragging = ref(false);
const previewFailed = ref(false);

const shownUrl = computed(() => props.artwork?.preview || props.currentUrl || '');
watch(shownUrl, () => { previewFailed.value = false; });

const choices = computed(() => props.results
  .filter((result) => props.hasCover(result))
  .map((result) => ({
    key: resultKey(result),
    url: result.coverUrl,
    title: result.title,
    source: sourceLabel(result.source),
    from: { source: result.source, externalId: result.externalId }
  })));

function take(file) {
  fileError.value = '';
  if (!file) return;
  if (!/^image\//.test(file.type)) {
    fileError.value = t('editor.artwork.notImage');
    return;
  }
  if (file.size > MAX_BYTES) {
    fileError.value = t('editor.artwork.tooBig');
    return;
  }
  emit('file', file);
}

function onFile(event) {
  const file = event.target.files?.[0];
  // Picking the same file again after a mistake still fires change.
  event.target.value = '';
  take(file);
}

function onDrop(event) {
  dragging.value = false;
  take(event.dataTransfer?.files?.[0]);
}

function useLink() {
  const url = link.value.trim();
  linkError.value = '';
  if (!/^https?:\/\/\S+$/i.test(url)) {
    linkError.value = t('editor.artwork.badLink');
    return;
  }
  emit('url', url, null);
  link.value = '';
}
</script>
