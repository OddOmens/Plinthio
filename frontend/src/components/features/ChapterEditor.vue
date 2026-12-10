<template>
  <FeatureModal :title="$t('features.chapters.title')" :subtitle="item.title" wide @close="emit('close')">
    <p class="text-xs text-muted-foreground">{{ $t('features.chapters.intro') }}</p>
    <p v-if="source !== 'file'" class="text-xs text-primary">
      {{ source === 'audible' ? $t('features.chapters.sourceAudible') : $t('features.chapters.sourceManual') }}
    </p>

    <div v-if="loading" class="py-6 text-center text-xs text-muted-foreground">{{ $t('common.loading') }}</div>

    <!-- Audible: pick the right book, then preview its chapters before saving -->
    <div v-else-if="audible.step" class="flex flex-col gap-3">
      <div v-if="audible.step === 'matches'" class="flex flex-col gap-2">
        <p class="text-xs font-semibold text-foreground">{{ $t('features.chapters.pickMatch') }}</p>
        <p v-if="!audible.matches.length" class="text-xs text-muted-foreground">{{ $t('features.chapters.noMatches') }}</p>
        <div class="flex gap-2">
          <input v-model.trim="audible.asin" :placeholder="$t('features.chapters.asinPlaceholder')" :class="inputClass" class="flex-1" />
          <button type="button" :class="secondaryBtn" :disabled="!audible.asin || busy" @click="previewAudible(audible.asin)">{{ $t('features.chapters.useAsin') }}</button>
        </div>
        <button v-for="m in audible.matches" :key="m.asin" type="button" @click="previewAudible(m.asin, m.region)"
          class="flex items-center gap-3 p-2 rounded-lg border border-border hover:bg-muted/50 text-left">
          <img v-if="m.coverUrl" :src="m.coverUrl" alt="" class="w-10 h-10 rounded object-cover flex-shrink-0" referrerpolicy="no-referrer" />
          <span class="min-w-0">
            <span class="block text-xs font-semibold text-foreground truncate">{{ m.title }}</span>
            <span class="block text-[11px] text-muted-foreground truncate">{{ [m.author, m.narrator, m.releaseDate].filter(Boolean).join(' · ') }}</span>
          </span>
        </button>
      </div>
      <div v-else-if="audible.step === 'preview'" class="flex flex-col gap-2">
        <p class="text-xs text-foreground">{{ $t('features.chapters.previewCount', { count: audible.chapters.length }) }}</p>
        <p v-if="audible.durationDiff" class="text-xs text-amber-500">
          {{ $t('features.chapters.durationDiff', { seconds: Math.abs(audible.durationDiff) }) }}
        </p>
        <label class="flex items-center gap-2 text-xs text-foreground">
          {{ $t('features.chapters.offset') }}
          <input v-model.number="audible.offset" type="number" step="0.5" :class="inputClass" class="w-24" @change="previewAudible(audible.asinUsed, audible.region)" />
        </label>
        <ol class="max-h-64 overflow-y-auto text-xs divide-y divide-border border border-border rounded-lg">
          <li v-for="c in audible.chapters" :key="c.index" class="flex justify-between gap-2 px-3 py-1.5">
            <span class="truncate">{{ c.title }}</span><span class="font-mono text-muted-foreground">{{ clock(c.start) }}</span>
          </li>
        </ol>
      </div>
    </div>

    <!-- Typed chapters -->
    <div v-else class="flex flex-col gap-2">
      <div v-for="(row, i) in rows" :key="row.key" class="flex items-center gap-2">
        <span class="w-6 text-right text-[11px] font-mono text-muted-foreground">{{ i + 1 }}</span>
        <input v-model="row.start" :aria-label="$t('features.chapters.start')" placeholder="0:00:00" :class="inputClass" class="w-24 font-mono" />
        <input v-model="row.title" :aria-label="$t('features.chapters.chapterTitle')" :class="inputClass" class="flex-1 min-w-0" />
        <button type="button" :aria-label="$t('common.remove')" class="p-2 rounded-md text-muted-foreground hover:text-destructive" @click="rows.splice(i, 1)">
          <Trash2 class="w-4 h-4" />
        </button>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" :class="secondaryBtn" @click="addRow"><Plus class="w-3.5 h-3.5 inline" /> {{ $t('features.chapters.add') }}</button>
        <button v-if="player.currentItem?.id === item.id" type="button" :class="secondaryBtn" @click="addRow(player.currentTime)">
          {{ $t('features.chapters.addHere') }}
        </button>
      </div>
    </div>

    <p v-if="error" class="text-xs text-destructive">{{ error }}</p>

    <template #footer>
      <template v-if="audible.step">
        <button type="button" :class="secondaryBtn" @click="audible.step = audible.step === 'preview' ? 'matches' : null">{{ $t('common.back') }}</button>
        <button v-if="audible.step === 'preview'" type="button" :class="primaryBtn" :disabled="busy" @click="saveAudible">{{ $t('features.chapters.useThese') }}</button>
      </template>
      <template v-else>
        <button v-if="source !== 'file'" type="button" :class="secondaryBtn" :disabled="busy" @click="resetToFile">{{ $t('features.chapters.reset') }}</button>
        <button type="button" :class="secondaryBtn" :disabled="busy" @click="findOnAudible">{{ $t('features.chapters.findAudible') }}</button>
        <button type="button" :class="primaryBtn" :disabled="busy || !rows.length" @click="save">{{ $t('common.save') }}</button>
      </template>
    </template>
  </FeatureModal>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue';
