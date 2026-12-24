<template>
  <SettingsCard id="sync-import" :title="$t('features.importApps.title')" :description="$t('features.importApps.description')" :icon="ArrowDownToLine">
    <div class="flex flex-col gap-3">
      <OptionTiles v-model="source" :label="$t('features.importApps.source')" :options="sourceOptions" :disabled="busy || !!preview" size="wide" />

      <template v-if="!preview">
        <div class="flex flex-col gap-1.5">
          <p class="text-[12px] text-foreground">{{ $t(`features.importApps.sources.${source}.steps`) }}</p>
          <ul class="list-disc pl-5 flex flex-col gap-1 text-[12px] text-muted-foreground leading-relaxed">
            <li v-for="step in STEPS[source]" :key="step">{{ $t(`features.importApps.sources.${source}.${step}`) }}</li>
          </ul>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <label class="btn btn-primary cursor-pointer whitespace-nowrap focus-within:ring-2 focus-within:ring-ring" :class="{ 'opacity-50 pointer-events-none': busy }">
            <Upload class="w-3.5 h-3.5" /> {{ $t('features.importApps.chooseFiles') }}
            <input ref="fileInput" type="file" multiple :accept="accept" class="sr-only" :disabled="busy" @change="pickFiles" />
          </label>
          <p class="field-hint" role="status">{{ busy ? $t('features.importApps.working') : $t('features.importApps.filesHint') }}</p>
        </div>
      </template>

      <div v-if="preview" ref="previewBox" tabindex="-1" class="rounded-lg bg-muted/40 p-3 flex flex-col gap-3 outline-none" data-testid="import-preview">
        <ul class="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
          <li v-for="f in preview.files" :key="f.name" class="break-all">{{ $t('features.importApps.fileLine', { file: f.name, kind: $t(`features.importApps.fileKinds.${f.kind}`) }) }}</li>
        </ul>

        <p v-for="w in preview.warnings" :key="w.code + w.file" class="text-[12px] text-amber-600 dark:text-amber-400">
          {{ $t('features.importApps.highlightLimit', { file: w.file }) }}
        </p>

        <dl class="flex flex-col gap-2">
          <div v-for="kind in shownKinds" :key="kind" class="flex flex-col gap-1">
            <dt class="text-xs font-semibold text-foreground">{{ $t(`features.importApps.kinds.${kind}`) }}</dt>
            <dd class="flex flex-wrap gap-1.5">
              <span v-for="part in partsFor(kind)" :key="part" class="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px]" :class="part === 'add' || part === 'added' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'">
                {{ $t(`features.importApps.count.${part}`, { count: countFor(kind, part) }) }}
              </span>
            </dd>
          </div>
        </dl>
        <p v-if="!done && !hasAdds" class="text-xs text-foreground">{{ $t('features.importApps.nothing') }}</p>
        <p v-if="!done && hasKept" class="field-hint">{{ $t('features.importApps.keptHint') }}</p>

        <div v-if="!done && preview.libraries.length" class="flex flex-col gap-2">
          <label v-for="(lib, i) in preview.libraries" :key="lib.key" class="flex flex-col gap-1">
            <span class="field-label">{{ $t('features.importApps.libraryName') }}</span>
            <span class="field-hint break-all">{{ $t('features.importApps.libraryFrom', { file: lib.file, count: lib.titles }) }}</span>
            <input v-model="libraryNames[lib.key]" class="field" maxlength="200" :placeholder="$t('features.importApps.libraryDefault', { n: i + 1 })" />
          </label>
        </div>

        <details v-if="preview.unmatched.length" class="text-[11px] text-muted-foreground">
          <summary class="cursor-pointer">{{ $t('features.importApps.unmatched', { count: preview.unmatched.length }) }}</summary>
          <ul class="mt-1 max-h-40 overflow-y-auto">
            <li v-for="(u, i) in preview.unmatched" :key="i">{{ unmatchedLine(u) }}</li>
          </ul>
        </details>
        <details v-if="preview.unplaced.length" class="text-[11px] text-muted-foreground">
          <summary class="cursor-pointer">{{ $t('features.importApps.unplaced', { count: preview.unplaced.length }) }}</summary>
          <ul class="mt-1 max-h-40 overflow-y-auto flex flex-col gap-1">
            <li v-for="(h, i) in preview.unplaced" :key="i">
              <I18nT keypath="features.importApps.unplacedLine" :params="{ text: h.text || '…', reason: $t(`features.importApps.reasons.${h.reason}`) }">
                <template #title><span class="text-foreground">{{ h.title }}</span></template>
              </I18nT>
            </li>
          </ul>
        </details>

        <p v-if="done" class="text-xs text-primary" role="status">{{ $t('features.importApps.done') }}</p>
        <div class="flex flex-wrap gap-2">
          <template v-if="!done">
            <button type="button" class="btn btn-primary whitespace-nowrap" :disabled="busy || !hasAdds" @click="confirmImport">{{ $t('features.importApps.import') }}</button>
            <button type="button" class="btn btn-secondary whitespace-nowrap" :disabled="busy" @click="cancel">{{ $t('common.cancel') }}</button>
          </template>
          <button v-else ref="doneButton" type="button" class="btn btn-secondary whitespace-nowrap" @click="reset">{{ $t('common.done') }}</button>
        </div>
      </div>
      <p v-if="error" class="text-xs text-destructive" role="alert">{{ error }}</p>
    </div>
  </SettingsCard>
