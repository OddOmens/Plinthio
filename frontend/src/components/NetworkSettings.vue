<template>
  <!-- Admin → Network: who can use the server from where, and a live check of how this
       device is seen, so an admin can confirm it from a phone on mobile data. -->
  <SectionHeader :title="$t('network.title')" :description="$t('network.description')">
    <button type="button" @click="load" :disabled="loading || saving" class="btn btn-secondary">
      <RefreshCw class="w-3.5 h-3.5" :class="loading ? 'animate-spin' : ''" />
      {{ $t('network.checkAgain') }}
    </button>
  </SectionHeader>

  <p v-if="error" class="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2">{{ error }}</p>

  <template v-if="report">
    <div id="network-device" class="scroll-mt-24 rounded-xl border p-4 flex items-start gap-3" :class="whereTone">
      <component :is="whereIcon" class="w-5 h-5 flex-shrink-0 mt-0.5" />
      <div class="min-w-0 text-sm">
        <p class="font-semibold text-foreground">{{ $t('network.device.connectingFrom', { where: whereLabel }) }}</p>
        <I18nT keypath="network.device.address" tag="p" class="text-xs text-muted-foreground mt-0.5 leading-relaxed">
          <template #ip><code class="font-mono">{{ report.thisDevice.ip || $t('network.device.unknownIp') }}</code></template>
        </I18nT>
      </div>
    </div>

    <SettingsCard id="network-tailscale" title="Tailscale" :icon="Waypoints">
      <template #actions>
        <button type="button" @click="showGuide = !showGuide" class="btn btn-secondary h-8">
          {{ showGuide ? $t('network.tailscale.hideGuide') : (report.tailscale.host ? $t('network.tailscale.guide') : $t('network.tailscale.setUp')) }}
        </button>
      </template>
      <div class="flex flex-col gap-2 text-sm">
        <p v-if="report.tailscale.lastSeen" class="flex items-start gap-2 text-foreground">
          <CheckCircle2 class="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
          <span>
            <I18nT keypath="network.tailscale.working">
              <template #link><a :href="`https://${report.tailscale.host}`" target="_blank" rel="noopener" class="font-mono text-primary hover:underline break-all">https://{{ report.tailscale.host }}</a></template>
            </I18nT>
            <span class="text-xs text-muted-foreground"> · {{ $t('network.tailscale.lastUsed', { time: formatTime(report.tailscale.lastSeen) }) }}</span>
          </span>
        </p>
        <p v-else-if="report.tailscale.host" class="flex items-start gap-2 text-muted-foreground">
          <Waypoints class="w-4 h-4 flex-shrink-0 mt-0.5" />
          <I18nT keypath="network.tailscale.setUpAt">
            <template #address><span class="font-mono break-all">https://{{ report.tailscale.host }}</span></template>
          </I18nT>
        </p>
        <I18nT v-else keypath="network.tailscale.notSetUp" tag="p" class="text-muted-foreground text-xs leading-relaxed">
          <template #address><code class="font-mono">https://….ts.net</code></template>
        </I18nT>

        <p v-if="report.tailscale.funnelLastSeen" class="flex items-start gap-2 text-foreground">
          <CheckCircle2 class="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
          <span>{{ $t('network.tailscale.funnelWorking', { time: formatTime(report.tailscale.funnelLastSeen) }) }}</span>
        </p>
        <p v-if="(guideFunnel || report.tailscale.funnelLastSeen) && !report.settings.remoteAccess" class="flex flex-wrap items-center gap-2 text-xs rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
          <AlertTriangle class="w-4 h-4 text-amber-500 flex-shrink-0" />
          <span class="flex-1 min-w-[12rem] text-muted-foreground">{{ $t('network.tailscale.funnelNeedsAccess') }}</span>
          <button type="button" @click="save({ remoteAccess: true })" :disabled="saving" class="h-7 px-2.5 rounded-md bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50">{{ $t('network.tailscale.allowOutside') }}</button>
        </p>

        <div v-if="showGuide" class="pt-3 mt-1 border-t border-border">
          <TailscaleGuide context="admin" v-model:funnel="guideFunnel" />
        </div>
      </div>
    </SettingsCard>

    <!-- The proxy address is whoever last sent forwarding headers from the home network,
         which any device can do: it's shown as a cross-check, never as the value to put in
         TRUST_PROXY. -->
    <div v-if="report.proxyWithoutTrust" class="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 text-sm flex items-start gap-3">
      <AlertTriangle class="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
      <div class="text-xs text-muted-foreground leading-relaxed">
        <p class="text-sm font-semibold text-foreground">{{ report.trustProxy ? $t('network.proxy.titleNotCovered') : $t('network.proxy.title') }}</p>
        {{ $t('network.proxy.text', { from: report.proxyWithoutTrust.from || $t('network.proxy.localAddress') }) }}
      </div>
    </div>
    <div v-if="report.settings.remoteAccess && report.accounts.adminsWithoutTwoFactor" class="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 text-xs text-muted-foreground leading-relaxed flex items-start gap-3">
      <ShieldAlert class="w-5 h-5 text-amber-500 flex-shrink-0" />
      <p>
        <span class="text-sm font-semibold text-foreground block">{{ $t('network.adminsWithout2fa.title', { count: report.accounts.adminsWithoutTwoFactor }) }}</span>
        {{ $t('network.adminsWithout2fa.text') }}
      </p>
    </div>

    <!-- From outside these accounts only hear "wrong username or password", so the admin is
         the one who can tell them why. -->
    <div
      v-if="report.settings.remoteAccess && report.settings.require2faOutside && report.accounts.refusedAwayWithoutTwoFactor?.length"
      id="network-refused-away"
      class="scroll-mt-24 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 text-xs text-muted-foreground leading-relaxed flex items-start gap-3"
    >
      <ShieldAlert class="w-5 h-5 text-amber-500 flex-shrink-0" />
      <div class="min-w-0">
        <p class="text-sm font-semibold text-foreground">{{ $t('network.refusedAway.title', { count: report.accounts.refusedAwayWithoutTwoFactor.length }) }}</p>
        <p class="mt-0.5">{{ $t('network.refusedAway.text') }}</p>
        <ul class="mt-2 flex flex-wrap gap-1.5">
          <li
            v-for="a in report.accounts.refusedAwayWithoutTwoFactor"
            :key="a.id"
            class="px-2 py-0.5 rounded-md bg-background border border-border text-foreground font-medium [overflow-wrap:anywhere]"
          >{{ a.username }}</li>
        </ul>
      </div>
    </div>

    <SettingsCard id="network-remote" :title="$t('network.settings.title')">
      <div class="divide-y divide-border">
        <ToggleRow
          :label="$t('network.settings.remoteAccess.title')"
          :description="$t('network.settings.remoteAccess.text')"
          :model-value="!!report.settings.remoteAccess"
          :disabled="saving"
          @update:model-value="save({ remoteAccess: $event })"
        />
        <ToggleRow
          :label="$t('network.settings.tailscaleIsHome.title')"
          :description="$t('network.settings.tailscaleIsHome.text')"
          :model-value="!!report.settings.tailscaleIsHome"
          :disabled="saving"
          @update:model-value="save({ tailscaleIsHome: $event })"
        />
        <ToggleRow
          :label="$t('network.settings.require2fa.title')"
          :model-value="!!report.settings.require2faOutside"
          :disabled="saving || !report.settings.remoteAccess"
          @update:model-value="save({ require2faOutside: $event })"
        >
          {{ $t('network.settings.require2fa.text') }}
          <span v-if="!report.settings.remoteAccess" class="block mt-1">{{ $t('network.settings.require2fa.onlyWhenOn') }}</span>
        </ToggleRow>
      </div>
    </SettingsCard>

    <SettingsCard id="network-accounts" :title="$t('network.accounts.title')" :description="$t('network.accounts.hint')">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        <div><p class="text-xl font-semibold tabular-nums">{{ report.accounts.total }}</p><p class="text-[12px] text-muted-foreground">{{ $t('network.accounts.total') }}</p></div>
        <div><p class="text-xl font-semibold tabular-nums">{{ report.accounts.withTwoFactor }}</p><p class="text-[12px] text-muted-foreground">{{ $t('network.accounts.withTwoFactor') }}</p></div>
        <div><p class="text-xl font-semibold tabular-nums">{{ report.accounts.homeOnly }}</p><p class="text-[12px] text-muted-foreground">{{ $t('network.accounts.homeOnly') }}</p></div>
        <div><p class="text-xl font-semibold tabular-nums">{{ report.accounts.adminsWithoutTwoFactor }}</p><p class="text-[12px] text-muted-foreground">{{ $t('network.accounts.adminsWithoutTwoFactor') }}</p></div>
      </div>
    </SettingsCard>

    <SettingsCard id="network-sign-ins" :title="$t('network.recent.title')" flush>
      <p v-if="!report.recentOutsideSignIns.length" class="px-4 sm:px-5 py-4 text-xs text-muted-foreground">{{ $t('network.recent.none') }}</p>
      <ul v-else class="divide-y divide-border">
        <li v-for="(s, i) in report.recentOutsideSignIns" :key="i" class="px-4 sm:px-5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
          <span class="font-medium text-foreground">{{ s.username }}</span>
          <span :class="s.success ? 'text-emerald-500' : 'text-destructive'">{{ s.success ? $t('network.recent.signedIn') : $t('network.recent.failed') }}</span>
          <span v-if="!s.success && signInReasonLabel(s.reason)" class="text-muted-foreground">{{ signInReasonLabel(s.reason) }}</span>
          <span class="font-mono text-muted-foreground">{{ s.ip_address }}</span>
          <span class="text-muted-foreground ml-auto">{{ formatTime(s.created_at) }}</span>
        </li>
      </ul>
    </SettingsCard>

    <I18nT keypath="network.docsHint" tag="p" class="text-xs text-muted-foreground leading-relaxed">
      <template #link><router-link to="/docs" class="text-primary hover:underline">{{ $t('network.docsLink') }}</router-link></template>
      <template #file><code class="font-mono">docs/remote-access.md</code></template>
    </I18nT>
  </template>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../api/client';
