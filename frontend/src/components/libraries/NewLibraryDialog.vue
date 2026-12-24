<template>
  <Teleport to="body">
    <div @keydown.escape.stop="emit('close')">
      <FeatureModal :title="$t('navigation.libraries.new')" @close="emit('close')">
        <form :id="formId" class="flex flex-col gap-4" @submit.prevent="submit">
          <fieldset class="min-w-0 flex flex-col gap-2">
            <legend class="text-xs font-medium text-foreground mb-2">{{ $t('navigation.libraries.kind') }}</legend>
            <label
              v-for="option in KINDS"
              :key="option.id"
              :class="[
                'flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition',
                kind === option.id ? 'border-primary/60 bg-primary/5' : 'border-border hover:bg-muted/40'
              ]"
            >
              <input v-model="kind" type="radio" name="kind" :value="option.id" class="mt-1 accent-primary flex-shrink-0" />
              <component :is="option.icon" class="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
              <span class="min-w-0 flex flex-col gap-0.5">
                <span class="text-sm font-medium text-foreground">{{ $t(option.label) }}</span>
                <span class="text-xs text-muted-foreground leading-relaxed">{{ $t(option.desc) }}</span>
              </span>
            </label>
          </fieldset>

          <fieldset v-if="kind === 'manual'" class="min-w-0">
            <legend class="text-xs font-medium text-foreground mb-2">{{ $t('navigation.libraries.holds') }}</legend>
            <div class="flex flex-wrap gap-1.5">
              <label
                v-for="option in HOLDS"
                :key="option.id"
                :class="[
                  'h-9 px-3 rounded-lg border flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50',
                  holds === option.id ? 'border-primary/60 bg-primary/5 text-foreground' : 'border-border text-muted-foreground hover:bg-muted/40'
                ]"
              >
                <input v-model="holds" type="radio" name="holds" :value="option.id" class="sr-only" />
                <component :is="option.icon" class="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                {{ $t(`lists.categories.${option.id}`) }}
              </label>
            </div>
          </fieldset>

          <label v-if="kind === 'manual'" class="flex flex-col gap-1 text-xs font-medium text-foreground">
            {{ $t('navigation.libraries.name') }}
            <input
              ref="nameEl"
              v-model="name"
              type="text"
              maxlength="200"
              required
              :placeholder="$t('navigation.libraries.namePlaceholder')"
              :class="inputClass"
            />
          </label>
          <p v-else class="text-xs text-muted-foreground">{{ $t('navigation.libraries.smartNext') }}</p>

          <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
        </form>

        <template #footer>
          <button type="button" :class="secondaryBtn" @click="emit('close')">{{ $t('common.cancel') }}</button>
          <button type="submit" :form="formId" :class="primaryBtn" :disabled="saving || (kind === 'manual' && !name.trim())">
            {{ kind === 'manual' ? $t('common.create') : $t('navigation.libraries.next') }}
          </button>
        </template>
      </FeatureModal>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, watch, nextTick, onMounted, onBeforeUnmount, useId } from 'vue';
import { useRoute } from 'vue-router';
import api from '../../api/client';
import { MIXED_LIBRARY_ICON, SMART_LIST_ICON, LIST_CATEGORY_ICONS } from '../../composables/useNavItems';
import { LIST_CATEGORIES } from '../../constants/media';
import FeatureModal from '../features/FeatureModal.vue';
import { inputClass, primaryBtn, secondaryBtn } from '../features/ui';
import { t } from '../../i18n';

const emit = defineEmits(['close', 'created', 'smart']);

const KINDS = [
  { id: 'manual', icon: MIXED_LIBRARY_ICON, label: 'navigation.libraries.manual', desc: 'navigation.libraries.manualDesc' },
  { id: 'smart', icon: SMART_LIST_ICON, label: 'navigation.libraries.smart', desc: 'navigation.libraries.smartDesc' }
];

// The same choices, in the same order, as the tabs of the Libraries page.
const HOLDS = [
  ...LIST_CATEGORIES.map((c) => ({ id: c.id, icon: LIST_CATEGORY_ICONS[c.id] })),
  { id: 'mixed', icon: MIXED_LIBRARY_ICON }
];

const route = useRoute();
const formId = useId();
const kind = ref('manual');
// Made from a tab of the Libraries page, it starts as that tab's kind.
const holds = ref(HOLDS.some((h) => h.id === route.query.category) && route.path === '/lists' ? route.query.category : 'mixed');
const name = ref('');
const nameEl = ref(null);
const saving = ref(false);
const error = ref('');
let returnFocus = document.activeElement;

watch(kind, (value) => { if (value === 'manual') nextTick(() => nameEl.value?.focus()); });

// A mixed library is a 'collection', which takes any kind of title; one of a single kind is a
// 'readlist', which can also keep titles the server doesn't have yet.
async function submit() {
  if (kind.value === 'smart') {
    // The rules editor opens next and takes over.
    returnFocus = null;
    emit('smart');
    return;
  }
  const value = name.value.trim();
  if (!value || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const body = holds.value === 'mixed'
      ? { name: value, type: 'collection' }
      : { name: value, type: 'readlist', category: holds.value };
    const res = await api.post('/collections', body);
    emit('created', res.data.collection);
    emit('close');
  } catch (err) {
    error.value = err.response?.data?.error || t('navigation.libraries.errors.create');
  } finally {
    saving.value = false;
  }
}

onMounted(() => nextTick(() => nameEl.value?.focus()));
onBeforeUnmount(() => { if (returnFocus?.isConnected) returnFocus.focus(); });
</script>
