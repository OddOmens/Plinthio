<template>
  <!-- Importing from another app, for the Settings card and the welcome steps (compact). The
       apps come from the server; each one's name, description and steps from its own locale
       file (<ns>.<id>.name, .desc, .intro, .steps.1…n), so a new app needs no change here. -->
  <div class="flex flex-col gap-3">
    <p v-if="loadError" class="text-xs text-destructive" role="alert">{{ loadError }}</p>

    <template v-if="sources.length">
      <div v-if="groups.length > 1" role="radiogroup" :aria-label="$t('features.importApps.group')" class="flex flex-wrap gap-1 p-0.5 rounded-lg bg-muted/60 border border-border self-start">
        <button
          v-for="g in groups"
          :key="g"
          type="button"
          role="radio"
          :aria-checked="group === g"
          :disabled="busy || !!preview"
          class="h-8 px-3 rounded-md text-[12px] whitespace-nowrap transition disabled:opacity-50"
          :class="group === g ? 'bg-card text-foreground font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground'"
          @click="pickGroup(g)"
        >{{ $t(`features.importApps.groups.${g}`) }}</button>
      </div>

      <OptionTiles :model-value="sourceId" :label="$t('features.importApps.source')" :options="sourceOptions" :disabled="busy || !!preview" :size="compact ? 'fit' : 'wide'" @update:model-value="pickSource" />

      <template v-if="!preview && current">
        <div v-if="current.input.length > 1" role="radiogroup" :aria-label="$t('features.importApps.inputLabel')" class="flex flex-wrap gap-1.5">
          <button
            v-for="i in current.input"
            :key="i"
            type="button"
            role="radio"
            :aria-checked="input === i"
            :disabled="busy"
            class="h-8 px-3 rounded-full border text-[12px] whitespace-nowrap transition"
            :class="input === i ? 'border-primary bg-primary/10 text-primary font-semibold' : 'border-border text-muted-foreground hover:text-foreground'"
            @click="input = i"
          >{{ $t(`features.importApps.inputs.${i}`) }}</button>
        </div>

        <component :is="compact ? 'details' : 'div'" :class="{ 'flex flex-col gap-1.5': !compact }">
          <component :is="compact ? 'summary' : 'p'" v-if="intro || compact" class="text-[12px] text-foreground" :class="{ 'cursor-pointer': compact }">{{ compact ? $t('features.importApps.howTo') : intro }}</component>
          <p v-if="compact && intro" class="text-[12px] text-foreground mt-1.5">{{ intro }}</p>
          <ul v-if="steps.length" class="list-disc pl-5 flex flex-col gap-1 text-[12px] text-muted-foreground leading-relaxed" :class="{ 'mt-1.5': compact }">
            <li v-for="(step, i) in steps" :key="i">{{ step }}</li>
          </ul>
        </component>

        <div v-if="input === 'files'" class="flex flex-wrap items-center gap-3">
          <label class="btn btn-primary cursor-pointer whitespace-nowrap focus-within:ring-2 focus-within:ring-ring" :class="{ 'opacity-50 pointer-events-none': busy }">
            <Upload class="w-3.5 h-3.5" /> {{ $t('features.importApps.chooseFiles') }}
            <input ref="fileInput" type="file" multiple :accept="current.accept.join(',')" class="sr-only" :disabled="busy" @change="pickFiles" />
          </label>
          <p class="field-hint" role="status">{{ busy ? $t('features.importApps.working') : filesHint }}</p>
        </div>

        <form v-else class="flex flex-col gap-3" @submit.prevent="readRemote">
          <template v-if="input === 'server'">
            <div>
              <label :for="`${uid}-url`" class="field-label">{{ $t('features.importApps.serverUrl') }}</label>
              <input :id="`${uid}-url`" ref="firstField" v-model="form.url" type="url" inputmode="url" autocomplete="off" spellcheck="false" class="field" :placeholder="copy('urlPlaceholder') || 'https://'" :disabled="busy" />
            </div>
            <div v-if="current.auth.length > 1" role="radiogroup" :aria-label="$t('features.importApps.signInWith')" class="flex flex-wrap gap-1.5">
              <button
                v-for="a in current.auth"
                :key="a"
                type="button"
                role="radio"
                :aria-checked="auth === a"
                :disabled="busy"
                class="h-8 px-3 rounded-full border text-[12px] whitespace-nowrap transition"
                :class="auth === a ? 'border-primary bg-primary/10 text-primary font-semibold' : 'border-border text-muted-foreground hover:text-foreground'"
                @click="auth = a"
              >{{ $t(`features.importApps.auth.${a}`) }}</button>
            </div>
            <div v-if="auth === 'apiKey'">
              <label :for="`${uid}-key`" class="field-label">{{ copy('keyLabel') || $t('features.importApps.apiKey') }}</label>
              <input :id="`${uid}-key`" v-model="form.apiKey" type="password" autocomplete="off" class="field" :disabled="busy" />
            </div>
            <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label :for="`${uid}-user`" class="field-label">{{ $t('common.username') }}</label>
                <input :id="`${uid}-user`" v-model="form.username" type="text" autocomplete="off" spellcheck="false" class="field" :disabled="busy" />
              </div>
              <div>
                <label :for="`${uid}-password`" class="field-label">{{ $t('common.password') }}</label>
                <input :id="`${uid}-password`" v-model="form.password" type="password" autocomplete="off" class="field" :disabled="busy" />
              </div>
            </div>
          </template>
          <div v-else>
            <label :for="`${uid}-account`" class="field-label">{{ $t('features.importApps.account') }}</label>
            <input :id="`${uid}-account`" ref="firstField" v-model="form.account" type="text" autocomplete="off" spellcheck="false" class="field" :disabled="busy" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <button type="submit" class="btn btn-primary whitespace-nowrap" :disabled="busy || !canRead">{{ $t('features.importApps.preview') }}</button>
            <p class="field-hint" role="status">{{ busy ? $t('features.importApps.working') : (input === 'server' ? $t('features.importApps.keyHint') : '') }}</p>
          </div>
        </form>
        <p v-if="copy('hint')" class="field-hint">{{ copy('hint') }}</p>
      </template>

      <div v-if="preview" ref="previewBox" tabindex="-1" class="rounded-lg bg-muted/40 p-3 flex flex-col gap-3 outline-none" data-testid="import-preview">
        <ul class="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
          <li v-for="f in preview.files" :key="f.name" class="break-all">{{ $t('features.importApps.fileLine', { file: f.name, kind: fileKind(f.kind) }) }}</li>
        </ul>

        <p v-for="w in warnings" :key="w.key" class="text-[12px] text-amber-600 dark:text-amber-400">{{ w.text }}</p>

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
            <input v-model="libraryNames[lib.key]" class="field" maxlength="200" :placeholder="defaultName(i)" />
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
    </template>
    <p v-if="error" class="text-xs text-destructive" role="alert">{{ error }}</p>
  </div>
