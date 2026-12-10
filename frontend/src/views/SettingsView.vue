<template>
  <SettingsLayout :title="$t('common.settings')" :groups="groups" :aliases="aliases">
    <template #header>
      <span class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground hidden sm:inline">{{ authStore.user?.username }}</span>
    </template>
    <template #nav-footer>
      <router-link
        v-if="authStore.isAdmin"
        to="/admin"
        class="flex items-center gap-3 px-3.5 md:px-2.5 h-12 md:h-9 rounded-xl md:rounded-lg border border-border md:border-0 bg-card md:bg-transparent text-sm md:text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition"
      >
        <ShieldCheck class="w-4 h-4" />
        <span class="flex-1">{{ $t('settings.nav.serverAdmin') }}</span>
        <ArrowRight class="w-3.5 h-3.5" />
      </router-link>
    </template>

    <template #default="{ section }">
      <ProfileSection v-if="section === 'profile'" />
      <SecuritySection v-else-if="section === 'security'" />
      <AppearanceSection v-else-if="section === 'appearance'" />
      <ShelvesSection v-else-if="section === 'shelves'" />
      <HiddenSection v-else-if="section === 'hidden'" />
      <RecapSection v-else-if="section === 'recap'" />
      <ActivitySection v-else-if="section === 'activity'" />
      <AppsSection v-else-if="section === 'apps'" />
      <SyncSection v-else-if="section === 'sync'" />
    </template>
  </SettingsLayout>
</template>

<script setup>
import { computed } from 'vue';
import { UserRound, Lock, Palette, LayoutGrid, EyeOff, BarChart3, Plug, ShieldCheck, ArrowRight, Sparkles, RefreshCcw } from '@lucide/vue';
import { useAuthStore } from '../stores/auth';
import { t } from '../i18n';
import SettingsLayout from '../components/settings/SettingsLayout.vue';
import ProfileSection from '../components/settings/user/ProfileSection.vue';
import SecuritySection from '../components/settings/user/SecuritySection.vue';
import AppearanceSection from '../components/settings/user/AppearanceSection.vue';
import ShelvesSection from '../components/settings/user/ShelvesSection.vue';
import HiddenSection from '../components/settings/user/HiddenSection.vue';
import RecapSection from '../components/settings/user/RecapSection.vue';
import ActivitySection from '../components/settings/user/ActivitySection.vue';
import AppsSection from '../components/settings/user/AppsSection.vue';
import SyncSection from '../components/settings/user/SyncSection.vue';

const authStore = useAuthStore();

const item = (id, icon) => ({ id, icon, label: t(`settings.nav.${id}.label`), desc: t(`settings.nav.${id}.desc`) });
const groups = computed(() => [
  {
    label: t('settings.nav.groups.account'),
    items: [item('profile', UserRound), item('security', Lock)]
  },
  {
    label: t('settings.nav.groups.yours'),
    items: [item('appearance', Palette), item('shelves', LayoutGrid), item('hidden', EyeOff), item('recap', Sparkles), item('activity', BarChart3)]
  },
  {
    label: t('settings.nav.groups.connect'),
    items: [item('apps', Plug), item('sync', RefreshCcw)]
  }
]);

// Legacy tab names still used in links and docs.
const aliases = { account: 'security', preferences: 'shelves', stats: 'activity', apikeys: 'apps' };
</script>
