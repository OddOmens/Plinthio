<template>
  <SectionHeader :title="$t('devices.title')" :description="$t('devices.description')" />

  <SettingsCard id="devices-signed-in" :title="$t('devices.signedIn.title')" :description="$t('devices.signedIn.desc')" flush>
    <template #actions>
      <SaveStatus :status="status" :message="message" />
      <SaveStatus v-if="othersNotice && !status" status="saved" :message="othersNotice" />
      <button
        v-if="others.length"
        ref="othersEl"
        type="button"
        :disabled="signingOutOthers"
        class="btn btn-danger"
        @click="signOutOthers"
      >
        <LogOut class="w-3.5 h-3.5" aria-hidden="true" />
        {{ $t('devices.signedIn.signOutOthers') }}
      </button>
    </template>

    <p v-if="showLegacyNote" class="mx-4 sm:mx-5 mt-3 rounded-lg bg-muted/50 px-3 py-2.5 text-[12px] text-muted-foreground leading-relaxed flex items-start gap-2">
      <Info class="w-3.5 h-3.5 mt-0.5 flex-shrink-0" aria-hidden="true" />
      <span>{{ $t('devices.signedIn.legacy') }}</span>
    </p>
    <DeviceList
      ref="listEl"
      :devices="devices"
      :loading="loading"
      :failed="failed"
      :empty-text="$t('devices.signedIn.empty')"
      :label="$t('devices.signedIn.title')"
      :rename="rename"
      :revoke="revoke"
      @removed="removed"
    />

    <template #footer>
      <p class="text-[12px] text-muted-foreground leading-relaxed flex-1 basis-60">{{ $t('devices.signedIn.everywhere', { action: $t('settings.security.devices.signOutAll') }) }}</p>
      <router-link :to="{ path: '/settings', query: { tab: 'security' }, hash: '#security-devices' }" class="btn btn-secondary h-8">
        {{ $t('devices.signedIn.everywhereLink') }}
      </router-link>
    </template>
  </SettingsCard>

  <SettingsCard id="devices-link" :title="$t('devices.link.title')" :description="$t('devices.link.desc')" :icon="Tv">
    <router-link to="/link" class="btn btn-primary">
      <MonitorSmartphone class="w-3.5 h-3.5" aria-hidden="true" />
      {{ $t('devices.link.button') }}
    </router-link>
  </SettingsCard>

  <ul role="list" class="grid gap-3 sm:grid-cols-2">
    <li v-for="tile in tiles" :key="tile.id">
      <router-link
        :to="tile.to"
        class="h-full bg-card border border-border rounded-xl p-4 flex items-start gap-3 hover:bg-muted/40 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span class="w-9 h-9 rounded-lg bg-muted text-muted-foreground flex items-center justify-center flex-shrink-0" aria-hidden="true">
          <component :is="tile.icon" class="w-4 h-4" />
        </span>
        <span class="flex-1 min-w-0">
          <span class="block text-sm font-semibold text-foreground">{{ tile.title }}</span>
          <span class="block text-xs text-muted-foreground mt-0.5 leading-relaxed">{{ tile.desc }}</span>
        </span>
        <ChevronRight class="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" aria-hidden="true" />
      </router-link>
    </li>
  </ul>
</template>

<script setup>
import { ref, computed, nextTick, onMounted } from 'vue';
import { LogOut, Info, Tv, MonitorSmartphone, TabletSmartphone, KeyRound, ChevronRight } from '@lucide/vue';
import api from '../../../api/client';
import { useDialogStore } from '../../../stores/dialog';
import { useSaveStatus } from '../../../composables/useSaveStatus';
import { t } from '../../../i18n';
import SectionHeader from '../SectionHeader.vue';
import SettingsCard from '../SettingsCard.vue';
import SaveStatus from '../SaveStatus.vue';
import DeviceList from '../DeviceList.vue';

const dialog = useDialogStore();
const { status, message, run } = useSaveStatus();

const devices = ref([]);
const currentIsLegacy = ref(false);
const loading = ref(true);
const failed = ref(false);

async function load() {
  try {
    const { data } = await api.get('/auth/sessions');
    devices.value = data.sessions || [];
    currentIsLegacy.value = !!data.currentIsLegacy;
    failed.value = false;
  } catch (err) {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const others = computed(() => devices.value.filter((d) => !d.current));
// An old token renewed once already has its row, even while this tab still holds the old one.
const showLegacyNote = computed(() => currentIsLegacy.value && !devices.value.some((d) => d.current));

async function rename(device, name) {
  const { ok, data, error } = await run(() => api.patch(`/auth/sessions/${encodeURIComponent(device.id)}`, { name: name || null }));
  if (!ok) {
    if (error?.response?.status === 404) load();
    return false;
  }
  const saved = data.data?.session;
  if (saved) devices.value = devices.value.map((d) => (d.id === saved.id ? saved : d));
  return true;
}

function revoke(device) {
  othersNotice.value = '';
  return api.delete(`/auth/sessions/${encodeURIComponent(device.id)}`);
}

function removed(id) {
  devices.value = devices.value.filter((d) => d.id !== id);
}

const othersEl = ref(null);
const listEl = ref(null);
const signingOutOthers = ref(false);
const othersNotice = ref('');

async function signOutOthers() {
  othersNotice.value = '';
  const ok = await dialog.confirm({
    title: t('devices.signedIn.othersTitle'),
    message: t('devices.signedIn.othersMessage'),
    confirmText: t('devices.signedIn.signOutOthers'),
    danger: true
  });
  if (!ok) {
    othersEl.value?.focus();
    return;
  }
  signingOutOthers.value = true;
  try {
    const { data } = await api.post('/auth/sessions/sign-out-others');
    const count = data.count || 0;
    othersNotice.value = count ? t('devices.signedIn.othersDone', { count }) : t('devices.signedIn.othersNone');
    await load();
  } catch (err) {
    await dialog.alert(err.response?.data?.error || t('devices.signedIn.othersFailed'));
  } finally {
    signingOutOthers.value = false;
  }
  // The button goes once nobody else is left.
  await nextTick();
  if (othersEl.value) othersEl.value.focus();
  else listEl.value?.focus();
}

// Kobo readers and API keys sign in their own way, but they're devices too.
const tiles = computed(() => [
  {
    id: 'kobo',
    icon: TabletSmartphone,
    title: t('devices.kobo.title'),
    desc: t('devices.kobo.desc'),
    to: { path: '/settings', query: { tab: 'sync' }, hash: '#sync-kobo' }
  },
  {
    id: 'api-keys',
    icon: KeyRound,
    title: t('settings.apps.keys.title'),
    desc: t('devices.apiKeys.desc'),
    to: { path: '/settings', query: { tab: 'apps' }, hash: '#apps-api-keys' }
  }
]);
</script>
