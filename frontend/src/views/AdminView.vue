<template>
  <SettingsLayout ref="layout" :title="$t('common.admin')" :groups="groups" :aliases="aliases">
    <template #nav-footer>
      <router-link
        to="/settings"
        class="flex items-center gap-3 px-3.5 md:px-2.5 h-12 md:h-9 rounded-xl md:rounded-lg border border-border md:border-0 bg-card md:bg-transparent text-sm md:text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition"
      >
        <UserRound class="w-4 h-4" />
        <span class="flex-1">{{ $t('admin.nav.yourSettings') }}</span>
        <ArrowRight class="w-3.5 h-3.5" />
      </router-link>
    </template>

    <template #default="{ section }">
      <OverviewSection v-if="section === 'overview'" />
      <LibrariesSection v-else-if="section === 'libraries'" :libraries="libraries" @changed="loadLibraries" />
      <LibraryHealth v-else-if="section === 'health'" @open-metadata="layout?.openSection('metadata')" />
      <MetadataSection v-else-if="section === 'metadata'" :libraries="libraries" />
      <KidsSection v-else-if="section === 'kids'" :libraries="libraries" />
      <UsersSection v-else-if="section === 'users'" :users="users" @changed="loadUsers" />
      <ActivitySection v-else-if="section === 'activity'" :users="users" />
      <StatsSection v-else-if="section === 'recap'" :users="users" />
      <AppearanceSection v-else-if="section === 'appearance'" />
      <FeaturesSection v-else-if="section === 'features'" />
      <PlaybackSection v-else-if="section === 'playback'" />
      <LiveTvSection v-else-if="section === 'liveTv'" />
      <NetworkSettings v-else-if="section === 'network'" />
      <BackupsSection v-else-if="section === 'backups'" />
      <LogsSection v-else-if="section === 'logs'" />
    </template>
  </SettingsLayout>
</template>

<script setup>
import { ref, computed, onMounted, defineAsyncComponent } from 'vue';
import {
  LayoutDashboard, Folder, HeartPulse, Sparkles, Baby, Users, History, BarChart3, Palette, ToggleRight,
  MonitorPlay, RadioTower, Globe, DatabaseBackup, ScrollText, UserRound, ArrowRight
} from '@lucide/vue';
import api from '../api/client';
import { t } from '../i18n';
import SettingsLayout from '../components/settings/SettingsLayout.vue';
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

// Built per render so the names follow the current language.
const item = (id, icon) => ({
  id,
  icon,
  label: t(`admin.nav.items.${id}.label`),
  desc: t(`admin.nav.items.${id}.desc`)
});
const groups = computed(() => [
  { label: t('admin.nav.groups.server'), items: [item('overview', LayoutDashboard)] },
  {
    label: t('admin.nav.groups.library'),
    items: [item('libraries', Folder), item('health', HeartPulse), item('metadata', Sparkles), item('kids', Baby)]
  },
  { label: t('admin.nav.groups.people'), items: [item('users', Users), item('activity', History), item('recap', BarChart3)] },
  {
    label: t('admin.nav.groups.settings'),
    items: [
      item('appearance', Palette), item('features', ToggleRight), item('playback', MonitorPlay), item('liveTv', RadioTower),
      item('network', Globe), item('backups', DatabaseBackup)
    ]
  },
  { label: t('admin.nav.groups.system'), items: [item('logs', ScrollText)] }
]);

// Legacy tab names still used in links and docs.
const aliases = { stats: 'overview', settings: 'appearance', config: 'appearance' };

const libraries = ref([]);
const users = ref([]);
// Two quick changes reload twice; only the later answer is kept.
let librariesRequest = 0;
let usersRequest = 0;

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
  loadLibraries();
  loadUsers();
});
</script>