</template>

<script setup>
import { ref, reactive, computed, nextTick, onMounted, useId } from 'vue';
import { Upload, BookOpenText, Server, ListChecks, Clapperboard } from '@lucide/vue';
import api from '../../../api/client';
import { t, te, n } from '../../../i18n';
import I18nT from '../../../i18n/I18nT.vue';
import { errorText } from '../../features/ui';
import OptionTiles from '../../OptionTiles.vue';

const props = defineProps({
  // The welcome steps: tiles without descriptions, and the steps folded away.
  compact: { type: Boolean, default: false }
});
const emit = defineEmits(['imported']);

const GROUP_ICONS = { reading: BookOpenText, servers: Server, trackers: ListChecks, video: Clapperboard };
const uid = useId();

const sources = ref([]);
const loadError = ref('');
const group = ref(null);
const sourceId = ref(null);
const input = ref('files');
const auth = ref('apiKey');
const form = reactive({ url: '', apiKey: '', username: '', password: '', account: '' });

const groups = computed(() => [...new Set(sources.value.map((s) => s.group))]);
const current = computed(() => sources.value.find((s) => s.id === sourceId.value) || null);
const sourceOptions = computed(() => sources.value.filter((s) => s.group === group.value).map((s) => ({
  id: s.id,
  icon: GROUP_ICONS[s.group],
  label: t(`${s.ns}.${s.id}.name`),
  desc: props.compact ? '' : t(`${s.ns}.${s.id}.desc`)
})));

