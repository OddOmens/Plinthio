<template>
  <FeatureModal :title="$t('features.editions.linkTitle')" :subtitle="item.title" @close="emit('close')">
    <p class="text-xs text-muted-foreground">{{ isAudio ? $t('features.editions.linkIntroAudio') : $t('features.editions.linkIntroBook') }}</p>

    <div v-if="current" class="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border">
      <span class="min-w-0">
        <span class="block text-[11px] text-muted-foreground">{{ $t('features.editions.linkedTo') }}</span>
        <span class="block text-xs font-semibold text-foreground truncate">{{ current.title }}</span>
      </span>
      <button type="button" :class="dangerBtn" :disabled="busy" @click="unlink">{{ $t('features.editions.unlink') }}</button>
    </div>

    <input v-model="query" type="search" :placeholder="isAudio ? $t('features.editions.searchBooks') : $t('features.editions.searchAudio')" :class="inputClass" @input="search" />
    <div class="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
      <p v-if="searched && !results.length" class="text-xs text-muted-foreground py-3 text-center">{{ $t('features.editions.noResults') }}</p>
      <button v-for="r in results" :key="r.id" type="button" :disabled="busy || r.id === current?.id" @click="link(r)"
        class="flex items-center gap-3 p-2 rounded-lg border border-border hover:bg-muted/50 text-left disabled:opacity-50">
        <img :src="coverUrl(r, { width: 80 })" alt="" class="w-8 h-11 rounded object-cover flex-shrink-0 bg-muted" loading="lazy" />
        <span class="min-w-0">
          <span class="block text-xs font-semibold text-foreground truncate">{{ r.title }}</span>
          <span class="block text-[11px] text-muted-foreground truncate">{{ [r.author, r.format?.toUpperCase()].filter(Boolean).join(' · ') }}</span>
        </span>
      </button>
    </div>

    <div v-if="authStore.isEditor" class="pt-3 border-t border-border flex items-center justify-between gap-2">
      <span class="text-[11px] text-muted-foreground">{{ $t('features.editions.matchAllHint') }}</span>
      <button type="button" :class="secondaryBtn" :disabled="busy" @click="matchAll">{{ $t('features.editions.matchAll') }}</button>
    </div>
    <p v-if="message" class="text-xs text-primary">{{ message }}</p>
    <p v-if="error" class="text-xs text-destructive">{{ error }}</p>
  </FeatureModal>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../../api/client';
import { t } from '../../i18n';
import { useAuthStore } from '../../stores/auth';
import { coverUrl } from '../../utils/cover';
import FeatureModal from './FeatureModal.vue';
import { inputClass, secondaryBtn, dangerBtn, errorText } from './ui';

const props = defineProps({ item: { type: Object, required: true } });
const emit = defineEmits(['close', 'changed']);
const authStore = useAuthStore();

const isAudio = computed(() => ['audiobook', 'podcast'].includes(props.item.media_type));
const current = ref(null);
const query = ref('');
const results = ref([]);
const searched = ref(false);
const busy = ref(false);
const error = ref('');
const message = ref('');

async function loadCurrent() {
  try {
    const res = await api.get(`/items/${props.item.id}/companion`);
    current.value = res.data.companion;
  } catch {
    current.value = null;
  }
}

let timer = null;
let requestId = 0;
function search() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const id = ++requestId;
    const text = query.value.trim();
    if (!text) {
      results.value = [];
      searched.value = false;
      return;
    }
    try {
      const res = await api.get('/items', { params: { search: text, mediaType: isAudio.value ? 'book' : 'audiobook', limit: 20 } });
      if (id === requestId) {
        results.value = res.data.items || [];
        searched.value = true;
      }
    } catch (err) {
      if (id === requestId) error.value = errorText(err);
    }
  }, 250);
}

async function run(fn) {
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    await fn();
  } catch (err) {
    error.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

const link = (other) => run(async () => {
  if (current.value) await api.delete(`/items/${props.item.id}/companion`);
  await api.put(`/items/${props.item.id}/companion`, { itemId: other.id });
  await loadCurrent();
  emit('changed');
});
const unlink = () => run(async () => {
  await api.delete(`/items/${props.item.id}/companion`);
  current.value = null;
  emit('changed');
});
const matchAll = () => run(async () => {
  const res = await api.post('/items/companions/match');
  message.value = t('features.editions.matched', { count: res.data.linked || 0 });
  await loadCurrent();
  emit('changed');
});

onMounted(loadCurrent);
</script>
