<template>
  <SectionHeader :title="$t('admin.metadata.title')" :description="$t('admin.metadata.description')" />

  <div role="tablist" :aria-label="$t('admin.metadata.title')" class="flex flex-wrap items-center gap-1 bg-muted/60 p-0.5 rounded-lg border border-border self-start max-w-full" @keydown="onTabKey">
    <button
      v-for="entry in TABS"
      :id="`metadata-tab-${entry.id}`"
      :key="entry.id"
      type="button"
      role="tab"
      :aria-selected="String(tab === entry.id)"
      :aria-controls="`metadata-panel-${entry.id}`"
      :tabindex="tab === entry.id ? 0 : -1"
      class="h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition flex-shrink-0"
      :class="tab === entry.id ? 'bg-card text-foreground font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground'"
      @click="pickTab(entry.id)"
    >
      {{ $t(entry.label) }}
    </button>
  </div>

  <section v-if="tab === 'editor'" id="metadata-editor" role="tabpanel" aria-labelledby="metadata-tab-editor" class="scroll-mt-24 rounded-xl">
    <AdminMetadataManager ref="manager" :libraries="libraries" />
  </section>

  <div v-else-if="tab === 'sources'" id="metadata-panel-sources" role="tabpanel" aria-labelledby="metadata-tab-sources" class="flex flex-col gap-4">
    <SettingsCard id="metadata-providers" :title="$t('admin.metadata.providers.title')" :description="$t('admin.metadata.providers.description')">
      <template #actions><SaveStatus :status="providerSave.status.value" :message="providerSave.message.value" /></template>
      <div class="divide-y divide-border">
        <ToggleRow
          v-for="provider in PROVIDERS"
          :key="provider.id"
          :label="$t(`admin.metadata.providers.${provider.key}.label`)"
          :description="$t(`admin.metadata.providers.${provider.key}.desc`)"
          :badge="$t(`admin.metadata.providers.keys.${keyNeed(provider)}`)"
          :badge-class="keyNeed(provider) === 'missing' ? 'text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/10' : undefined"
          :model-value="providers[provider.id] !== false"
          @update:model-value="setProvider(provider.id, $event)"
        />
      </div>
    </SettingsCard>

    <SettingsCard id="metadata-tmdb-key" :title="$t('admin.metadata.tmdb.title')" :description="tmdbBuiltIn ? $t('admin.metadata.tmdb.descBuiltIn') : $t('admin.metadata.tmdb.descNeedsKey')">
      <template #actions>
        <StatusPill :on="tmdbConfigured">{{ sourceLabel }}</StatusPill>
      </template>
      <form @submit.prevent="saveTmdbKey" class="flex flex-col sm:flex-row gap-2">
        <label for="tmdb-key" class="sr-only">{{ $t('admin.metadata.tmdb.keyLabel') }}</label>
        <input
          id="tmdb-key"
          v-model="tmdbKeyInput"
          type="password"
          autocomplete="off"
          :placeholder="tmdbSource === 'custom' ? $t('admin.metadata.tmdb.placeholderReplace') : tmdbBuiltIn ? $t('admin.metadata.tmdb.placeholderOptional') : $t('admin.metadata.tmdb.placeholderToken')"
          class="field flex-1 min-w-0"
        />
        <button type="submit" :disabled="saving || !tmdbKeyInput" class="btn btn-primary">{{ saving ? $t('common.saving') : $t('admin.metadata.tmdb.saveKey') }}</button>
        <button v-if="tmdbSource === 'custom'" type="button" @click="clearTmdbKey" :disabled="saving" class="btn btn-ghost">{{ tmdbBuiltIn ? $t('admin.metadata.tmdb.useBuiltIn') : $t('common.remove') }}</button>
      </form>
      <p class="field-hint">
        <I18nT keypath="admin.metadata.tmdb.getOne">
          <template #link><a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">{{ $t('admin.metadata.tmdb.getOneLink') }}</a></template>
        </I18nT>
        <SaveStatus :status="save.status.value" :message="save.message.value" class="inline-flex ml-1" />
      </p>
      <p class="field-hint">{{ $t('admin.metadata.tmdb.attribution') }}</p>
    </SettingsCard>

    <ProviderKeyCard
      id="metadata-google-books-key"
      i18n-key="admin.metadata.googleBooks"
      endpoint="/settings/metadata-providers/google-books-key"
      :source="googleBooksSource"
      get-one-url="https://console.cloud.google.com/apis/library/books.googleapis.com"
      @saved="readGoogleBooksStatus"
    />

    <ProviderKeyCard
      id="metadata-comic-vine-key"
      i18n-key="admin.metadata.comicVine"
      endpoint="/settings/metadata-providers/comicvine-key"
      :source="comicVineSource"
      get-one-url="https://comicvine.gamespot.com/api/"
      @saved="readComicVineStatus"
    />

    <ProviderKeyCard
      id="metadata-mdblist-key"
      i18n-key="admin.metadata.mdblist"
      endpoint="/settings/metadata-providers/mdblist-key"
      :source="mdblistSource"
      get-one-url="https://mdblist.com/preferences/"
      @saved="readMdblistStatus"
    />
  </div>

  <div v-else id="metadata-panel-homeVideos" role="tabpanel" aria-labelledby="metadata-tab-homeVideos">
    <!-- Libraries with nothing to find online: their missing posters and details aren't
         flagged in the editor or in Health. -->
    <SettingsCard id="metadata-home-videos" :title="$t('admin.metadata.homeVideos.title')" :description="$t('admin.metadata.homeVideos.description')">
      <template #actions><SaveStatus :status="librarySave.status.value" :message="librarySave.message.value" /></template>
      <div class="divide-y divide-border" data-testid="home-video-libraries">
        <ToggleRow
          v-for="lib in libraries"
          :key="lib.id"
          :label="lib.name"
          :description="$t('admin.kids.items', { count: lib.item_count || 0, number: $n(lib.item_count || 0) })"
          :model-value="!!lib.ignore_missing_metadata"
          @update:model-value="setLibraryIgnored(lib, $event)"
        />
      </div>
    </SettingsCard>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../../api/client';