// The chosen app's own copy, or '' when it has none of that name.
function copy(key, params) {
  const s = current.value;
  const full = s && `${s.ns}.${s.id}.${key}`;
  return full && te(full) ? t(full, params) : '';
}
// Steps for one way in (serverSteps.1…) win over the app's general ones (steps.1…).
const stepsKey = computed(() => (copy(`${input.value}Steps.1`) ? `${input.value}Steps` : 'steps'));
const steps = computed(() => {
  const out = [];
  for (let i = 1; copy(`${stepsKey.value}.${i}`); i++) out.push(copy(`${stepsKey.value}.${i}`));
  return out;
});
const intro = computed(() => copy(`${input.value}Intro`) || copy('intro'));
const filesHint = computed(() => {
  const s = current.value;
  const size = n(Math.round(s.maxFileBytes / (1024 * 1024)), { style: 'unit', unit: 'megabyte' });
  return t('features.importApps.filesLimit', { count: s.maxFiles, size });
});
const canRead = computed(() => {
  if (input.value === 'username') return !!form.account.trim();
  if (!form.url.trim()) return false;
  return auth.value === 'apiKey' ? !!form.apiKey.trim() : !!(form.username.trim() && form.password);
});

function pickSource(id) {
  sourceId.value = id;
  const s = current.value;
  input.value = s.input[0];
  auth.value = s.auth[0] || 'apiKey';
}
function pickGroup(g) {
  group.value = g;
  pickSource(sources.value.find((s) => s.group === g).id);
}

onMounted(async () => {
  try {
    sources.value = (await api.get('/import/sources')).data.sources;
    if (sources.value.length) pickGroup(sources.value[0].group);
  } catch (err) {
    loadError.value = errorText(err);
  }
});

const busy = ref(false);
const error = ref('');
const preview = ref(null);
const done = ref(null);
const libraryNames = reactive({});
const fileInput = ref(null);
const firstField = ref(null);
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

// Each app words its own warnings; one it has no words for isn't shown.
const warnings = computed(() => (preview.value?.warnings || [])
  .map((w) => ({ key: `${w.code}:${w.file}`, text: copy(`warnings.${w.code}`, { file: w.file }) }))
  .filter((w) => w.text));
const fileKind = (kind) => copy(`fileKinds.${kind}`) || t(`features.importApps.fileKinds.${kind}`);

function unmatchedLine(u) {
  let line = u.title;
  if (u.author) line = t('features.importApps.titleBy', { title: u.title, author: u.author });
  else if (u.year) line = t('features.importApps.titleYear', { title: u.title, year: u.year });
  return u.reason === 'noMatch' ? line : t('features.importApps.withReason', { text: line, reason: t(`features.importApps.reasons.${u.reason}`) });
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

function showPreview(data) {
  for (const key of Object.keys(libraryNames)) delete libraryNames[key];
  data.libraries.forEach((lib, i) => { libraryNames[lib.key] = lib.name || defaultName(i); });
  preview.value = data;
  focusOn(previewBox);
}

// Placing highlights means reading each book, and a server import many pages: both can take
// a while on a big library.
const LONG = 300000;

function pickFiles(event) {
  const picked = [...(event.target.files || [])];
  event.target.value = '';
  if (!picked.length) return;
  // The file input is disabled while working, which drops its focus: give it back on an error.
  run(async () => {
    const body = new FormData();
    body.append('source', sourceId.value);
    for (const f of picked) body.append('files', f);
    showPreview((await api.post('/import/plan', body, { timeout: LONG })).data);
  }).then(() => { if (!preview.value) focusOn(fileInput); });
}

function readRemote() {
  if (!canRead.value) return;
  run(async () => {
    const body = { source: sourceId.value };
    if (input.value === 'username') body.username = form.account.trim();
    else {
      body.server = { url: form.url.trim() };
      if (auth.value === 'apiKey') body.server.apiKey = form.apiKey.trim();
      else Object.assign(body.server, { username: form.username.trim(), password: form.password });
    }
    showPreview((await api.post('/import/plan', body, { timeout: LONG })).data);
    // Used for this preview only: nothing typed stays around in the page either.
    form.apiKey = '';
    form.password = '';
  }).then(() => { if (!preview.value) focusOn(firstField); });
}

const defaultName = (i) => t('features.importApps.libraryDefault', { n: i + 1 });

const confirmImport = () => run(async () => {
  // A name left empty is the one the field shows greyed out.
  const names = Object.fromEntries(preview.value.libraries.map((lib, i) => [lib.key, (libraryNames[lib.key] || '').trim() || defaultName(i)]));
  const res = await api.post(`/import/runs/${preview.value.runId}/apply`, { libraryNames: names }, { timeout: LONG });
  done.value = res.data;
  emit('imported');
  focusOn(doneButton);
});

function reset() {
  preview.value = null;
  done.value = null;
  error.value = '';
  focusOn(input.value === 'files' ? fileInput : firstField);
}

function cancel() {
  const runId = preview.value?.runId;
  reset();
  if (runId) api.delete(`/import/runs/${runId}`).catch(() => {});
}
</script>
