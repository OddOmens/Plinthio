<template>
  <SettingsLayout :title="$t('common.settings')" :groups="groups" :aliases="userPage.aliases" :search="search">
    <template #header>
      <span class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground hidden sm:inline">{{ authStore.user?.username }}</span>
    </template>
    <template #nav-footer>
      <CrossLink v-if="authStore.isAdmin" to="/admin" :icon="ShieldCheck" :label="$t('settings.nav.serverAdmin')" />
    </template>

    <template #default="{ section }">
      <component :is="SECTIONS[section]" v-if="SECTIONS[section]" />
    </template>
  </SettingsLayout>
</template>

<script setup>
import { computed } from 'vue';
import { ShieldCheck } from '@lucide/vue';
import { useAuthStore } from '../stores/auth';
import { t } from '../i18n';
import { userPage, adminPage, railGroups } from '../components/settings/registry';
import { settingsEntries } from '../composables/useSettingsSearch';
import SettingsLayout from '../components/settings/SettingsLayout.vue';
import CrossLink from '../components/settings/CrossLink.vue';
import ProfileSection from '../components/settings/user/ProfileSection.vue';
import SecuritySection from '../components/settings/user/SecuritySection.vue';
import DevicesSection from '../components/settings/user/DevicesSection.vue';
import AppearanceSection from '../components/settings/user/AppearanceSection.vue';
import ShelvesSection from '../components/settings/user/ShelvesSection.vue';
import HiddenSection from '../components/settings/user/HiddenSection.vue';
import RecapSection from '../components/settings/user/RecapSection.vue';
import ActivitySection from '../components/settings/user/ActivitySection.vue';
import AppsSection from '../components/settings/user/AppsSection.vue';
import SyncSection from '../components/settings/user/SyncSection.vue';

const authStore = useAuthStore();

// Keyed by the section ids in settings/registry.js.
const SECTIONS = {
  profile: ProfileSection,
  security: SecuritySection,
  devices: DevicesSection,
  appearance: AppearanceSection,
  shelves: ShelvesSection,
  hidden: HiddenSection,
  recap: RecapSection,
  activity: ActivitySection,
  apps: AppsSection,
  sync: SyncSection
};

// Built in a computed so the names follow the current language.
const groups = computed(() => railGroups(userPage));
const search = computed(() => [
  ...settingsEntries(userPage),
  ...(authStore.isAdmin ? settingsEntries(adminPage, { elsewhere: t('find.elsewhere.admin') }) : [])
]);
</script>
