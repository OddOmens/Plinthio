<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex sm:items-center sm:justify-center sm:p-4"
      @click.self="requestClose"
    >
      <div
        ref="panelEl"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="`${uid}-title`"
        tabindex="-1"
        class="relative w-full h-full sm:h-[min(88dvh,860px)] sm:max-w-4xl bg-card sm:border border-border sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden focus:outline-none pt-[env(safe-area-inset-top)] sm:pt-0"
      >
        <header class="flex items-center gap-3 px-4 sm:px-5 py-3 border-b border-border flex-shrink-0">
          <div class="w-10 h-[3.75rem] rounded-md overflow-hidden bg-muted border border-border/60 flex-shrink-0 flex items-center justify-center">
            <img v-if="thumbUrl" :src="thumbUrl" alt="" class="w-full h-full object-cover" referrerpolicy="no-referrer" />
            <ImageOff v-else class="w-4 h-4 text-muted-foreground" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{{ overline }}</p>
            <h2 :id="`${uid}-title`" class="text-sm sm:text-base font-semibold text-foreground truncate">{{ heading }}</h2>
            <p v-if="subheading" class="text-xs text-muted-foreground truncate">{{ subheading }}</p>
          </div>
          <button
            type="button"
            class="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition flex-shrink-0"
            :aria-label="$t('common.close')"
            @click="requestClose"
          >
            <X class="w-4 h-4" />
          </button>
        </header>

        <div class="flex-1 min-h-0 flex flex-col md:flex-row">
          <div
            role="tablist"
            :aria-label="$t('editor.sections')"
            class="flex md:flex-col gap-1 px-3 md:px-2 py-2 md:py-3 border-b md:border-b-0 md:border-r border-border overflow-x-auto no-scrollbar flex-shrink-0 md:w-48"
            @keydown="onTabKey"
          >
            <button
              v-for="entry in visibleTabs"
              :id="`${uid}-tab-${entry.id}`"
              :key="entry.id"
              role="tab"
              type="button"
              :aria-selected="String(tab === entry.id)"
              :aria-controls="`${uid}-panel-${entry.id}`"
              :tabindex="tab === entry.id ? 0 : -1"
              class="h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-2 whitespace-nowrap transition flex-shrink-0"
              :class="tab === entry.id ? 'bg-muted text-foreground font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'"
              @click="selectTab(entry.id)"
            >
              <component :is="entry.icon" class="w-3.5 h-3.5 flex-shrink-0" />
              <span>{{ $t(`editor.tabs.${entry.id}`) }}</span>
              <span v-if="tabError(entry)" class="w-1.5 h-1.5 rounded-full bg-destructive md:ml-auto" aria-hidden="true" />
              <span v-else-if="tabDirty(entry)" class="w-1.5 h-1.5 rounded-full bg-primary md:ml-auto" aria-hidden="true" :title="$t('editor.changed')" />
            </button>
          </div>

          <div ref="bodyEl" class="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <div v-if="loading" class="px-4 sm:px-6 pt-4 flex items-center gap-2 text-xs text-muted-foreground" role="status">
              <Loader2 class="w-3.5 h-3.5 animate-spin" /> {{ $t('editor.loading') }}
            </div>
            <div v-else-if="loadError" class="mx-4 sm:mx-6 mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs flex items-center justify-between gap-3" role="alert">
              <span class="text-foreground">{{ $t('editor.loadFailed') }} <span class="text-muted-foreground">{{ loadError }}</span></span>
              <button type="button" class="btn btn-secondary h-8 flex-shrink-0" @click="load()">{{ $t('common.retry') }}</button>
            </div>

            <fieldset :disabled="locked" class="min-w-0 px-4 sm:px-6 py-4 sm:py-5">
              <p v-if="many && !loading && !loadError" class="mb-4 text-xs text-muted-foreground rounded-lg bg-muted/50 px-3 py-2">{{ $t('editor.manyHint') }}</p>

              <section v-show="tab === 'details'" :id="`${uid}-panel-details`" role="tabpanel" :aria-labelledby="`${uid}-tab-details`" class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
                <EditorField v-if="shows('title')" v-slot="{ id }" :label="labels.title" :lock="lockState('title')" :dirty="isDirty('title')" :error="errors.title" wide @toggle-lock="toggleLock('title')">
                  <input :id="id" v-model="form.title" class="field h-10 text-sm" :placeholder="labels.title" autocomplete="off" />
                </EditorField>
                <EditorField v-if="shows('series')" v-slot="{ id }" :label="labels.series" :lock="lockState('series')" :dirty="isDirty('series')" :hint="seriesHint" :wide="!shows('volume')" @toggle-lock="toggleLock('series')">
                  <input :id="id" v-model="form.series" class="field" :placeholder="placeholder('series', $t('metadata.edit.seriesName'))" autocomplete="off" />
                </EditorField>
                <EditorField v-if="shows('volume')" v-slot="{ id }" :label="labels.volume" :lock="lockState('volume')" :dirty="isDirty('volume')" :error="errors.volume" @toggle-lock="toggleLock('volume')">
                  <input :id="id" v-model="form.volume" class="field" inputmode="decimal" :placeholder="$t('metadata.edit.seriesNumberExample')" autocomplete="off" />
                </EditorField>
                <EditorField v-if="shows('releaseDate')" v-slot="{ id }" :label="labels.releaseDate" :lock="lockState('releaseDate')" :dirty="isDirty('releaseDate')" :hint="hints.releaseDate" @toggle-lock="toggleLock('releaseDate')">
                  <input :id="id" v-model="form.releaseDate" class="field" :placeholder="placeholder('releaseDate', $t('metadata.edit.releaseDateExample'))" autocomplete="off" />
                </EditorField>
                <EditorField v-if="shows('status')" v-slot="{ id }" :label="labels.status" :lock="lockState('status')" :dirty="isDirty('status')" @toggle-lock="toggleLock('status')">
                  <input :id="id" v-model="form.status" class="field" :list="`${uid}-statuses`" :placeholder="placeholder('status', $t('editor.statusPlaceholder'))" autocomplete="off" />
                  <datalist :id="`${uid}-statuses`">
                    <option v-for="status in STATUSES" :key="status.value" :value="status.value" :label="$t(`editor.statuses.${status.key}`)" />
                  </datalist>
                </EditorField>
                <EditorField v-if="shows('ageRating')" v-slot="{ id }" :label="labels.ageRating" :lock="lockState('ageRating')" :dirty="isDirty('ageRating')" :hint="$t('editor.ageRatingHint')" @toggle-lock="toggleLock('ageRating')">
                  <select :id="id" v-model="form.ageRating" class="field">
                    <option value="">{{ baseline.mixed.ageRating ? $t('editor.mixedShort') : form.series ? $t('metadata.edit.sameAsSeries') : $t('metadata.edit.unrated') }}</option>
                    <option v-for="rating in AGE_RATINGS" :key="rating" :value="rating">{{ $t(`metadata.ageRatings.${rating.toLowerCase()}`) }}</option>
                  </select>
                </EditorField>
                <EditorField v-if="shows('language')" v-slot="{ id }" :label="labels.language" :lock="lockState('language')" :dirty="isDirty('language')" :error="errors.language" @toggle-lock="toggleLock('language')">
                  <LanguageSelect :id="id" v-model="form.language" :empty-label="baseline.mixed.language ? $t('editor.mixedShort') : ''" />
                </EditorField>
                <EditorField v-if="shows('publisher')" v-slot="{ id }" :label="labels.publisher" :lock="lockState('publisher')" :dirty="isDirty('publisher')" @toggle-lock="toggleLock('publisher')">
                  <input :id="id" v-model="form.publisher" class="field" :placeholder="placeholder('publisher', labels.publisher)" autocomplete="off" />
                </EditorField>
                <EditorField v-if="shows('isbn')" v-slot="{ id }" :label="labels.isbn" :lock="lockState('isbn')" :dirty="isDirty('isbn')" :error="errors.isbn" @toggle-lock="toggleLock('isbn')">
                  <input :id="id" v-model="form.isbn" class="field font-mono" inputmode="numeric" :placeholder="$t('metadata.edit.isbnExample')" autocomplete="off" />
                </EditorField>
              </section>

              <section v-show="tab === 'people'" :id="`${uid}-panel-people`" role="tabpanel" :aria-labelledby="`${uid}-tab-people`" class="flex flex-col gap-4">
                <EditorField v-slot="{ id }" :label="labels.author" :lock="lockState('author')" :dirty="isDirty('author')" :hint="$t('editor.people.commaHint')" @toggle-lock="toggleLock('author')">
                  <input :id="id" v-model="form.author" class="field" :placeholder="placeholder('author', video ? $t('metadata.fields.directors') : $t('metadata.edit.unknownAuthor'))" autocomplete="off" />
                </EditorField>
                <EditorField v-slot="{ id }" :label="labels.artists" :lock="lockState('artists')" :dirty="isDirty('artists')" :hint="$t('editor.people.chipHint')" @toggle-lock="toggleLock('artists')">
                  <ChipInput :id="id" v-model="form.artists" :placeholder="placeholder('artists', labels.artists)" />
                </EditorField>
              </section>

              <section v-show="tab === 'description'" :id="`${uid}-panel-description`" role="tabpanel" :aria-labelledby="`${uid}-tab-description`">
                <EditorField v-slot="{ id }" :label="labels.description" :lock="lockState('description')" :dirty="isDirty('description')" :hint="$t('editor.description.count', { count: form.description.length, number: $n(form.description.length) })" @toggle-lock="toggleLock('description')">
                  <textarea
                    :id="id"
                    v-model="form.description"
                    :placeholder="placeholder('description', $t('metadata.edit.descriptionPlaceholder'))"
                    rows="12"
                    class="field text-sm leading-relaxed min-h-[14rem] sm:min-h-[20rem] resize-y"
                  />
                </EditorField>
              </section>

              <section v-show="tab === 'tags'" :id="`${uid}-panel-tags`" role="tabpanel" :aria-labelledby="`${uid}-tab-tags`" class="flex flex-col gap-4">
                <EditorField v-slot="{ id }" :label="labels.genres" :lock="lockState('genres')" :dirty="isDirty('genres')" :hint="$t('editor.tags.hint')" @toggle-lock="toggleLock('genres')">
                  <ChipInput :id="id" v-model="form.genres" :suggestions="genreSuggestions" :placeholder="placeholder('genres', $t('editor.tags.addGenre'))" />
                </EditorField>
                <EditorField v-slot="{ id }" :label="labels.themes" :lock="lockState('themes')" :dirty="isDirty('themes')" @toggle-lock="toggleLock('themes')">
                  <ChipInput :id="id" v-model="form.themes" :placeholder="placeholder('themes', $t('editor.tags.addTheme'))" />
                </EditorField>
              </section>

              <section v-show="tab === 'artwork'" :id="`${uid}-panel-artwork`" role="tabpanel" :aria-labelledby="`${uid}-tab-artwork`">
                <ArtworkPanel
                  :current-url="posterUrl"
                  :artwork="artwork"
                  :lock="lockState('cover')"
                  :results="search.results.value"
                  :has-cover="search.hasCover"
                  :many="many"
                  :searchable="canIdentify"
                  :disabled="locked"
                  @file="setArtworkFile"
                  @url="setArtworkUrl"
                  @clear="clearArtwork"
                  @toggle-lock="toggleLock('cover')"
                  @cover-error="search.brokenCovers.add($event)"
                />
              </section>

              <section v-if="canIdentify" v-show="tab === 'identify'" :id="`${uid}-panel-identify`" role="tabpanel" :aria-labelledby="`${uid}-tab-identify`">
                <IdentifyPanel
                  :search="search"
                  :media-type="mediaType"
                  :fields="fields"
                  :labels="labels"
                  :form="form"
                  :mixed="baseline.mixed"
                  :lock-state="lockState"
                  :poster="{ current: posterUrl || null, missing: posterMissing }"
                  :unidentified="unidentified"
                  :episodes="many && (mediaType === 'show' || mediaType === 'anime')"
                  :disabled="locked"
                  @apply="applyMatch"
                />
              </section>
            </fieldset>
          </div>
        </div>

        <div v-if="conflict || reloadedAfterConflict || warnings.length || saveState === 'error'" class="px-4 sm:px-5 py-2.5 border-t border-border flex flex-col gap-2 flex-shrink-0">
          <div v-if="conflict" role="alert" class="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs flex items-center justify-between gap-3">
            <span class="text-foreground">{{ $t('editor.conflict.message') }}</span>
            <button type="button" class="btn btn-secondary h-8 flex-shrink-0" @click="reloadAfterConflict">
              <RefreshCw class="w-3.5 h-3.5" /> {{ $t('editor.conflict.reload') }}
            </button>
          </div>
          <p v-else-if="reloadedAfterConflict" role="status" class="text-xs text-muted-foreground">{{ $t('editor.conflict.reloaded') }}</p>
          <p v-for="warning in warnings" :key="warning" role="alert" class="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle class="w-3.5 h-3.5 mt-px flex-shrink-0" /> <span>{{ warning }}</span>
          </p>
          <p v-if="saveState === 'error'" role="alert" class="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-start gap-2">
            <AlertCircle class="w-3.5 h-3.5 mt-px flex-shrink-0" /> <span>{{ $t('editor.saveFailed') }} {{ saveError }}</span>
          </p>
        </div>

        <footer class="flex items-center gap-2 px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-border bg-card flex-shrink-0">
          <p class="flex-1 min-w-0 text-xs leading-snug flex items-center gap-1.5" role="status">
            <template v-if="saveState === 'saving'">
              <Loader2 class="w-3.5 h-3.5 animate-spin text-muted-foreground flex-shrink-0" />
              <span class="min-w-0 break-words text-muted-foreground">{{ $t('common.saving') }}</span>
            </template>
            <template v-else-if="saveState === 'saved' && !changeCount">
              <CheckCircle2 class="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
              <span class="min-w-0 break-words text-foreground font-medium">{{ $t('editor.saved') }}</span>
            </template>
            <span v-else-if="changeCount" class="min-w-0 break-words text-foreground font-medium">{{ $t('editor.changes', { count: changeCount }) }}</span>
            <span v-else class="min-w-0 break-words text-muted-foreground">{{ $t('editor.noChanges') }}</span>
          </p>
          <button type="button" class="btn btn-ghost" @click="requestClose">{{ changeCount ? $t('common.cancel') : $t('common.done') }}</button>
          <button type="button" class="btn btn-primary min-w-[5.5rem]" :disabled="!canSave" @click="save">
            <Loader2 v-if="saveState === 'saving'" class="w-3.5 h-3.5 animate-spin" />
            <Check v-else class="w-3.5 h-3.5" />
            {{ $t('common.save') }}
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, useId } from 'vue';
import {
  X, ImageOff, Loader2, Check, CheckCircle2, AlertTriangle, AlertCircle, RefreshCw,
  FileText, Users, AlignLeft, Tags, Image, Search
} from '@lucide/vue';
import api from '../../api/client';
import { useDialogStore } from '../../stores/dialog';
import { t } from '../../i18n';
import { coverUrl } from '../../utils/cover';
import { isVideo, vocabFor, entryLabel } from '../../utils/mediaVocab';
import { useMetadataEditor, TABS, AGE_RATINGS, toFormValue } from '../../composables/useMetadataEditor';
import { useMetadataSearch } from '../../composables/useMetadataSearch';
import EditorField from './EditorField.vue';
import ChipInput from './ChipInput.vue';
import LanguageSelect from './LanguageSelect.vue';
import ArtworkPanel from './ArtworkPanel.vue';
import IdentifyPanel from './IdentifyPanel.vue';