import { useDialogStore } from '../../stores/dialog';
import { useSaveStatus } from '../../composables/useSaveStatus';
import AdminMetadataManager from '../AdminMetadataManager.vue';
import SectionHeader from '../settings/SectionHeader.vue';
import SettingsCard from '../settings/SettingsCard.vue';
import SaveStatus from '../settings/SaveStatus.vue';
import ToggleRow from '../settings/ToggleRow.vue';
import StatusPill from '../settings/StatusPill.vue';
import ProviderKeyCard from './ProviderKeyCard.vue';
import I18nT from '../../i18n/I18nT.vue';
import { t } from '../../i18n';

defineProps({
  libraries: { type: Array, default: () => [] }
});
const dialog = useDialogStore();
const save = useSaveStatus();
const providerSave = useSaveStatus();
const librarySave = useSaveStatus();
const manager = ref(null);

// The editor comes first: it's what this section is opened for. "Find a setting" and #links
// name a card (settings/registry.js), so the tab holding it opens first.
const TABS = [
  { id: 'editor', label: 'find.cards.metadataEditor', cards: ['metadata-editor'] },
  { id: 'sources', label: 'admin.metadata.providers.title', cards: ['metadata-providers', 'metadata-tmdb-key', 'metadata-google-books-key', 'metadata-comic-vine-key', 'metadata-mdblist-key'] },
  { id: 'homeVideos', label: 'admin.metadata.homeVideos.title', cards: ['metadata-home-videos'] }
];
const route = useRoute();
const router = useRouter();
const tab = ref('editor');

