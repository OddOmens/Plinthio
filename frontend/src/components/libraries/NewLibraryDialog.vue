<template>
  <Teleport to="body">
    <div @keydown.escape.stop="emit('close')">
      <FeatureModal :title="$t('navigation.libraries.new')" @close="emit('close')">
        <form :id="formId" class="flex flex-col gap-4" @submit.prevent="submit">
          <label class="flex flex-col gap-1 text-xs font-medium text-foreground">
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

          <fieldset class="min-w-0">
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
                {{ option.label }}
              </label>
            </div>
          </fieldset>

          <label
            :class="[
              'flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition',
              smart ? 'border-primary/60 bg-primary/5' : 'border-border hover:bg-muted/40'
            ]"
          >
            <input v-model="smart" type="checkbox" class="mt-1 accent-primary flex-shrink-0" />
            <component :is="SMART_LIST_ICON" class="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex flex-col gap-0.5">
              <span class="text-sm font-medium text-foreground">{{ $t('navigation.libraries.smart') }}</span>
              <span class="text-xs text-muted-foreground leading-relaxed">{{ $t('navigation.libraries.smartDesc') }}</span>
            </span>
          </label>
          <p v-if="smart" class="text-xs text-muted-foreground">{{ $t('navigation.libraries.smartNext') }}</p>

          <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
        </form>

        <template #footer>
          <button type="button" :class="secondaryBtn" @click="emit('close')">{{ $t('common.cancel') }}</button>
          <button type="submit" :form="formId" :class="primaryBtn" :disabled="saving || !name.trim()">
            {{ smart ? $t('navigation.libraries.next') : $t('common.create') }}
          </button>
        </template>
      </FeatureModal>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, nextTick, onMounted, onBeforeUnmount, useId } from 'vue';
import { useRoute } from 'vue-router';
import api from '../../api/client';
import { MIXED_LIBRARY_ICON, SMART_LIST_ICON, LIST_CATEGORY_ICONS } from '../../composables/useNavItems';
import { LIST_CATEGORIES } from '../../constants/media';
import FeatureModal from '../features/FeatureModal.vue';
import { inputClass, primaryBtn, secondaryBtn } from '../features/ui';
import { t } from '../../i18n';

// `smart` hands over { name, category } for the rules editor to carry on with.
const emit = defineEmits(['close', 'created', 'smart']);

const ANY = 'all';
// The same choices, in the same order, as the filters of the Libraries page.
const HOLDS = [
  { id: ANY, icon: MIXED_LIBRARY_ICON, get label() { return t('navigation.libraries.holdsAny'); } },
  ...LIST_CATEGORIES.map((c) => ({ id: c.id, icon: LIST_CATEGORY_ICONS[c.id], get label() { return c.label; } }))
];

const route = useRoute();
const formId = useId();
// Made while the Libraries page is filtered to one kind, it starts as that kind.
const fromPage = route.path === '/lists' && HOLDS.some((h) => h.id === route.query.category) ? route.query.category : ANY;
const holds = ref(fromPage);
const smart = ref(false);
const name = ref('');
const nameEl = ref(null);
const saving = ref(false);
const error = ref('');
let returnFocus = document.activeElement;

// Both manual types can do the same things now. One kept to a kind of media is still made as a
// 'readlist', because the Kobo sync, OPDS reading lists and older apps look for those by
// category; one for any media is a 'collection', since a readlist can't keep an empty category.
async function submit() {
  const value = name.value.trim();
  if (!value || saving.value) return;
  if (smart.value) {
    // The rules editor opens next and takes over.
    returnFocus = null;
    emit('smart', { name: value, category: holds.value });
    return;
  }
  saving.value = true;
  error.value = '';
  try {
    const body = holds.value === ANY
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