// The metadata editor: one title, a whole series, or titles picked in Admin. Hosts mount it
// to open it (see MetadataSearchModal.vue), so every opening starts from freshly loaded values.
const props = defineProps({
  item: { type: Object, default: null },
  applyToIds: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'applied']);

const uid = useId();
const dialog = useDialogStore();
const editor = useMetadataEditor(props);
const {
  many, seriesMode, seriesName, loading, loadError, rows, baseline, form, artwork, saveState,
  saveError, warnings, conflict, reloadedAfterConflict, mediaType, fields, changeCount, errors,
  hints, isDirty, lockState, toggleLock, setArtworkFile, setArtworkUrl, clearArtwork,
  reloadAfterConflict, load
} = editor;
const canSave = editor.canSave;

const search = useMetadataSearch(() => ({ mediaType: mediaType.value, language: baseline.values.language }));

// Values typed while saving or before loading could be overwritten by what arrives.
const locked = computed(() => loading.value || !!loadError.value || saveState.value === 'saving');

const STATUSES = [
  { value: 'Ongoing', key: 'ongoing' },
  { value: 'Completed', key: 'completed' },
  { value: 'Hiatus', key: 'hiatus' },
  { value: 'Cancelled', key: 'cancelled' },
  { value: 'Ended', key: 'ended' },
  { value: 'Returning Series', key: 'returning' }
];
const TAB_ICONS = { details: FileText, people: Users, description: AlignLeft, tags: Tags, artwork: Image, identify: Search };