import { useDialogStore } from '../stores/dialog';
import { Globe, RefreshCw, AlertTriangle, ShieldAlert, House, Waypoints, Earth, CheckCircle2 } from '@lucide/vue';
import TailscaleGuide from './TailscaleGuide.vue';
import SectionHeader from './settings/SectionHeader.vue';
import SettingsCard from './settings/SettingsCard.vue';
import ToggleRow from './settings/ToggleRow.vue';
import { t, d } from '../i18n';
import { parseServerDate, signInReasonLabel } from '../utils/settingsFormat';

const emit = defineEmits(['changed']);
const dialog = useDialogStore();
const report = ref(null);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const showGuide = ref(false);
const guideFunnel = ref(false);

const whereLabel = computed(() => {
  const key = {
    home: 'home',
    tailscale: report.value?.settings.tailscaleIsHome ? 'tailscaleHome' : 'tailscaleOutside',
    outside: 'outside'
  }[report.value?.thisDevice.where] || 'unknown';
  return t(`network.device.where.${key}`);
});
const whereIcon = computed(() => ({ home: House, tailscale: Waypoints, outside: Earth }[report.value?.thisDevice.where] || Globe));
const whereTone = computed(() => (report.value?.thisDevice.away ? 'border-sky-500/40 bg-sky-500/5 text-sky-500' : 'border-emerald-500/40 bg-emerald-500/5 text-emerald-500'));

let requestId = 0;

async function load() {
  const id = ++requestId;
  loading.value = true;
  error.value = '';
  try {
    const data = (await api.get('/admin/network')).data;
    if (id !== requestId) return;
    report.value = data;
  } catch (err) {
    if (id !== requestId) return;
    error.value = err.response?.data?.error || t('network.errors.load');
  } finally {
    if (id === requestId) loading.value = false;
  }
}

async function save(patch) {
  if (patch.remoteAccess === true) {
    const ok = await dialog.confirm({
      title: t('network.confirm.title'),
      message: t('network.confirm.message'),
      confirmText: t('network.confirm.allow')
    });
    if (!ok) return;
  }
  // A check still running would land with the setting as it was; the save's answer is the
  // newer report.
  requestId++;
  loading.value = false;
  saving.value = true;
  error.value = '';
  try {
    report.value = (await api.patch('/admin/network', patch)).data;
    emit('changed');
  } catch (err) {
    error.value = err.response?.data?.error || t('network.errors.save');
  } finally {
    saving.value = false;
  }
}

function formatTime(value) {
  const date = value ? parseServerDate(String(value)) : null;
  return (date && d(date, { dateStyle: 'medium', timeStyle: 'short' })) || value;
}

onMounted(load);
</script>
