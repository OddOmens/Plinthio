<template>
  <SectionHeader :title="$t('features.sync.title')" :description="$t('features.sync.description')" />

  <!-- Yearly reading goal -->
  <ReadingGoalCard />

  <!-- Kobo -->
  <SettingsCard :title="$t('features.kobo.title')" :description="$t('features.kobo.description')" :icon="TabletSmartphone">
    <div class="flex flex-col gap-3">
      <div v-if="newDevice" class="rounded-lg border border-primary/40 bg-primary/5 p-3 flex flex-col gap-2">
        <p class="text-xs font-semibold text-foreground">{{ $t('features.kobo.addressTitle') }}</p>
        <p class="text-[12px] text-muted-foreground leading-relaxed">{{ $t('features.kobo.addressHowTo') }}</p>
        <div class="flex gap-2">
          <input :value="newDevice.apiEndpoint" readonly class="field font-mono flex-1 min-w-0" :aria-label="$t('features.kobo.addressTitle')" @focus="$event.target.select()" />
          <button type="button" class="btn btn-secondary flex-shrink-0" @click="copy(newDevice.apiEndpoint)">
            <Check v-if="copied" class="w-3.5 h-3.5 text-emerald-500" /><Copy v-else class="w-3.5 h-3.5" />
            {{ copied ? $t('common.copied') : $t('common.copy') }}
          </button>
        </div>
        <code class="text-[11px] font-mono bg-muted rounded px-2 py-1 break-all">api_endpoint={{ newDevice.apiEndpoint }}</code>
        <p class="text-[11px] text-amber-600 dark:text-amber-400">{{ $t('features.kobo.addressOnce') }}</p>
      </div>

      <p v-if="!kobo.converter" class="text-[12px] text-muted-foreground">{{ $t('features.kobo.noConverter') }}</p>

      <div v-for="d in kobo.devices" :key="d.id" class="flex flex-wrap items-center gap-2 py-2 border-b border-border last:border-0">
        <div class="flex-1 min-w-[10rem]">
          <p class="text-xs font-semibold text-foreground">{{ d.name }}</p>
          <p class="text-[11px] text-muted-foreground">{{ d.lastSeenAt ? $t('features.kobo.lastSeen', { when: formatDateTime(d.lastSeenAt) }) : $t('features.kobo.neverSeen') }}</p>
        </div>
        <select class="field py-1 max-w-[12rem]" :value="d.collectionId || ''" :aria-label="$t('features.kobo.whichBooks')" @change="setCollection(d, $event.target.value)">
          <option value="">{{ $t('features.kobo.allBooks') }}</option>
          <option v-for="l in lists" :key="l.id" :value="l.id">{{ l.name }}</option>
        </select>
        <button type="button" class="btn btn-secondary" @click="resync(d)">{{ $t('features.kobo.resync') }}</button>
        <button type="button" class="btn btn-secondary text-destructive" @click="removeDevice(d)">{{ $t('common.remove') }}</button>
      </div>

      <form class="flex flex-wrap gap-2" @submit.prevent="addDevice">
        <input v-model.trim="deviceName" class="field flex-1 min-w-[10rem]" maxlength="80" :placeholder="$t('features.kobo.namePlaceholder')" :aria-label="$t('features.kobo.name')" />
        <button type="submit" class="btn btn-primary" :disabled="busy">{{ $t('features.kobo.add') }}</button>
      </form>
      <p v-if="koboError" class="text-xs text-destructive">{{ koboError }}</p>
    </div>
  </SettingsCard>

  <!-- Hardcover -->
  <SettingsCard :title="$t('features.hardcover.title')" :description="$t('features.hardcover.description')" :icon="RefreshCcw">
    <div class="flex flex-col gap-3">
      <template v-if="hardcover.connected">
        <p class="text-xs text-foreground">{{ $t('features.hardcover.connectedAs', { name: hardcover.username || '—' }) }}</p>
        <p class="text-[11px] text-muted-foreground">
          {{ hardcover.lastSyncAt ? $t('features.hardcover.lastSync', { when: formatDateTime(hardcover.lastSyncAt), count: hardcover.syncedCount }) : $t('features.hardcover.notSynced') }}
        </p>
        <p v-if="hardcover.lastError" class="text-[11px] text-destructive">{{ hardcover.lastError }}</p>
        <p v-if="syncResult" class="text-[11px] text-primary">{{ $t('features.hardcover.result', { sent: syncResult.sent, unknown: syncResult.unknown }) }}</p>
        <div class="flex gap-2">
          <button type="button" class="btn btn-primary" :disabled="busy" @click="syncHardcover">{{ $t('features.hardcover.syncNow') }}</button>
          <button type="button" class="btn btn-secondary" :disabled="busy" @click="disconnectHardcover">{{ $t('features.hardcover.disconnect') }}</button>
        </div>
      </template>
      <form v-else class="flex flex-col gap-2" @submit.prevent="connectHardcover">
        <p class="text-[12px] text-muted-foreground">{{ $t('features.hardcover.howTo') }}</p>
        <div class="flex flex-wrap gap-2">
          <input v-model.trim="hardcoverToken" type="password" autocomplete="off" class="field flex-1 min-w-[12rem] font-mono" :placeholder="$t('features.hardcover.tokenPlaceholder')" :aria-label="$t('features.hardcover.token')" />
          <button type="submit" class="btn btn-primary" :disabled="busy || !hardcoverToken">{{ $t('features.hardcover.connect') }}</button>
        </div>
      </form>
      <p v-if="hardcoverError" class="text-xs text-destructive">{{ hardcoverError }}</p>
    </div>
  </SettingsCard>

  <!-- Import / export -->
  <SettingsCard :title="$t('features.history.title')" :description="$t('features.history.description')" :icon="FileSpreadsheet">
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-secondary" :disabled="busy" @click="exportCsv"><Download class="w-3.5 h-3.5" /> {{ $t('features.history.export') }}</button>
        <label class="btn btn-secondary cursor-pointer">
          <Upload class="w-3.5 h-3.5" /> {{ $t('features.history.chooseFile') }}
          <input type="file" accept=".csv,text/csv" class="sr-only" @change="pickFile" />
        </label>
      </div>
      <div v-if="importPreview" class="rounded-lg bg-muted/40 p-3 flex flex-col gap-2">
        <p class="text-xs text-foreground">
          {{ $t(importPreview.dryRun ? 'features.history.previewSummary' : 'features.history.doneSummary', {
            rows: importPreview.rows, matched: importPreview.matched, finished: importPreview.finished, rated: importPreview.rated, wantToRead: importPreview.wantToRead
          }) }}
        </p>
        <details v-if="importPreview.unmatched?.length" class="text-[11px] text-muted-foreground">
          <summary class="cursor-pointer">{{ $t('features.history.unmatched', { count: importPreview.unmatched.length }) }}</summary>
          <ul class="mt-1 max-h-40 overflow-y-auto">
            <li v-for="(u, i) in importPreview.unmatched" :key="i">{{ u.title }}<span v-if="u.author"> — {{ u.author }}</span></li>
          </ul>
        </details>
        <div v-if="importPreview.dryRun" class="flex gap-2">
          <button type="button" class="btn btn-primary" :disabled="busy || !importPreview.matched" @click="runImport(false)">{{ $t('features.history.import') }}</button>
          <button type="button" class="btn btn-secondary" @click="importPreview = null; importFile = null">{{ $t('common.cancel') }}</button>
        </div>
      </div>
      <p v-if="historyError" class="text-xs text-destructive">{{ historyError }}</p>
    </div>
  </SettingsCard>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue';