const video = computed(() => isVideo(mediaType.value));
const shownFields = computed(() => new Set(fields.value));
const shows = (name) => shownFields.value.has(name);
// A search needs one media type. Titles picked together in Admin aren't one work, so one
// match (and its episode sync) mustn't be written over all of them.
const canIdentify = computed(() => !!mediaType.value && (!many.value || seriesMode.value));
const visibleTabs = computed(() => TABS
  .filter((entry) => (entry.id === 'identify' ? canIdentify.value : entry.id === 'artwork' || entry.fields.some(shows)))
  .map((entry) => ({ ...entry, icon: TAB_ICONS[entry.id] })));

const labels = computed(() => ({
  title: t('metadata.fields.title'),
  series: t('metadata.fields.series'),
  volume: t('metadata.fields.seriesNumber'),
  releaseDate: t('metadata.fields.releaseDate'),
  status: t('metadata.fields.status'),
  ageRating: t('metadata.fields.ageRating'),
  language: t('metadata.fields.language'),
  publisher: t('metadata.fields.publisher'),
  isbn: t('metadata.fields.isbn'),
  author: video.value ? t('metadata.fields.directors') : t('metadata.fields.authors'),
  artists: video.value ? t('metadata.fields.castActors') : mediaType.value === 'audiobook' ? t('metadata.fields.narrators') : t('metadata.fields.artists'),
  description: t('metadata.fields.description'),
  genres: t('metadata.fields.genres'),
  themes: t('metadata.fields.themes'),
  cover: t('metadata.fields.cover')
}));

