<template>
  <!-- What an admin lets one account see, per media folder (PUT /users/:id/access). The
       account's own hides come on top; it can't bring back what's left out here. -->
  <SettingsDialog :open="open" :title="$t('admin.users.folderAccess.dialogTitle', { name: user?.username || '' })" width="sm:max-w-2xl" @close="$emit('close')">
    <p class="text-[13px] text-muted-foreground">{{ $t('admin.users.folderAccess.intro') }}</p>

    <p v-if="loading" class="text-sm text-muted-foreground">{{ $t('common.loading') }}</p>
    <p v-else-if="loadError" class="text-sm text-destructive">{{ loadError }}</p>

    <template v-else>
      <p v-if="!folders.length" class="text-sm text-muted-foreground">{{ $t('admin.users.folderAccess.noFolders') }}</p>

      <section v-for="folder in folders" :key="folder.id" class="rounded-lg border border-border">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-foreground">{{ folder.name }}</p>
            <p class="text-[12px] text-muted-foreground">{{ $t('admin.users.folderAccess.titleCount', { count: folder.count }) }}</p>
          </div>
          <select v-model="folder.mode" class="field field-sm w-auto" :aria-label="$t('admin.users.folderAccess.modeAria', { folder: folder.name })" @change="modeChanged(folder)">
            <option value="all">{{ $t('admin.users.folderAccess.modes.all') }}</option>
            <option value="except">{{ $t('admin.users.folderAccess.modes.except') }}</option>
            <option value="only">{{ $t('admin.users.folderAccess.modes.only') }}</option>
            <option value="none">{{ $t('admin.users.folderAccess.modes.none') }}</option>
          </select>
        </div>

        <div v-if="folder.mode === 'only' || folder.mode === 'except'" class="border-t border-border px-3 py-2.5 flex flex-col gap-2">
          <p class="text-[12px] text-muted-foreground">
            <template v-if="!folder.titles.length">{{ $t(folder.mode === 'only' ? 'admin.users.folderAccess.noneChosenOnly' : 'admin.users.folderAccess.noneChosenExcept') }}</template>
            <template v-else>{{ $t(folder.mode === 'only' ? 'admin.users.folderAccess.chosenOnly' : 'admin.users.folderAccess.chosenExcept') }}</template>
          </p>
          <ul v-if="folder.titles.length" class="flex flex-wrap gap-1.5">
            <li v-for="title in folder.titles" :key="keyOf(title)" class="inline-flex items-center gap-1 rounded-md bg-muted pl-2 pr-1 py-0.5 text-[12px] text-foreground">
              <Layers v-if="title.kind === 'series'" class="w-3 h-3 text-muted-foreground flex-shrink-0" />
              <span>{{ title.label || $t('admin.users.folderAccess.gone') }}</span>
              <span v-if="title.kind === 'series'" class="text-muted-foreground">· {{ title.count }}</span>
              <button type="button" class="w-5 h-5 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-background" :aria-label="$t('admin.users.folderAccess.remove', { name: title.label || '' })" @click="toggle(folder, title)">
                <X class="w-3 h-3" />
              </button>
            </li>
          </ul>
          <div>
            <button v-if="picker?.folder !== folder" type="button" class="btn btn-secondary h-8" @click="openPicker(folder)">
              <ListChecks class="w-3.5 h-3.5" /> {{ $t('admin.users.folderAccess.chooseTitles') }}
            </button>
          </div>

          <!-- The picker: series (a whole show or book series, later episodes included) and
               single titles; a search covers both. -->
          <div v-if="picker?.folder === folder" class="rounded-md border border-border bg-background">
            <div class="flex items-center gap-2 p-2 border-b border-border">
              <button v-if="picker.series" type="button" class="btn btn-ghost h-8 btn-icon flex-shrink-0" :aria-label="$t('admin.users.folderAccess.back')" @click="openSeries(null)">
                <ChevronLeft class="w-4 h-4" />
              </button>
              <p v-if="picker.series" class="text-sm font-medium text-foreground flex-1 min-w-0">{{ picker.series }}</p>
              <input v-else v-model="picker.q" type="search" class="field field-sm flex-1 min-w-0" :placeholder="$t('admin.users.folderAccess.search')" :aria-label="$t('admin.users.folderAccess.search')" @input="searchSoon" />
              <button type="button" class="btn btn-primary h-8 flex-shrink-0" @click="picker = null">{{ $t('admin.users.folderAccess.done') }}</button>
            </div>
            <div class="max-h-72 overflow-y-auto p-1">
              <p v-if="picker.loading" class="px-2 py-2 text-[12px] text-muted-foreground">{{ $t('common.loading') }}</p>
              <template v-else>
                <p v-if="picker.series === null && picker.results.series.length" class="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{{ $t('admin.users.folderAccess.seriesGroup') }}</p>
                <div v-for="s in picker.results.series" :key="`s:${s.name}`" class="flex items-center gap-2 rounded hover:bg-muted/60">
                  <label class="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 cursor-pointer text-sm text-foreground">
                    <input type="checkbox" class="rounded border-border accent-primary" :checked="isChosen(folder, { kind: 'series', value: s.name })" @change="toggle(folder, { kind: 'series', value: s.name, label: s.name, count: s.count })" />
                    <span class="min-w-0 break-words">{{ s.name }}</span>
                    <span class="text-[12px] text-muted-foreground flex-shrink-0">{{ $t('admin.users.folderAccess.titleCount', { count: s.count }) }}</span>
                  </label>
                  <button type="button" class="btn btn-ghost h-7 text-[12px] flex-shrink-0" @click="openSeries(s.name)">{{ $t('admin.users.folderAccess.pickSingle') }}</button>
                </div>
                <p v-if="picker.series === null && picker.results.titles.length" class="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{{ $t('admin.users.folderAccess.titlesGroup') }}</p>
                <label v-for="item in picker.results.titles" :key="`i:${item.id}`" class="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/60 cursor-pointer text-sm text-foreground">
                  <input type="checkbox" class="rounded border-border accent-primary" :checked="isChosen(folder, { kind: 'item', value: item.id })" :disabled="!!item.series && isChosen(folder, { kind: 'series', value: item.series })" @change="toggle(folder, { kind: 'item', value: item.id, label: item.title, count: 1 })" />
                  <span class="min-w-0 break-words">{{ item.title }}</span>
                  <span v-if="item.year" class="text-[12px] text-muted-foreground flex-shrink-0">{{ item.year }}</span>
                  <span v-if="item.series && picker.series === null" class="text-[12px] text-muted-foreground min-w-0 break-words">· {{ item.series }}</span>
                </label>
                <p v-if="!picker.results.series.length && !picker.results.titles.length" class="px-2 py-2 text-[12px] text-muted-foreground">{{ $t('admin.users.folderAccess.nothingFound') }}</p>
                <p v-if="picker.results.more" class="px-2 py-2 text-[12px] text-muted-foreground">{{ $t('admin.users.folderAccess.more') }}</p>
              </template>
            </div>
          </div>
        </div>
      </section>

      <div v-if="folders.length">
        <label for="access-new-folders" class="field-label">{{ $t('admin.users.folderAccess.newFolders') }}</label>
        <select id="access-new-folders" v-model="newFolders" class="field">
          <option value="all">{{ $t('admin.users.folderAccess.newFoldersAll') }}</option>
          <option value="none">{{ $t('admin.users.folderAccess.newFoldersNone') }}</option>
        </select>
      </div>
    </template>

    <template #footer>
      <button v-if="wasLimited" type="button" class="btn btn-secondary" :disabled="saving" @click="giveEverything">{{ $t('admin.users.folderAccess.everythingBack') }}</button>
      <button type="button" class="btn btn-secondary ml-auto" @click="$emit('close')">{{ $t('common.cancel') }}</button>
      <button type="button" class="btn btn-primary" :disabled="saving || loading || !!loadError" @click="save">{{ saving ? $t('common.saving') : $t('common.save') }}</button>
    </template>
  </SettingsDialog>
