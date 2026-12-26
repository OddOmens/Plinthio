<template>
  <SectionHeader :title="$t('admin.features.title')" :description="$t('admin.features.description')" />

  <SettingsCard id="features-shelf-views" :title="$t('admin.features.shelfViews.title')" :description="$t('admin.features.shelfViews.desc')">
    <template #actions><SaveStatus :status="filterSave.status.value" :message="filterSave.message.value" /></template>
    <div class="divide-y divide-border">
      <ToggleRow
        v-for="mode in folderModes"
        :key="mode.id"
        :label="mode.label"
        :description="mode.desc"
        :model-value="allowedFilters.includes(mode.id)"
        @update:model-value="setFolderMode(mode.id, $event)"
      />
    </div>
  </SettingsCard>

  <SettingsCard id="features-ratings" :title="$t('admin.features.ratings.title')" :description="$t('admin.features.ratings.desc')">
    <template #actions><SaveStatus :status="ratingsSetting.status.value" :message="ratingsSetting.message.value" /></template>
    <div class="divide-y divide-border">
      <ToggleRow
        v-for="opt in ratingOptions"
        :key="opt.id"
        :label="opt.label"
        :description="opt.desc"
        :model-value="store.ratings?.[opt.id] !== false"
        @update:model-value="ratingsSetting.set({ ratings: { [opt.id]: $event } })"
      />
    </div>
  </SettingsCard>

  <SettingsCard id="features-movies" :title="$t('admin.features.movies.title')">
    <template #actions><SaveStatus :status="moviesSetting.status.value" :message="moviesSetting.message.value" /></template>
    <div class="divide-y divide-border">
      <ToggleRow
        :label="$t('admin.features.movies.missingFilms.label')"
        :description="$t('admin.features.movies.missingFilms.desc')"
        :model-value="store.showMissingFilms"
        @update:model-value="moviesSetting.set({ showMissingFilms: $event })"
      />
      <ToggleRow
        :label="$t('admin.features.movies.watchParties.label')"
        :description="$t('admin.features.movies.watchParties.desc')"
        :model-value="store.partyModeEnabled"
        @update:model-value="moviesSetting.set({ partyModeEnabled: $event })"
      />
    </div>
  </SettingsCard>

  <!-- Plinthio's own collections (Christmas, Halloween…): on Home in season, and under Collections. -->
  <SettingsCard id="features-featured" :title="$t('admin.features.featured.title')" :description="$t('admin.features.featured.desc')">
    <template #actions><SaveStatus :status="featuredSave.status.value" :message="featuredSave.message.value" /></template>
    <div class="divide-y divide-border">
      <ToggleRow
        :label="$t('admin.features.featured.enabled.label')"
        :description="$t('admin.features.featured.enabled.desc')"
        :model-value="featured.enabled"
        @update:model-value="saveFeatured({ enabled: $event })"
      />
      <template v-if="featured.enabled">
        <ToggleRow
          :label="$t('admin.features.featured.suggestions.label')"
          :description="$t('admin.features.featured.suggestions.desc')"
          :model-value="featured.suggestions"
          @update:model-value="saveFeatured({ suggestions: $event })"
        />
        <ToggleRow
          v-for="c in featuredCollections"
          :key="c.id"
          :label="$t(`featured.names.${c.id}`)"
          :description="featuredSeason(c)"
          :model-value="!featured.off.includes(c.id)"
          @update:model-value="setFeaturedCollection(c.id, $event)"
        />
      </template>
    </div>
  </SettingsCard>

  <!-- Who skips the review queue. A request is also marked as added by a scan that finds it. -->
  <SettingsCard id="features-requests" :title="$t('admin.features.requests.title')">
    <template #actions><SaveStatus :status="autoAcceptSave.status.value" :message="autoAcceptSave.message.value" /></template>
    <h4 class="text-xs font-semibold text-foreground">{{ $t('admin.features.requests.autoAccept.label') }}</h4>
    <p class="text-[12px] text-muted-foreground mt-0.5 mb-3">{{ $t('admin.features.requests.autoAccept.desc') }}</p>
    <OptionTiles
      :label="$t('admin.features.requests.autoAccept.label')"
      :options="autoAcceptOptions"
      :model-value="autoAccept"
      @update:model-value="setAutoAccept"
      size="wide"
    />
    <p class="field-hint mt-3">{{ $t('admin.features.requests.autoAccept.hint') }}</p>
  </SettingsCard>

  <!-- Passing accepted requests on to a Seerr server. Its key is write-only. -->
  <SettingsCard id="features-seerr" :title="$t('admin.features.requests.seerrTitle')" :description="$t('admin.features.requests.desc')">
    <template #actions>
      <StatusPill :on="seerr.enabled">
        {{ seerr.enabled ? $t('admin.features.requests.badge.on') : (seerr.hasKey ? $t('admin.features.requests.badge.off') : $t('admin.features.requests.badge.notSet')) }}
      </StatusPill>
    </template>
    <form @submit.prevent="saveSeerr()" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label for="seerr-url" class="field-label">{{ $t('admin.features.requests.address') }}</label>
        <input id="seerr-url" v-model="seerrUrl" type="url" inputmode="url" autocomplete="off" placeholder="http://seerr:5055" class="field" />
      </div>
      <div>
        <label for="seerr-key" class="field-label">{{ $t('admin.features.requests.apiKey') }}</label>
        <input
          id="seerr-key"
          v-model="seerrKey"
          type="password"
          autocomplete="off"
          :placeholder="seerr.hasKey ? $t('admin.features.requests.apiKeySaved') : ''"
          class="field"
        />
      </div>
      <div class="sm:col-span-2 flex flex-wrap items-center gap-2">
        <button type="submit" :disabled="seerrBusy || !seerrUrl.trim() || (!seerrKey && !seerr.hasKey)" class="btn btn-primary">
          {{ seerrBusy ? $t('admin.features.requests.checking') : $t('admin.features.requests.save') }}
        </button>
        <button v-if="seerr.url" type="button" @click="removeSeerr" :disabled="seerrBusy" class="btn btn-ghost">{{ $t('common.remove') }}</button>
        <SaveStatus :status="seerrSave.status.value" :message="seerrSave.message.value" />
      </div>
    </form>
    <div v-if="seerr.url" class="mt-3 pt-3 border-t border-border">
      <ToggleRow
        :label="$t('admin.features.requests.send.label')"
        :description="$t('admin.features.requests.send.desc')"
        :model-value="seerr.enabled"
        :disabled="seerrBusy"
        @update:model-value="saveSeerr($event)"
      />
    </div>
    <p class="field-hint mt-3">{{ $t('admin.features.requests.hint') }}</p>
  </SettingsCard>

  <!-- Local servers anyone may import from (Settings → Import from another app). Admins can
       import from any server already. -->
  <SettingsCard id="features-import-servers" :title="$t('admin.features.importServers.title')" :description="$t('admin.features.importServers.desc')">
    <form class="flex flex-col gap-2" @submit.prevent="saveImportServers">
      <label for="import-servers" class="field-label">{{ $t('admin.features.importServers.label') }}</label>
      <textarea id="import-servers" v-model="importServers" rows="3" spellcheck="false" autocomplete="off" class="field font-mono text-[12px]" placeholder="jellyfin.lan&#10;192.168.1.20"></textarea>
      <p class="field-hint">{{ $t('admin.features.importServers.hint') }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <button type="submit" class="btn btn-primary whitespace-nowrap" :disabled="importServersSave.status.value === 'saving'">{{ $t('common.save') }}</button>
        <SaveStatus :status="importServersSave.status.value" :message="importServersSave.message.value" />
      </div>
    </form>
  </SettingsCard>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../../api/client';
import { useCustomizationStore } from '../../stores/customization';
import { useServerSetting } from '../../composables/useServerSetting';
import { useSaveStatus } from '../../composables/useSaveStatus';
import SectionHeader from '../settings/SectionHeader.vue';
import SettingsCard from '../settings/SettingsCard.vue';
import ToggleRow from '../settings/ToggleRow.vue';
import SaveStatus from '../settings/SaveStatus.vue';
import StatusPill from '../settings/StatusPill.vue';
import OptionTiles from '../OptionTiles.vue';
import { t, te, d } from '../../i18n';

const store = useCustomizationStore();
const ratingsSetting = useServerSetting();
const moviesSetting = useServerSetting();
const filterSave = useSaveStatus();

// Collections from Plinthio: the feature, suggestions, and each collection.
const featured = ref({ enabled: true, suggestions: true, off: [] });
const featuredCollections = ref([]);
const featuredSave = useSaveStatus();
let featuredRequest = 0;
async function saveFeatured(patch) {
  const request = ++featuredRequest;
  const before = featured.value;
  featured.value = { ...before, ...patch };
  const result = await featuredSave.run(() => api.put('/featured/settings', patch));
  if (request !== featuredRequest) return;
  if (result.ok) featured.value = result.data.data.settings;
  else featured.value = before;
}
function setFeaturedCollection(id, on) {
  const off = on ? featured.value.off.filter((x) => x !== id) : [...new Set([...featured.value.off, id])];
  saveFeatured({ off });
}
const monthDay = ([m, day]) => d(new Date(2000, m - 1, day), { month: 'long', day: 'numeric' });
function featuredSeason(c) {
  const count = t('admin.features.featured.titleCount', { count: c.titleCount });
  const when = c.season
    ? t('admin.features.featured.season', { from: monthDay(c.season.from), to: monthDay(c.season.to) })
    : t('admin.features.featured.allYear');
  return `${when} · ${count}`;
}

// Whose requests are accepted as they're made: 'off' | 'staff' | 'all'.
const autoAccept = ref('off');
const autoAcceptSave = useSaveStatus();
const autoAcceptOptions = computed(() => ['off', 'staff', 'all'].map((id) => ({
  id,
  label: t(`admin.features.requests.autoAccept.${id}.label`),
  desc: t(`admin.features.requests.autoAccept.${id}.desc`)
})));

async function setAutoAccept(mode) {
  const before = autoAccept.value;
  autoAccept.value = mode;
  const result = await autoAcceptSave.run(() => api.put('/settings/requests', { autoAccept: mode }));
  // The newest choice stands; an older save that failed only undoes itself.
  if (!result.ok && autoAccept.value === mode) autoAccept.value = before;
}

// Seerr: the server checks the address and key before saving, and never sends the key back.
const seerr = ref({ url: '', hasKey: false, enabled: false });
const seerrUrl = ref('');
const seerrKey = ref('');
const seerrBusy = ref(false);
const seerrSave = useSaveStatus();

function seerrFailed(result) {
  const reason = result.error?.response?.data?.reason;
  const detail = result.error?.response?.data?.detail;
  if (reason && te(`admin.features.requests.errors.${reason}`)) {
    seerrSave.message.value = t(`admin.features.requests.errors.${reason}`) + (detail ? ` (${detail})` : '');
  }
}

// `enabled` given: the switch. Left out: the form, which keeps the switch as it is (on for a first save).
async function saveSeerr(enabled) {
  seerrBusy.value = true;
  const body = { url: seerrUrl.value.trim() || seerr.value.url, enabled: enabled ?? (seerr.value.url ? seerr.value.enabled : true) };
  if (seerrKey.value.trim()) body.apiKey = seerrKey.value.trim();
  const result = await seerrSave.run(() => api.put('/settings/seerr', body));
  if (result.ok) {
    const { version, ...status } = result.data.data;
    seerr.value = status;
    seerrUrl.value = status.url;
    seerrKey.value = '';
    if (status.enabled) seerrSave.message.value = version ? t('admin.features.requests.connectedVersion', { version }) : t('admin.features.requests.connected');
  } else {
    seerrFailed(result);
  }
  seerrBusy.value = false;
}

async function removeSeerr() {
  seerrBusy.value = true;
  const result = await seerrSave.run(() => api.put('/settings/seerr', { url: '' }));
  if (result.ok) {
    seerr.value = result.data.data;
    seerrUrl.value = '';
    seerrKey.value = '';
  }
  seerrBusy.value = false;
}

// One host per line; the server keeps just the host of anything pasted as a whole address.
const importServers = ref('');
const importServersSave = useSaveStatus();
async function saveImportServers() {
  const hosts = importServers.value.split(/[\n,]+/).map((h) => h.trim()).filter(Boolean);
  const result = await importServersSave.run(() => api.put('/settings/import-servers', { hosts }));
  if (result.ok) importServers.value = result.data.data.hosts.join('\n');
}

const folderModes = computed(() => [
  { id: 'disk_folder', label: t('admin.features.folderModes.diskFolder.label'), desc: t('admin.features.folderModes.diskFolder.desc') },
  { id: 'custom_folder', label: t('admin.features.folderModes.customFolder.label'), desc: t('admin.features.folderModes.customFolder.desc') }
]);
const allowedFilters = ref(['series', 'creator', 'disk_folder', 'custom_folder']);
// Each save sends the whole list, so only the newest one's answer (or failure) counts.
let filterRequest = 0;

async function setFolderMode(id, on) {
  const request = ++filterRequest;
  const before = allowedFilters.value;
  allowedFilters.value = on ? [...new Set([...before, id])] : before.filter((m) => m !== id);
  const { ok, data } = await filterSave.run(() => api.patch('/settings/filters', { allowedGroupingModes: allowedFilters.value }));
  if (request !== filterRequest) return;
  if (ok) allowedFilters.value = data.data.allowedGroupingModes || allowedFilters.value;
  else allowedFilters.value = before;
}

const ratingOptions = computed(() => [
  { id: 'showPersonal', label: t('admin.features.ratings.personal.label'), desc: t('admin.features.ratings.personal.desc') },
  {
    id: 'showCommunity',
    label: t('admin.features.ratings.community.label', { name: store.serverName || 'Plinthio' }),
    desc: t('admin.features.ratings.community.desc')
  },
  { id: 'showExternal', label: t('admin.features.ratings.external.label'), desc: t('admin.features.ratings.external.desc') }
]);

onMounted(async () => {
  try {
    const res = await api.get('/settings/filters');
    if (res.data.allowedGroupingModes) allowedFilters.value = res.data.allowedGroupingModes;
  } catch (err) {
    console.warn('Could not load shelf views:', err);
  }
  try {
    autoAccept.value = (await api.get('/settings/requests')).data.autoAccept || 'off';
  } catch (err) {
    console.warn('Could not load how requests are accepted:', err);
  }
  try {
    importServers.value = (await api.get('/settings/import-servers')).data.hosts.join('\n');
  } catch (err) {
    console.warn('Could not load the servers people may import from:', err);
  }
  try {
    const res = await api.get('/featured/settings');
    featured.value = res.data.settings;
    featuredCollections.value = res.data.collections || [];
  } catch (err) {
    console.warn('Could not load the collections from Plinthio:', err);
  }
  try {
    seerr.value = (await api.get('/settings/seerr')).data;
    seerrUrl.value = seerr.value.url;
  } catch (err) {
    console.warn('Could not load the Seerr connection:', err);
  }
});
</script>