function placeholder(name, fallback) {
  return baseline.mixed[name] ? t('editor.mixed') : fallback;
}

const seriesHint = computed(() => (seriesMode.value && isDirty('series') ? t('editor.renameHint') : ''));

const first = computed(() => rows.value[0] || props.item || null);
const posterRow = computed(() => rows.value.find((row) => row.cover_path && row.cover_source !== 'frame') || rows.value.find((row) => row.cover_path) || null);
const posterUrl = computed(() => (posterRow.value ? coverUrl(posterRow.value, { width: 480 }) : ''));
const posterMissing = computed(() => !posterRow.value || posterRow.value.cover_source === 'frame');
const thumbUrl = computed(() => artwork.value?.preview || (posterRow.value ? coverUrl(posterRow.value, { width: 160 }) : ''));
const unidentified = computed(() => !baseline.values.description && !baseline.mixed.description);

const countLabel = computed(() => {
  const count = many.value ? (rows.value.length || props.applyToIds.length) : 1;
  return mediaType.value ? t('editor.editingMany', { things: vocabFor(mediaType.value).count(count) }) : t('editor.editingTitles', { count });
});
const overline = computed(() => (many.value ? countLabel.value : t('editor.title')));
const heading = computed(() => {
  if (seriesMode.value) return seriesName.value || props.item?.series || '';
  if (many.value) return countLabel.value;
  return first.value?.title || '';
});
const subheading = computed(() => {
  if (many.value) return seriesMode.value ? t('editor.title') : '';
  const row = first.value;
  if (!row) return '';
  const parts = [row.media_type ? vocabFor(row.media_type).typeSingular : ''];
  if (row.series) parts.push(row.volume != null ? `${row.series} · ${entryLabel(row)}` : row.series);
  return parts.filter(Boolean).join(' · ');
});

