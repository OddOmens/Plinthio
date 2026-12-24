<template>
  <SettingsLayout ref="layout" :title="$t('common.admin')" :groups="groups" :aliases="adminPage.aliases" :search="search">
    <template #nav-footer>
      <CrossLink to="/settings" :icon="UserRound" :label="$t('admin.nav.yourSettings')" />
    </template>

    <template #default="{ section }">
      <component :is="SECTIONS[section]" v-if="SECTIONS[section]" v-bind="sectionProps[section]" />
    </template>
  </SettingsLayout>
</template>

<script setup>
import { ref, computed, onMounted, defineAsyncComponent } from 'vue';
import { UserRound } from '@lucide/vue';
import api from '../api/client';
import { t } from '../i18n';
import { useCustomizationStore } from '../stores/customization';
import { userPage, adminPage, railGroups } from '../components/settings/registry';
import { settingsEntries } from '../composables/useSettingsSearch';
import SettingsLayout from '../components/settings/SettingsLayout.vue';
import CrossLink from '../components/settings/CrossLink.vue';
import OverviewSection from '../components/admin/OverviewSection.vue';
import LibrariesSection from '../components/admin/LibrariesSection.vue';
import KidsSection from '../components/admin/KidsSection.vue';
import UsersSection from '../components/admin/UsersSection.vue';
import ActivitySection from '../components/admin/ActivitySection.vue';
import StatsSection from '../components/admin/StatsSection.vue';
import AppearanceSection from '../components/admin/AppearanceSection.vue';
import FeaturesSection from '../components/admin/FeaturesSection.vue';
import PlaybackSection from '../components/admin/PlaybackSection.vue';
import BackupsSection from '../components/admin/BackupsSection.vue';
import LogsSection from '../components/admin/LogsSection.vue';
const LibraryHealth = defineAsyncComponent(() => import('../components/LibraryHealth.vue'));
const NetworkSettings = defineAsyncComponent(() => import('../components/NetworkSettings.vue'));
const MetadataSection = defineAsyncComponent(() => import('../components/admin/MetadataSection.vue'));
const LiveTvSection = defineAsyncComponent(() => import('../components/admin/LiveTvSection.vue'));

const layout = ref(null);
const customizationStore = useCustomizationStore();

// Keyed by the section ids in settings/registry.js.
const SECTIONS = {
  overview: OverviewSection,
  libraries: LibrariesSection,
  health: LibraryHealth,
  metadata: MetadataSection,
  kids: KidsSection,
  users: UsersSection,
  activity: ActivitySection,
  recap: StatsSection,
  appearance: AppearanceSection,
  features: FeaturesSection,
  playback: PlaybackSection,
  liveTv: LiveTvSection,
  network: NetworkSettings,
  backups: BackupsSection,
  logs: LogsSection
};

// Built per render so the names follow the current language.
const groups = computed(() => railGroups(adminPage));
const search = computed(() => [
  ...settingsEntries(adminPage),
  ...settingsEntries(userPage, { elsewhere: t('find.elsewhere.settings') })
]);

const libraries = ref([]);
const users = ref([]);
// Two quick changes reload twice; only the later answer is kept.
let librariesRequest = 0;
let usersRequest = 0;

// What each section is given: the libraries and accounts are loaded once here and shared.
const sectionProps = computed(() => ({
  libraries: { libraries: libraries.value, onChanged: loadLibraries },
  health: { onOpenMetadata: () => layout.value?.openSection('metadata') },
  metadata: { libraries: libraries.value },
  kids: { libraries: libraries.value },
  playback: { libraries: libraries.value },
  users: { users: users.value, onChanged: loadUsers },
  // Its settings decide who Users marks as refused away from home.
  network: { onChanged: loadUsers },
  activity: { users: users.value },
  recap: { users: users.value }
}));

async function loadLibraries() {
  const id = ++librariesRequest;
  try {
    const res = await api.get('/libraries');
    if (id !== librariesRequest) return;
    libraries.value = res.data.libraries || [];
  } catch (err) {
    console.error('Could not load libraries:', err);
  }
}

async function loadUsers() {
  const id = ++usersRequest;
  try {
    const res = await api.get('/users');
    if (id !== usersRequest) return;
    users.value = res.data.users || [];
  } catch (err) {
    console.error('Could not load users:', err);
  }
}

onMounted(() => {
  // The server's look and switches, fresh for every section here, once per visit.
  customizationStore.fetchCustomization();
  loadLibraries();
  loadUsers();
});
</script>