import { Plus, Trash2 } from '@lucide/vue';
import api from '../../api/client';
import { t } from '../../i18n';
import { usePlayerStore } from '../../stores/player';
import FeatureModal from './FeatureModal.vue';
import { inputClass, primaryBtn, secondaryBtn, errorText } from './ui';

const props = defineProps({ item: { type: Object, required: true } });
const emit = defineEmits(['close', 'saved']);
const player = usePlayerStore();

const loading = ref(true);
const busy = ref(false);
const error = ref('');
const source = ref('file');
const rows = ref([]);
let nextKey = 0;
const audible = reactive({ step: null, matches: [], asin: '', asinUsed: '', region: undefined, offset: 0, chapters: [], durationDiff: null });

// "1:02:03", "62:03" or "3723" → seconds.
function parseClock(text) {
  const parts = String(text || '').trim().split(':').map(Number);
  if (!parts.length || parts.some((p) => !Number.isFinite(p) || p < 0)) return NaN;
  return parts.reduce((total, p) => total * 60 + p, 0);
}
function clock(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function setRows(chapters) {
  rows.value = (chapters || []).map((c) => ({ key: nextKey++, title: c.title || '', start: clock(c.start) }));
}

async function load() {
  loading.value = true;
  try {
    const res = await api.get(`/items/${props.item.id}/chapters`);
    source.value = res.data.source || 'file';
    setRows(res.data.chapters);
  } catch (err) {
    error.value = errorText(err);
  } finally {
    loading.value = false;
  }
}

function addRow(at) {
  const start = typeof at === 'number' ? at : (rows.value.length ? parseClock(rows.value.at(-1).start) + 60 : 0);
  rows.value.push({ key: nextKey++, title: t('features.chapters.defaultTitle', { number: rows.value.length + 1 }), start: clock(start) });
}

async function save() {
  error.value = '';
  const chapters = rows.value.map((r) => ({ title: r.title, start: parseClock(r.start) }));
  const bad = chapters.findIndex((c) => !Number.isFinite(c.start));
  if (bad >= 0) {
    error.value = t('features.chapters.badTime', { number: bad + 1 });
    return;
  }
  busy.value = true;
  try {
    const res = await api.put(`/items/${props.item.id}/chapters`, { chapters });
    finish(res.data.chapters);
  } catch (err) {
    error.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

async function resetToFile() {
  busy.value = true;
  error.value = '';
  try {
    await api.delete(`/items/${props.item.id}/chapters`);
    await load();
    reloadPlayer();
    emit('saved');
  } catch (err) {
    error.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

async function findOnAudible() {
  busy.value = true;
  error.value = '';
  try {
    const res = await api.post(`/items/${props.item.id}/chapters/audible`, {});
    audible.matches = res.data.matches || [];
    audible.step = 'matches';
  } catch (err) {
    error.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

async function previewAudible(asin, region) {
  busy.value = true;
  error.value = '';
  try {
    const res = await api.post(`/items/${props.item.id}/chapters/audible`, { asin, region, offset: audible.offset || 0, preview: true });
    Object.assign(audible, { step: 'preview', asinUsed: asin, region, chapters: res.data.chapters, durationDiff: res.data.durationDiff });
  } catch (err) {
    error.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

async function saveAudible() {
  busy.value = true;
  error.value = '';
  try {
    const res = await api.post(`/items/${props.item.id}/chapters/audible`, { asin: audible.asinUsed, region: audible.region, offset: audible.offset || 0 });
    finish(res.data.chapters);
  } catch (err) {
    error.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

// The player shows the new chapters straight away when this title is playing.
function reloadPlayer() {
  if (player.currentItem?.id === props.item.id && typeof player.loadChapters === 'function') player.loadChapters(props.item.id);
}
function finish(chapters) {
  reloadPlayer();
  emit('saved', chapters);
  emit('close');
}

onMounted(load);
</script>