const tab = ref('details');
function selectTab(id) {
  tab.value = id;
  if (id === 'tags') loadGenres();
  bodyEl.value?.scrollTo({ top: 0 });
}
function onTabKey(event) {
  const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (!(event.key in keys)) return;
  event.preventDefault();
  const ids = visibleTabs.value.map((entry) => entry.id);
  const next = ids[(ids.indexOf(tab.value) + keys[event.key] + ids.length) % ids.length];
  selectTab(next);
  nextTick(() => document.getElementById(`${uid}-tab-${next}`)?.focus());
}
function tabDirty(entry) {
  return entry.fields.some((name) => (name === 'cover' ? !!artwork.value : shows(name) && isDirty(name)));
}
// Save stays disabled while a field is invalid; this shows which tab it's on.
function tabError(entry) {
  return entry.fields.some((name) => !!errors.value[name]);
}

const genreSuggestions = ref([]);
let genresLoaded = false;
async function loadGenres() {
  if (genresLoaded) return;
  genresLoaded = true;
  try {
    const res = await api.get('/items/genres', { params: { mediaType: mediaType.value || undefined } });
    genreSuggestions.value = (res.data.genres || []).map((genre) => genre.name);
  } catch {
    genresLoaded = false;
  }
}

function applyMatch({ values, cover, match }) {
  for (const [name, value] of Object.entries(values)) form[name] = toFormValue(name, value);
  if (cover) setArtworkUrl(cover.url, cover.from);
  editor.match.value = match;
}

