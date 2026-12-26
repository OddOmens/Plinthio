<template>
  <!-- Add a film, show or book that isn't on the server as one you've watched or read. -->
  <Teleport to="body">
    <div @keydown.escape.stop="emit('close')">
      <FeatureModal :title="$t('lists.tracked.title')" wide @close="emit('close')">
        <p class="text-xs text-muted-foreground">{{ $t('lists.tracked.intro') }}</p>
        <ExternalTitleSearch :search-types="searchTypes" stacked>
          <template #action="{ result, mediaType }">
            <span v-if="done.has(key(result))" class="h-8 px-2 rounded-lg text-xs font-medium text-emerald-500 flex items-center gap-1 whitespace-nowrap">
              <CheckCircle2 class="w-3.5 h-3.5" aria-hidden="true" /> {{ trackDone(mediaType) }}
            </span>
            <button
              v-else-if="TRACKABLE(mediaType, result.source)"
              type="button"
              :disabled="busy.has(key(result))"
              @click="track(result, mediaType)"
              class="h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1 transition disabled:opacity-50 whitespace-nowrap"
            >
              <History class="w-3.5 h-3.5" aria-hidden="true" /> {{ trackVerb(mediaType) }}
            </button>
          </template>
        </ExternalTitleSearch>
        <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
        <template #footer>
          <button type="button" :class="secondaryBtn" @click="emit('close')">{{ $t('common.done') }}</button>
        </template>
      </FeatureModal>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue';
import { CheckCircle2, History } from '@lucide/vue';
import api from '../../api/client';
import FeatureModal from '../features/FeatureModal.vue';
import ExternalTitleSearch from '../ExternalTitleSearch.vue';
import { secondaryBtn } from '../features/ui';
import { externalTitlePayload } from '../../utils/externalTitle';
import { LIST_CATEGORIES } from '../../constants/media';
import { TRACKABLE, trackVerb, trackDone } from './tracking';
import { t } from '../../i18n';

const emit = defineEmits(['close', 'tracked']);
const returnFocus = document.activeElement;

const searchTypes = [...new Map(LIST_CATEGORIES.flatMap((c) => c.searchTypes).map((type) => [type.id, type])).values()];
const busy = ref(new Set());
const done = ref(new Set());
const error = ref('');
const key = (result) => `${result.source}:${result.externalId}`;

async function track(result, mediaType) {
  const k = key(result);
  if (busy.value.has(k)) return;
  busy.value = new Set(busy.value).add(k);
  error.value = '';
  try {
    const res = await api.post('/tracked', externalTitlePayload(result, mediaType));
    done.value = new Set(done.value).add(k);
    emit('tracked', res.data.item);
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.tracked.failed');
  } finally {
    const next = new Set(busy.value);
    next.delete(k);
    busy.value = next;
  }
}

onBeforeUnmount(() => { if (returnFocus?.isConnected) returnFocus.focus(); });
</script>