</template>

<script setup>
import { ref, reactive, computed, nextTick, onMounted } from 'vue';
import { ArrowDownToLine, Upload, BookOpenText } from '@lucide/vue';
import api from '../../../api/client';
import { t } from '../../../i18n';
import I18nT from '../../../i18n/I18nT.vue';
import { errorText } from '../../features/ui';
import SettingsCard from '../SettingsCard.vue';
import OptionTiles from '../../OptionTiles.vue';

// Each app the server can import from, with the steps for downloading its files. Another app
// is another entry here and in the locales; the file types each takes come from the server.
const SOURCES = { bookorbit: { icon: BookOpenText } };
const STEPS = { bookorbit: ['highlights', 'books', 'history', 'collections'] };

const source = ref('bookorbit');
const sourceOptions = computed(() => Object.entries(SOURCES).map(([id, s]) => ({
  id, icon: s.icon, label: t(`features.importApps.sources.${id}.name`), desc: t(`features.importApps.sources.${id}.desc`)
})));
const accepts = ref({});
const accept = computed(() => (accepts.value[source.value] || []).join(','));
onMounted(async () => {
  try {
    const res = await api.get('/import/sources');
    accepts.value = Object.fromEntries(res.data.sources.map((s) => [s.id, s.accept]));
  } catch { /* without it the file picker just shows every file */ }
});

const busy = ref(false);
const error = ref('');
const preview = ref(null);
const done = ref(null);
const libraryNames = reactive({});
const fileInput = ref(null);
const previewBox = ref(null);
const doneButton = ref(null);

const counts = computed(() => done.value?.counts || preview.value?.counts || {});
// The kinds in the server's order.
const kinds = computed(() => Object.keys(counts.value));
const countFor = (kind, part) => counts.value[kind]?.[part === 'added' ? 'add' : part] || 0;
// After importing, only what was added; before, everything that would happen.
const partsFor = (kind) => (done.value ? ['added'] : ['add', 'already', 'kept', 'missing']).filter((p) => countFor(kind, p) > 0);
const shownKinds = computed(() => kinds.value.filter((k) => partsFor(k).length));
const hasAdds = computed(() => kinds.value.some((k) => countFor(k, 'add') > 0));
const hasKept = computed(() => kinds.value.some((k) => countFor(k, 'kept') > 0));

function unmatchedLine(u) {
  const line = u.author ? t('features.importApps.titleBy', { title: u.title, author: u.author }) : u.title;
  return u.reason === 'ambiguous' ? t('features.importApps.withReason', { text: line, reason: t('features.importApps.reasons.ambiguous') }) : line;
}

// Focus follows each step, since the control that had it is replaced.
async function focusOn(target) {
  await nextTick();
  target.value?.focus();
}

async function run(fn) {
  busy.value = true;
  error.value = '';
  try {
    await fn();
  } catch (err) {
    const file = err?.response?.data?.file;
    error.value = file ? t('features.importApps.fileError', { file, message: errorText(err) }) : errorText(err);
  } finally {
    busy.value = false;
  }
}

function pickFiles(event) {
  const files = [...(event.target.files || [])];
  event.target.value = '';
  if (!files.length) return;
  // The file input is disabled while working, which drops its focus: give it back on an error.
  run(async () => {
    const form = new FormData();
    form.append('source', source.value);
    for (const f of files) form.append('files', f);
    // Placing highlights means reading each book, which can take a while on a big library.
    const res = await api.post('/import/plan', form, { timeout: 300000 });
    for (const key of Object.keys(libraryNames)) delete libraryNames[key];
    res.data.libraries.forEach((lib, i) => { libraryNames[lib.key] = lib.name || defaultName(i); });
    preview.value = res.data;
    focusOn(previewBox);
  }).then(() => { if (!preview.value) focusOn(fileInput); });
}

const defaultName = (i) => t('features.importApps.libraryDefault', { n: i + 1 });

const confirmImport = () => run(async () => {
  // A name left empty is the one the field shows greyed out.
  const names = Object.fromEntries(preview.value.libraries.map((lib, i) => [lib.key, (libraryNames[lib.key] || '').trim() || defaultName(i)]));
  const res = await api.post(`/import/runs/${preview.value.runId}/apply`, { libraryNames: names }, { timeout: 300000 });
  done.value = res.data;
  focusOn(doneButton);
});

function reset() {
  preview.value = null;
  done.value = null;
  error.value = '';
  focusOn(fileInput);
}

function cancel() {
  const runId = preview.value?.runId;
  reset();
  if (runId) api.delete(`/import/runs/${runId}`).catch(() => {});
}
</script>