async function save() {
  const result = await editor.save();
  if (result) emit('applied', result);
}

let closing = false;
async function requestClose() {
  if (closing) return;
  if (changeCount.value > 0) {
    closing = true;
    const discard = await dialog.confirm({
      title: t('editor.discard.title'),
      message: t('editor.discard.message', { count: changeCount.value }),
      confirmText: t('editor.discard.confirm'),
      cancelText: t('editor.discard.keep'),
      danger: true
    });
    closing = false;
    if (!discard) return;
  }
  emit('close');
}

const panelEl = ref(null);
const bodyEl = ref(null);
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapTab(event) {
  const root = panelEl.value;
  if (!root) return;
  const items = [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const active = document.activeElement;
  const firstEl = items[0];
  const lastEl = items[items.length - 1];
  if (!root.contains(active) || active === root) {
    event.preventDefault();
    (event.shiftKey ? lastEl : firstEl).focus();
  } else if (event.shiftKey && active === firstEl) {
    event.preventDefault();
    lastEl.focus();
  } else if (!event.shiftKey && active === lastEl) {
    event.preventDefault();
    firstEl.focus();
  }
}

function onKeydown(event) {
  // The confirm and alert dialogs sit above the editor and take their own keys.
  if (dialog.isOpen) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    requestClose();
  } else if (event.key === 'Tab') {
    trapTab(event);
  } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    // A name typed in a chip box is only added on blur; it belongs in this save.
    const active = document.activeElement;
    active?.blur?.();
    save();
    active?.focus?.();
  }
}

let returnFocus = null;
onMounted(async () => {
  returnFocus = document.activeElement;
  document.addEventListener('keydown', onKeydown);
  panelEl.value?.focus();
  search.reset(props.item, { many: many.value });
  if (await load()) {
    if (!props.item) search.reset(rows.value[0], { many: true });
    // A title with no synopsis probably never matched: start where that's fixed.
    if (!many.value && unidentified.value && canIdentify.value) tab.value = 'identify';
  }
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  clearArtwork();
  if (returnFocus?.isConnected) returnFocus.focus?.();
});
</script>