</template>

<script setup>
import { ref, watch } from 'vue';
import { X, ListChecks, ChevronLeft, Layers } from '@lucide/vue';
import api from '../../api/client';
import { useDialogStore } from '../../stores/dialog';
import SettingsDialog from '../settings/SettingsDialog.vue';
import { t } from '../../i18n';

const props = defineProps({
  open: { type: Boolean, default: false },
  user: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);
const dialog = useDialogStore();

const loading = ref(false);
const loadError = ref('');
const saving = ref(false);
const folders = ref([]);
const newFolders = ref('all');
const wasLimited = ref(false);
const picker = ref(null);

const keyOf = (title) => `${title.kind}:${title.value}`;

async function load() {
  if (!props.user) return;
  loading.value = true;
  loadError.value = '';
  picker.value = null;
  try {
    const { data } = await api.get(`/users/${props.user.id}/access`);
    const access = data.access;
    const byId = new Map((access?.folders || []).map((f) => [f.libraryId, f]));
    folders.value = data.libraries.map((lib) => {
      const set = byId.get(lib.id);
      return {
        id: lib.id,
        name: lib.name,
        count: lib.item_count,
        mode: set ? set.mode : (access ? access.newFolders : 'all'),
        titles: set ? set.titles.map((title) => ({ ...title })) : []
      };
    });
    newFolders.value = access ? access.newFolders : 'all';
    wasLimited.value = !!access;
  } catch (err) {
    loadError.value = err.response?.data?.error || t('admin.users.folderAccess.couldNotLoad');
  } finally {
    loading.value = false;
  }
}
watch(() => [props.open, props.user?.id], ([open]) => { if (open) load(); }, { immediate: true });

function modeChanged(folder) {
  if (picker.value?.folder === folder && folder.mode !== 'only' && folder.mode !== 'except') picker.value = null;
}

const isChosen = (folder, title) => folder.titles.some((chosen) => keyOf(chosen) === keyOf(title));

function toggle(folder, title) {
  const key = keyOf(title);
  const at = folder.titles.findIndex((chosen) => keyOf(chosen) === key);
  if (at === -1) folder.titles.push(title);
  else folder.titles.splice(at, 1);
}

// ─── Picker ──────────────────────────────────────────────────────────────
let searchTimer = null;
let requestId = 0;

async function fetchPicker() {
  const p = picker.value;
  if (!p) return;
  const mine = ++requestId;
  p.loading = true;
  try {
    const params = p.series ? { series: p.series } : (p.q.trim() ? { q: p.q.trim() } : {});
    const { data } = await api.get(`/users/access/titles/${encodeURIComponent(p.folder.id)}`, { params });
    if (mine !== requestId || picker.value !== p) return;
    p.results = { series: data.series || [], titles: data.titles || [], more: !!data.more };
  } catch (err) {
    if (mine === requestId) dialog.alert(err.response?.data?.error || t('admin.users.folderAccess.couldNotLoad'));
  } finally {
    if (mine === requestId) p.loading = false;
  }
}

function openPicker(folder) {
  picker.value = { folder, q: '', series: null, loading: true, results: { series: [], titles: [], more: false } };
  fetchPicker();
}

function openSeries(name) {
  if (!picker.value) return;
  picker.value.series = name;
  fetchPicker();
}

function searchSoon() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(fetchPicker, 250);
}

// ─── Save ────────────────────────────────────────────────────────────────
async function put(access) {
  saving.value = true;
  try {
    const { data } = await api.put(`/users/${props.user.id}/access`, { access });
    emit('saved', data.access);
    emit('close');
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('admin.users.folderAccess.couldNotSave'));
  } finally {
    saving.value = false;
  }
}

function save() {
  put({
    newFolders: newFolders.value,
    folders: folders.value.map((folder) => ({
      libraryId: folder.id,
      mode: folder.mode,
      ...(folder.mode === 'only' || folder.mode === 'except'
        ? { titles: folder.titles.map(({ kind, value }) => ({ kind, value })) }
        : {})
    }))
  });
}

function giveEverything() {
  put(null);
}
</script>
