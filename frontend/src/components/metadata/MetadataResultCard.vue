<template>
  <div v-if="variant === 'row'" class="flex items-start gap-3 p-3">
    <img
      v-if="showCover"
      :src="result.coverUrl"
      :alt="result.title"
      loading="lazy"
      referrerpolicy="no-referrer"
      class="w-10 h-[60px] rounded object-cover bg-muted flex-shrink-0 border border-border/60"
      @error="onCoverError"
    />
    <div v-else class="w-10 h-[60px] rounded bg-muted flex items-center justify-center flex-shrink-0 border border-border/60">
      <ImageOff class="w-3.5 h-3.5 text-muted-foreground" />
    </div>

    <div class="flex-1 min-w-0">
      <p class="text-sm font-medium text-foreground truncate">{{ result.title }}</p>
      <p class="text-xs text-muted-foreground truncate">
        <span v-if="year">{{ year }}</span>
        <span v-if="year && result.author"> · </span>
        <span v-if="result.author">{{ result.author }}</span>
      </p>
      <p v-if="result.overview" class="text-xs text-muted-foreground/80 line-clamp-2 mt-0.5">{{ result.overview }}</p>
    </div>

    <div class="flex-shrink-0 self-center">
      <slot name="actions" />
    </div>
  </div>

  <article v-else class="flex flex-col gap-2.5 p-3 rounded-xl border transition" :class="selected ? 'border-primary/60 bg-primary/[0.03]' : 'border-border hover:border-muted-foreground/30'">
    <div class="flex gap-3">
      <div class="w-14 h-20 flex-shrink-0 rounded-md overflow-hidden bg-muted/40 border border-border/60">
        <img
          v-if="showCover"
          :src="result.coverUrl"
          :alt="result.title"
          class="w-full h-full object-cover"
          loading="lazy"
          referrerpolicy="no-referrer"
          @error="onCoverError"
        />
        <div v-else class="w-full h-full flex items-center justify-center">
          <ImageOff class="w-4 h-4 text-muted-foreground" />
        </div>
      </div>
      <div class="flex flex-col min-w-0 flex-1 gap-0.5">
        <span class="text-sm font-semibold text-foreground truncate">{{ result.title }}</span>
        <span v-if="result.author" class="text-[12px] text-muted-foreground truncate">{{ video ? $t('metadata.edit.resultDirector', { name: result.author }) : result.author }}</span>
        <span v-if="artists" class="text-[12px] text-muted-foreground truncate">{{ video ? $t('metadata.edit.resultCast', { names: artists }) : mediaType === 'audiobook' ? $t('metadata.edit.resultNarrators', { names: artists }) : $t('metadata.edit.resultArt', { names: artists }) }}</span>
        <span v-if="result.series && result.series !== result.title" class="text-[12px] text-muted-foreground truncate">{{ result.seriesNumber != null ? `${result.series} #${$n(result.seriesNumber)}` : result.series }}</span>
        <span v-if="result.releaseDate" class="text-[12px] text-muted-foreground font-mono">
          {{ result.releaseDate }}<template v-if="result.rating != null"> · ★ {{ $n(result.rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }}/10</template>
        </span>
        <span v-if="result.isbn || result.language || result.publisher" class="text-[12px] text-muted-foreground truncate">{{ [result.publisher, result.isbn && $t('metadata.edit.resultIsbn', { isbn: result.isbn }), result.language && languageName(result.language)].filter(Boolean).join(' · ') }}</span>
        <span v-if="result.genres?.length" class="text-[12px] text-muted-foreground truncate">{{ [].concat(result.genres).join(', ') }}</span>
        <span v-if="result.themes?.length" class="text-[12px] text-muted-foreground truncate">{{ [].concat(result.themes).join(', ') }}</span>
        <span v-if="result.overview" class="text-[12px] text-muted-foreground line-clamp-3">{{ result.overview }}</span>
        <span v-else-if="loadingDetails" class="text-[12px] text-muted-foreground/70 flex items-center gap-1">
          <Loader2 class="w-3 h-3 animate-spin" />{{ $t('metadata.edit.loadingDetails') }}
        </span>
        <span class="text-[11px] uppercase font-mono tracking-wide text-muted-foreground/70 mt-auto pt-0.5">{{ sourceLabel(result.source) }}</span>
      </div>
    </div>
    <slot />
  </article>
</template>

<script setup>
import { ref, computed } from 'vue';
import { ImageOff, Loader2 } from '@lucide/vue';
import { languageName } from '../../i18n';
import { isVideo } from '../../utils/mediaVocab';
import { sourceLabel } from '../../composables/useMetadataSearch';

// One result of GET /metadata/search. `row` is the compact line Requests and Lists use, with
// their own action beside it; `detail` is the metadata editor's card, with everything the
// result brings and the editor's buttons below.
const props = defineProps({
  result: { type: Object, required: true },
  variant: { type: String, default: 'detail' },
  mediaType: { type: String, default: '' },
  coverBroken: { type: Boolean, default: false },
  loadingDetails: { type: Boolean, default: false },
  selected: { type: Boolean, default: false }
});
const emit = defineEmits(['cover-error']);

const failed = ref(false);
const showCover = computed(() => !!props.result.coverUrl && !failed.value && !props.coverBroken);
const video = computed(() => isVideo(props.mediaType));
const year = computed(() => (props.result.releaseDate ? String(props.result.releaseDate).slice(0, 4) : ''));
const artists = computed(() => [].concat(props.result.artists || []).join(', '));

function onCoverError() {
  failed.value = true;
  emit('cover-error', props.result.coverUrl);
}
</script>
