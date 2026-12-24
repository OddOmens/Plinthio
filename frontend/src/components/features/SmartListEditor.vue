<template>
  <FeatureModal :title="list ? $t('features.smart.editTitle') : $t('features.smart.newTitle')" wide @close="emit('close')">
    <p class="text-xs text-muted-foreground">{{ $t('features.smart.intro') }}</p>

    <label class="flex flex-col gap-1 text-xs font-medium text-foreground">
      {{ $t('features.smart.name') }}
      <input v-model="name" type="text" maxlength="200" :placeholder="$t('features.smart.namePlaceholder')" :class="inputClass" />
    </label>

    <div class="flex flex-wrap items-center gap-2 text-xs text-foreground">
      <I18nT keypath="features.smart.matchSentence" tag="span" class="flex flex-wrap items-center gap-2">
        <template #choice>
          <select v-model="rules.match" :class="inputClass" class="py-1.5">
            <option value="all">{{ $t('features.smart.matchAll') }}</option>
            <option value="any">{{ $t('features.smart.matchAny') }}</option>
          </select>
        </template>
      </I18nT>
    </div>

    <div class="flex flex-col gap-2">
      <div v-for="(c, i) in rules.conditions" :key="c.key" class="flex flex-wrap items-center gap-2 p-2 rounded-lg border border-border">
        <select v-model="c.field" :aria-label="$t('features.smart.field')" :class="inputClass" class="py-1.5 max-w-full" @change="fieldChanged(c)">
          <option v-for="f in FIELD_ORDER" :key="f" :value="f">{{ $t(`features.smart.fields.${f}`) }}</option>
        </select>
        <select v-model="c.op" :aria-label="$t('features.smart.operator')" :class="inputClass" class="py-1.5 max-w-full">
          <option v-for="op in FIELDS[c.field].ops" :key="op" :value="op">{{ $t(`features.smart.ops.${op}`) }}</option>
        </select>
        <template v-if="needsValue(c)">
          <select v-if="FIELDS[c.field].value === 'mediaType'" v-model="c.value" :class="inputClass" class="py-1.5 flex-auto max-w-full">
            <option v-for="type in ALL_MEDIA_TYPES" :key="type" :value="type">{{ MEDIA_TYPE_LABELS[type] }}</option>
          </select>
          <select v-else-if="FIELDS[c.field].value === 'progress'" v-model="c.value" :class="inputClass" class="py-1.5 flex-auto max-w-full">
            <option v-for="state in PROGRESS_STATES" :key="state" :value="state">{{ $t(`features.smart.progress.${state}`) }}</option>
          </select>
          <select v-else-if="c.field === 'library'" v-model="c.value" :class="inputClass" class="py-1.5 flex-auto max-w-full">
            <option v-for="lib in libraries" :key="lib.id" :value="String(lib.id)">{{ lib.name }}</option>
          </select>
          <select v-else-if="c.field === 'inList'" v-model="c.value" :class="inputClass" class="py-1.5 flex-auto max-w-full">
            <option v-for="l in otherLists" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
          <input v-else-if="FIELDS[c.field].value === 'text'" v-model="c.value" type="text" :class="inputClass" class="flex-1 min-w-[8rem] py-1.5" />
          <input v-else v-model.number="c.value" type="number" :step="c.field === 'rating' ? 0.5 : 1" :min="c.field === 'rating' ? 0.5 : 0" :class="inputClass" class="w-28 py-1.5" />
          <span v-if="UNIT[c.field]" class="text-[11px] text-muted-foreground">{{ $t(`features.smart.units.${UNIT[c.field]}`) }}</span>
        </template>
        <button type="button" :aria-label="$t('common.remove')" class="ml-auto p-1.5 rounded text-muted-foreground hover:text-destructive" @click="rules.conditions.splice(i, 1)">
          <X class="w-4 h-4" />
        </button>
      </div>
      <button type="button" :class="secondaryBtn" class="self-start" :disabled="rules.conditions.length >= 20" @click="addCondition()">
        <Plus class="w-3.5 h-3.5 inline" /> {{ $t('features.smart.addRule') }}
      </button>
    </div>

    <!-- Sized to the longest sort name, which runs long in some languages. -->
    <div class="grid grid-cols-1 sm:grid-cols-[auto_minmax(7rem,auto)_1fr] gap-3">
      <label class="flex flex-col gap-1 text-xs font-medium text-foreground">
        {{ $t('features.smart.sort') }}
        <select v-model="rules.sort" :class="inputClass" class="py-1.5">
          <option v-for="s in SORTS" :key="s" :value="s">{{ $t(`features.smart.sorts.${s}`) }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-foreground">
        {{ $t('features.smart.limit') }}
        <input v-model.number="rules.limit" type="number" min="1" max="500" :placeholder="$t('features.smart.noLimit')" :class="inputClass" class="py-1.5" />
      </label>
      <div class="flex flex-col justify-end gap-2 text-xs text-foreground">
        <label class="flex items-center gap-2"><input v-model="rules.perSeries" type="checkbox" class="accent-primary" /> {{ $t('features.smart.perSeries') }}</label>
        <label class="flex items-center gap-2"><input v-model="pinnedHome" type="checkbox" class="accent-primary" /> {{ $t('features.home.showOnHome') }}</label>
      </div>
    </div>

    <div class="rounded-lg bg-muted/40 p-3 flex flex-col gap-2">
      <p class="text-xs font-semibold text-foreground">
        <Loader2 v-if="previewing" class="w-3.5 h-3.5 inline animate-spin" />
        {{ preview ? $t('features.smart.matches', { count: preview.count }) : $t('features.smart.previewHint') }}
      </p>
      <div v-if="preview?.items?.length" class="flex gap-1.5 overflow-x-auto no-scrollbar">
        <img v-for="it in preview.items.slice(0, 12)" :key="it.id" :src="coverUrl(it, { width: 120 })" :alt="it.title" :title="it.title" class="w-12 h-[4.5rem] rounded object-cover bg-muted flex-shrink-0" loading="lazy" />
      </div>
    </div>

    <p v-if="error" class="text-xs text-destructive">{{ error }}</p>

    <template #footer>
      <button type="button" :class="secondaryBtn" @click="emit('close')">{{ $t('common.cancel') }}</button>
      <button type="button" :class="primaryBtn" :disabled="saving || !name.trim()" @click="save">{{ list ? $t('common.save') : $t('common.create') }}</button>
    </template>
  </FeatureModal>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue';
import { Plus, X, Loader2 } from '@lucide/vue';
import api from '../../api/client';
import I18nT from '../../i18n/I18nT.vue';
import { ALL_MEDIA_TYPES, MEDIA_TYPE_LABELS, LIST_CATEGORIES } from '../../constants/media';
import { coverUrl } from '../../utils/cover';
import FeatureModal from './FeatureModal.vue';
import { inputClass, primaryBtn, secondaryBtn, errorText } from './ui';

// Mirrors backend/src/services/smartCollections.js (SMART_FIELDS); the server checks again.
const TEXT_OPS = ['is', 'isNot', 'contains', 'notContains'];
const FIELDS = {
  mediaType: { ops: ['is', 'isNot'], value: 'mediaType' },
  progress: { ops: ['is', 'isNot'], value: 'progress' },
  author: { ops: TEXT_OPS, value: 'text' },
  narrator: { ops: ['contains', 'notContains'], value: 'text' },
  title: { ops: TEXT_OPS, value: 'text' },
  series: { ops: [...TEXT_OPS, 'isSet', 'isNotSet'], value: 'text' },
  genre: { ops: ['contains', 'notContains'], value: 'text' },
  publisher: { ops: TEXT_OPS, value: 'text' },
  language: { ops: ['is', 'isNot'], value: 'text' },
  format: { ops: ['is', 'isNot'], value: 'text' },
  library: { ops: ['is', 'isNot'], value: 'text' },
  rating: { ops: ['gte', 'lte', 'isSet', 'isNotSet'], value: 'rating' },
  durationHours: { ops: ['gte', 'lte'], value: 'number' },
  pages: { ops: ['gte', 'lte'], value: 'number' },
  releaseYear: { ops: ['gte', 'lte'], value: 'year' },
  addedWithinDays: { ops: ['lte', 'gte'], value: 'days' },
  readWithinDays: { ops: ['lte'], value: 'days' },
  companion: { ops: ['isSet', 'isNotSet'], value: 'none' },
  inList: { ops: ['is', 'isNot'], value: 'text' }
};
const FIELD_ORDER = Object.keys(FIELDS);
const UNIT = { durationHours: 'hours', addedWithinDays: 'days', readWithinDays: 'days', rating: 'stars' };
const SORTS = ['title', 'added', 'release', 'recent', 'rating', 'duration', 'random'];
const PROGRESS_STATES = ['unread', 'in_progress', 'finished', 'skipped'];

// `category` is a new library's media scope ('all' for any); `name` what it was called before
// the rules editor opened.
const props = defineProps({
  list: { type: Object, default: null },
  category: { type: String, default: 'all' },
  name: { type: String, default: '' }
});
const emit = defineEmits(['close', 'saved']);

const scope = LIST_CATEGORIES.find((c) => c.id === props.category) || null;

let nextKey = 0;
const name = ref(props.list?.name || props.name);
const pinnedHome = ref(!!props.list?.pinned_home);
const stored = props.list?.rules || {};
const rules = reactive({
  match: stored.match || 'all',
  conditions: (stored.conditions || []).map((c) => ({ ...c, value: c.value ?? '', key: nextKey++ })),
  sort: stored.sort || 'title',
  limit: stored.limit ?? '',
  perSeries: !!stored.perSeries
});
const libraries = ref([]);
const otherLists = ref([]);
const preview = ref(null);
const previewing = ref(false);
const saving = ref(false);
const error = ref('');

const needsValue = (c) => !['isSet', 'isNotSet'].includes(c.op) && FIELDS[c.field].value !== 'none';

function defaultValue(field) {
  switch (FIELDS[field].value) {
    case 'mediaType': return scope?.mediaTypes[0] || 'book';
    case 'progress': return 'unread';
    case 'rating': return 4;
    case 'year': return new Date().getFullYear() - 10;
    case 'days': return 30;
    case 'number': return 10;
    default:
      if (field === 'library') return libraries.value[0] ? String(libraries.value[0].id) : '';
      if (field === 'inList') return otherLists.value[0]?.id || '';
      return '';
  }
}
function fieldChanged(c) {
  if (!FIELDS[c.field].ops.includes(c.op)) c.op = FIELDS[c.field].ops[0];
  c.value = defaultValue(c.field);
}
function addCondition(field = 'progress') {
  rules.conditions.push({ key: nextKey++, field, op: FIELDS[field].ops[0], value: defaultValue(field) });
}

// What goes to the server: no editor-only keys, no empty limit.
const payload = computed(() => ({
  match: rules.match,
  conditions: rules.conditions.map((c) => (needsValue(c) ? { field: c.field, op: c.op, value: c.value } : { field: c.field, op: c.op })),
  sort: rules.sort,
  limit: rules.limit === '' || rules.limit === null ? undefined : rules.limit,
  perSeries: rules.perSeries
}));

let timer = null;
let previewId = 0;
watch(payload, () => {
  clearTimeout(timer);
  timer = setTimeout(runPreview, 350);
}, { deep: true });

async function runPreview() {
  const id = ++previewId;
  previewing.value = true;
  try {
    const res = await api.post('/collections/smart/preview', { rules: payload.value });
    if (id !== previewId) return;
    preview.value = res.data;
    error.value = '';
  } catch (err) {
    if (id === previewId) {
      preview.value = null;
      error.value = errorText(err);
    }
  } finally {
    if (id === previewId) previewing.value = false;
  }
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    let saved;
    if (props.list) {
      const res = await api.put(`/collections/${props.list.id}`, { name: name.value.trim(), rules: payload.value, pinnedHome: pinnedHome.value });
      saved = res.data.collection || { id: props.list.id };
    } else {
      const res = await api.post('/collections', { name: name.value.trim(), type: 'smart', category: scope ? scope.id : 'all', rules: payload.value, pinnedHome: pinnedHome.value });
      saved = res.data.collection;
    }
    emit('saved', saved);
    emit('close');
  } catch (err) {
    error.value = errorText(err);
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  const [libs, lists] = await Promise.all([
    api.get('/libraries').catch(() => null),
    api.get('/collections').catch(() => null)
  ]);
  libraries.value = libs?.data?.libraries || [];
  // "My library" rules look at the titles put in a library by hand.
  otherLists.value = (lists?.data?.collections || []).filter((l) => l.type !== 'smart' && l.id !== props.list?.id);
  // A new library for one kind of media starts with that kind as its first rule.
  if (!rules.conditions.length) addCondition(!props.list && scope ? 'mediaType' : 'progress');
  runPreview();
});
</script>