import { Copy, Check, Download, Upload, TabletSmartphone, RefreshCcw, FileSpreadsheet } from '@lucide/vue';
import api from '../../../api/client';
import { t } from '../../../i18n';
import { useDialogStore } from '../../../stores/dialog';
import { formatDateTime } from '../../../utils/settingsFormat';
import { errorText } from '../../features/ui';
import SectionHeader from '../SectionHeader.vue';
import SettingsCard from '../SettingsCard.vue';
import ReadingGoalCard from '../../features/ReadingGoalCard.vue';

const dialog = useDialogStore();
const busy = ref(false);

// ── Kobo ──
const kobo = reactive({ devices: [], converter: true });
const lists = ref([]);
const deviceName = ref('');
const newDevice = ref(null);
const copied = ref(false);
const koboError = ref('');

async function loadKobo() {
  try {
    const [devices, readlists, smart] = await Promise.all([
      api.get('/kobo/devices'),
      api.get('/collections', { params: { type: 'readlist', category: 'read' } }),
      api.get('/collections', { params: { type: 'smart', category: 'read' } })
    ]);
    Object.assign(kobo, devices.data);
    lists.value = [...(smart.data.collections || []), ...(readlists.data.collections || [])];
  } catch (err) {
    koboError.value = errorText(err);
  }
}

