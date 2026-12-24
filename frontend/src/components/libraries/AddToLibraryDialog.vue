<template>
  <!-- Every library filled by hand that can take this title, each ticked when the title is in
       it. A tap adds or removes it straight away. -->
  <Teleport to="body">
    <div @keydown.escape.stop="emit('close')">
      <FeatureModal :title="$t('lists.picker.title')" :subtitle="subject.title || ''" @close="emit('close')">
        <p v-if="loading" class="py-4 text-center text-xs text-muted-foreground">{{ $t('lists.picker.loading') }}</p>
        <p v-else-if="loadError" role="alert" class="py-4 text-center text-xs text-destructive">{{ loadError }}</p>
        <p v-else-if="!rows.length" class="py-2 text-xs text-muted-foreground">{{ $t('lists.picker.empty') }}</p>

        <ul v-else class="flex flex-col gap-1 list-none m-0 p-0">
          <li v-for="row in rows" :key="row.id">
            <button
              type="button"
              role="checkbox"
              :aria-checked="String(!!row.in_collection)"
              :disabled="busy.has(row.id)"
              @click="toggle(row)"
              class="w-full min-h-10 px-3 py-2 rounded-lg border flex items-center gap-3 text-left transition disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              :class="row.in_collection ? 'border-primary/50 bg-primary/5' : 'border-border hover:bg-muted/50'"
            >
              <component :is="libraryIcon(row)" class="w-4 h-4 text-muted-foreground flex-shrink-0" aria-hidden="true" />
              <span class="flex-1 min-w-0 text-sm text-foreground [overflow-wrap:anywhere]">{{ row.name }}</span>
              <span
                class="w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition"
                :class="row.in_collection ? 'bg-primary border-primary text-primary-foreground' : 'border-border'"
                aria-hidden="true"
              >
                <Check v-if="row.in_collection" class="w-3.5 h-3.5 stroke-[3]" />
              </span>
            </button>
          </li>
        </ul>

        <form class="pt-3 border-t border-border flex flex-col gap-2" @submit.prevent="createAndAdd">
          <label :for="nameId" class="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Plus class="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
            {{ $t('lists.picker.newLibrary') }}
          </label>
          <div class="flex flex-wrap gap-2">
            <input
              :id="nameId"
              v-model="newName"
              type="text"
              maxlength="200"
              :placeholder="$t('lists.picker.namePlaceholder')"
              :class="inputClass"
              class="flex-1 min-w-[10rem]"
            />
            <button type="submit" :class="primaryBtn" class="whitespace-nowrap" :disabled="!newName.trim() || creating">
              {{ $t('common.create') }}
            </button>
          </div>
        </form>

        <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>

        <template #footer>
          <button type="button" :class="secondaryBtn" @click="emit('close')">{{ $t('common.done') }}</button>
        </template>
      </FeatureModal>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, useId } from 'vue';
import { Check, Plus } from '@lucide/vue';
import api from '../../api/client';
import { useNavStore } from '../../stores/nav';
import { libraryIcon } from '../../composables/useNavItems';
import FeatureModal from '../features/FeatureModal.vue';
import { inputClass, primaryBtn, secondaryBtn } from '../features/ui';
import { t } from '../../i18n';

// `item`: a title on the server. `external`: one that isn't, in the shape
// POST /collections/:id/external takes (see utils/externalTitle.js). Pass one of them.
const props = defineProps({
  item: { type: Object, default: null },
  external: { type: Object, default: null }
});
// `changed` carries the names of the libraries that hold the title now.
const emit = defineEmits(['close', 'changed']);

const navStore = useNavStore();
const nameId = useId();
const rows = ref([]);
const loading = ref(true);
const loadError = ref('');
const error = ref('');
const busy = ref(new Set());
const newName = ref('');
const creating = ref(false);
const returnFocus = document.activeElement;

const subject = computed(() => props.item || props.external || {});
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const res = props.item
      ? await api.get(`/collections/for-item/${props.item.id}`)
      : await api.get('/collections/for-external', {
        params: { source: props.external.source, externalId: props.external.externalId, mediaType: props.external.mediaType }
      });
    rows.value = (res.data.folders || []).sort(byName);
  } catch (err) {
    rows.value = [];
    loadError.value = t('lists.picker.loadFailed');
  } finally {
    loading.value = false;
  }
}

function setBusy(id, on) {
  const next = new Set(busy.value);
  if (on) next.add(id);
  else next.delete(id);
  busy.value = next;
}

function changed() {
  emit('changed', rows.value.filter((row) => row.in_collection).map((row) => row.name));
  navStore.changed();
}

// Resolves to the new entry's id for a title that isn't on the server.
async function add(row) {
  if (props.item) {
    await api.post(`/collections/${row.id}/items`, { itemId: props.item.id });
    return null;
  }
  try {
    const res = await api.post(`/collections/${row.id}/external`, props.external);
    return res.data.id;
  } catch (err) {
    // Already there (P502): ask again for the entry's id, so it can still be taken out.
    if (err.response?.data?.code !== 'P502') throw err;
    await load();
    return null;
  }
}

async function remove(row) {
  if (props.item) {
    await api.delete(`/collections/${row.id}/items/${props.item.id}`);
    return;
  }
  let entryId = row.entry_id;
  // The id can be missing if the rows were reloaded while it was being added.
  if (!entryId) {
    await load();
    entryId = rows.value.find((r) => r.id === row.id)?.entry_id;
  }
  if (entryId) await api.delete(`/collections/${row.id}/external/${entryId}`);
}

async function toggle(row) {
  if (busy.value.has(row.id)) return;
  const adding = !row.in_collection;
  setBusy(row.id, true);
  error.value = '';
  try {
    let entryId = null;
    if (adding) entryId = await add(row);
    else await remove(rows.value.find((r) => r.id === row.id) || row);
    // Rows may have been reloaded meanwhile, so update the one on screen, not `row`.
    const current = rows.value.find((r) => r.id === row.id);
    if (current) {
      current.in_collection = adding ? 1 : 0;
      if (entryId) current.entry_id = entryId;
      if (!adding) current.entry_id = null;
    }
    changed();
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.picker.updateFailed');
  } finally {
    setBusy(row.id, false);
  }
}

async function createAndAdd() {
  const name = newName.value.trim();
  if (!name || creating.value) return;
  creating.value = true;
  error.value = '';
  try {
    const res = await api.post('/collections', { name, type: 'collection' });
    const row = { ...res.data.collection, in_collection: 0 };
    rows.value = [...rows.value, row].sort(byName);
    newName.value = '';
    await toggle(rows.value.find((r) => r.id === row.id));
  } catch (err) {
    error.value = err.response?.data?.error || t('lists.picker.createFailed');
  } finally {
    creating.value = false;
  }
}

onMounted(load);
onBeforeUnmount(() => { if (returnFocus?.isConnected) returnFocus.focus(); });
</script>