watch(() => route.hash, (hash) => {
  const card = decodeURIComponent(String(hash || '').replace(/^#/, ''));
  const owner = TABS.find((entry) => entry.cards.includes(card));
  if (owner) tab.value = owner.id;
}, { immediate: true });

function pickTab(id) {
  tab.value = id;
  // A #card from an earlier search would otherwise not fire again for the same card.
  if (route.hash) router.replace({ query: route.query, hash: '' });
}

function onTabKey(event) {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const index = TABS.findIndex((entry) => entry.id === tab.value);
  const next = TABS[(index + step + TABS.length) % TABS.length].id;
  pickTab(next);
  nextTick(() => document.getElementById(`metadata-tab-${next}`)?.focus());
}

async function setLibraryIgnored(lib, on) {
  const before = lib.ignore_missing_metadata;
  lib.ignore_missing_metadata = on ? 1 : 0;
  const { ok } = await librarySave.run(() => api.patch(`/libraries/${lib.id}`, { ignoreMissingMetadata: on }));
  if (!ok) lib.ignore_missing_metadata = before;
  else manager.value?.fetchItems();
}

// The sources Plinthio asks, each of which an admin can switch off. `key` names its strings;
// `apiKey` says whether it needs one: never, optional, required, or built into release images.
const PROVIDERS = [
  { id: 'tmdb', key: 'tmdb', apiKey: 'builtin' },
  { id: 'tvmaze', key: 'tvmaze', apiKey: 'none' },
  { id: 'anilist', key: 'anilist', apiKey: 'none' },
  { id: 'mangadex', key: 'mangadex', apiKey: 'none' },
  { id: 'comicvine', key: 'comicvine', apiKey: 'required' },
  { id: 'open-library', key: 'openLibrary', apiKey: 'none' },
  { id: 'google-books', key: 'googleBooks', apiKey: 'optional' },
  { id: 'audible', key: 'audible', apiKey: 'none' },
  { id: 'mdblist', key: 'mdblist', apiKey: 'required' }
];

// What the badge says: "No key needed", "Optional key", "Key built in", "Key set", or
// "Needs a key" when one is required and missing.
function keyNeed(provider) {
  if (provider.apiKey === 'required') return (provider.id === 'mdblist' ? mdblistSource : comicVineSource).value ? 'set' : 'missing';
  if (provider.apiKey === 'builtin') return tmdbConfigured.value ? (tmdbSource.value === 'builtin' ? 'builtin' : 'set') : 'missing';
  if (provider.apiKey === 'optional') return googleBooksSource.value ? 'set' : 'optional';
  return 'none';
}
// { tmdb: true, … }; servers before the switches don't send it, and everything is on.
const providers = ref({});
// Switches flipped in quick succession: an older answer mustn't undo a newer switch.
let providerRequest = 0;

async function setProvider(provider, enabled) {
  const request = ++providerRequest;
  const before = providers.value[provider];
  providers.value = { ...providers.value, [provider]: enabled };
  const { ok, data } = await providerSave.run(() => api.put('/settings/metadata-providers/enabled', { provider, enabled }));
  if (!ok) providers.value = { ...providers.value, [provider]: before };
  else if (request === providerRequest) providers.value = data.data.providers || providers.value;
}

const tmdbConfigured = ref(false);
// "custom" (saved here), "environment" (TMDB_API_KEY), "builtin", or null. Servers before the
// built-in key don't send it.
const tmdbSource = ref(null);
const tmdbBuiltIn = ref(false);
const tmdbKeyInput = ref('');

const sourceLabel = computed(() => (['custom', 'environment', 'builtin'].includes(tmdbSource.value)
  ? t(`admin.metadata.tmdb.sources.${tmdbSource.value}`)
  : t(tmdbConfigured.value ? 'admin.metadata.tmdb.sources.set' : 'admin.metadata.tmdb.sources.notSet')));

// "custom" (saved here), "environment" (GOOGLE_BOOKS_API_KEY), or null for none — books
// then use Open Library and Google's shared keyless quota.
const googleBooksSource = ref(null);
// The same for Comic Vine (COMICVINE_API_KEY), which isn't asked at all without one.
const comicVineSource = ref(null);
// And for MDBList (MDBLIST_API_KEY), where the Rotten Tomatoes scores come from.
const mdblistSource = ref(null);

function readStatus(data) {
  tmdbConfigured.value = !!data.tmdbConfigured;
  tmdbSource.value = data.tmdbSource || null;
  tmdbBuiltIn.value = !!data.tmdbBuiltIn;
}

function readGoogleBooksStatus(data) {
  googleBooksSource.value = ['custom', 'environment'].includes(data.googleBooksSource) ? data.googleBooksSource : null;
}

function readComicVineStatus(data) {
  comicVineSource.value = ['custom', 'environment'].includes(data.comicVineSource) ? data.comicVineSource : null;
}

function readMdblistStatus(data) {
  mdblistSource.value = ['custom', 'environment'].includes(data.mdblistSource) ? data.mdblistSource : null;
}
const saving = ref(false);

onMounted(async () => {
  try {
    const res = await api.get('/settings/metadata-providers');
    readStatus(res.data);
    readGoogleBooksStatus(res.data);
    readComicVineStatus(res.data);
    readMdblistStatus(res.data);
    providers.value = res.data.providers || {};
  } catch (err) {
    console.warn('Could not load metadata providers:', err);
  }
});

async function putKey(apiKey) {
  saving.value = true;
  const { ok, data } = await save.run(() => api.put('/settings/metadata-providers/tmdb-key', { apiKey }));
  if (ok) {
    readStatus(data.data);
    tmdbKeyInput.value = '';
    // "…saved and verified" says more than "Saved".
    save.message.value = data.data.message || '';
  }
  saving.value = false;
}

const saveTmdbKey = () => putKey(tmdbKeyInput.value.trim());

async function clearTmdbKey() {
  // Going back to the built-in key loses nothing.
  if (tmdbBuiltIn.value) return putKey('');
  const confirmed = await dialog.confirm({
    title: t('admin.metadata.tmdb.removeTitle'),
    message: t('admin.metadata.tmdb.removeMessage'),
    confirmText: t('common.remove'),
    danger: true
  });
  if (confirmed) putKey('');
}
</script>