async function koboCall(fn) {
  busy.value = true;
  koboError.value = '';
  try {
    await fn();
  } catch (err) {
    koboError.value = errorText(err);
  } finally {
    busy.value = false;
  }
}
const addDevice = () => koboCall(async () => {
  const res = await api.post('/kobo/devices', { name: deviceName.value || 'Kobo' });
  newDevice.value = res.data;
  deviceName.value = '';
  await loadKobo();
});
const setCollection = (d, id) => koboCall(async () => {
  await api.put(`/kobo/devices/${d.id}`, { collectionId: id || null });
  d.collectionId = id || null;
});
const resync = (d) => koboCall(async () => {
  await api.post(`/kobo/devices/${d.id}/resync`);
  dialog.alert({ title: t('features.kobo.resync'), message: t('features.kobo.resyncDone') });
});
async function removeDevice(d) {
  if (!await dialog.confirm({ title: t('features.kobo.removeTitle'), message: t('features.kobo.removeMessage', { name: d.name }), danger: true })) return;
  await koboCall(async () => {
    await api.delete(`/kobo/devices/${d.id}`);
    await loadKobo();
  });
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 2000);
  } catch {
    // Selecting the field still lets them copy by hand.
  }
}

// ── Hardcover ──
const hardcover = ref({ connected: false });
const hardcoverToken = ref('');
const hardcoverError = ref('');
const syncResult = ref(null);
async function hardcoverCall(fn) {
  busy.value = true;
  hardcoverError.value = '';
  try {
    await fn();
  } catch (err) {
    hardcoverError.value = errorText(err);
  } finally {
    busy.value = false;
  }
}
const connectHardcover = () => hardcoverCall(async () => {
  const res = await api.put('/reading/hardcover', { token: hardcoverToken.value });
  hardcover.value = res.data;
  hardcoverToken.value = '';
});
const syncHardcover = () => hardcoverCall(async () => {
  const res = await api.post('/reading/hardcover/sync', {}, { timeout: 120000 });
  syncResult.value = res.data;
  hardcover.value = res.data;
});
const disconnectHardcover = () => hardcoverCall(async () => {
  await api.delete('/reading/hardcover');
  hardcover.value = { connected: false };
  syncResult.value = null;
});

// ── Import / export ──
const importFile = ref(null);
const importPreview = ref(null);
const historyError = ref('');

async function exportCsv() {
  busy.value = true;
  historyError.value = '';
  try {
    const res = await api.get('/reading/export.csv', { responseType: 'blob', timeout: 60000 });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plinthio-reading-history.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    historyError.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

async function pickFile(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  importFile.value = file;
  await runImport(true);
}

async function runImport(dryRun) {
  busy.value = true;
  historyError.value = '';
  try {
    // Sent as a file: exports run to megabytes, past what a JSON body may hold.
    const form = new FormData();
    form.append('file', importFile.value);
    form.append('dryRun', String(dryRun));
    const res = await api.post('/reading/import', form, { timeout: 120000 });
    importPreview.value = res.data;
  } catch (err) {
    historyError.value = errorText(err);
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  loadKobo();
  try {
    hardcover.value = (await api.get('/reading/hardcover')).data;
  } catch {
    hardcover.value = { connected: false };
  }
});
</script>
