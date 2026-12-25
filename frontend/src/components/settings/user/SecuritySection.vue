<template>
  <SectionHeader :title="$t('settings.security.title')" :description="$t('settings.security.description')" />

  <SettingsCard id="security-password" :title="$t('common.password')" :description="$t('settings.security.password.desc')">
    <form @submit.prevent="changePassword" class="flex flex-col gap-3 max-w-sm">
      <div>
        <label for="current-password" class="field-label">{{ $t('settings.security.password.current') }}</label>
        <input id="current-password" v-model="passwords.current" type="password" autocomplete="current-password" required class="field" />
      </div>
      <div>
        <label for="new-password" class="field-label">{{ $t('settings.security.password.new') }}</label>
        <input id="new-password" v-model="passwords.new" type="password" autocomplete="new-password" required minlength="8" class="field" />
        <p class="field-hint">{{ $t('settings.security.password.hint') }}</p>
      </div>
      <!-- Only offered to accounts that have keys: a key keeps working after a password
           change unless it's revoked too. -->
      <label v-if="hasApiKeys" class="flex items-start gap-2.5 cursor-pointer select-none">
        <input type="checkbox" v-model="revokeApiKeys" class="mt-0.5 rounded border-border accent-primary focus:ring-ring" />
        <span class="text-xs text-foreground">{{ $t('settings.security.password.revokeKeys') }}</span>
      </label>
      <button type="submit" :disabled="changing" class="btn btn-primary self-start">
        {{ changing ? $t('settings.security.password.changing') : $t('settings.security.password.change') }}
      </button>
    </form>
  </SettingsCard>

  <SettingsCard id="security-two-factor" :title="$t('settings.security.twoFactor.title')" :description="$t('settings.security.twoFactor.desc')">
    <TwoFactorSetup />
  </SettingsCard>

  <SettingsCard id="security-devices" :title="$t('settings.security.devices.confirmTitle')" :description="$t('settings.security.devices.desc')">
    <div class="flex flex-wrap items-center gap-2">
      <button @click="signOutEverywhere" :disabled="signingOutEverywhere" class="btn btn-danger">
        <LogOut class="w-3.5 h-3.5" />
        {{ signingOutEverywhere ? $t('settings.security.devices.signingOut') : $t('settings.security.devices.signOutAll') }}
      </button>
      <!-- One device at a time, keeping the API keys, is in Devices. -->
      <router-link :to="{ path: '/settings', query: { tab: 'devices' } }" class="btn btn-secondary">
        <MonitorSmartphone class="w-3.5 h-3.5" aria-hidden="true" />
        {{ $t('devices.security.seeDevices') }}
      </router-link>
    </div>
  </SettingsCard>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { LogOut, MonitorSmartphone } from '@lucide/vue';
import api from '../../../api/client';
import { useAuthStore } from '../../../stores/auth';
import { useDialogStore } from '../../../stores/dialog';
import { t } from '../../../i18n';
import SectionHeader from '../SectionHeader.vue';
import SettingsCard from '../SettingsCard.vue';
import TwoFactorSetup from '../../TwoFactorSetup.vue';

const authStore = useAuthStore();
const dialog = useDialogStore();

const passwords = ref({ current: '', new: '' });
const changing = ref(false);
const revokeApiKeys = ref(false);
const hasApiKeys = ref(false);
onMounted(async () => {
  try {
    hasApiKeys.value = ((await api.get('/keys')).data.keys || []).length > 0;
  } catch (err) {
    // The list couldn't be read: the checkbox just isn't offered.
  }
});

async function changePassword() {
  changing.value = true;
  try {
    await api.patch('/users/password', {
      currentPassword: passwords.value.current,
      newPassword: passwords.value.new,
      ...(hasApiKeys.value && revokeApiKeys.value ? { revokeApiKeys: true } : {})
    });
    passwords.value = { current: '', new: '' };
    // Changing the password invalidates every token, this tab's too: sign out now rather
    // than leave a "session expired" for the next click.
    await dialog.alert(t('settings.security.password.changed'));
    authStore.logout();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('settings.security.password.changeFailed'));
  } finally {
    changing.value = false;
  }
}

const signingOutEverywhere = ref(false);
async function signOutEverywhere() {
  const confirmed = await dialog.confirm({
    title: t('settings.security.devices.confirmTitle'),
    message: t('settings.security.devices.confirmMessage'),
    confirmText: t('settings.security.devices.confirmTitle'),
    danger: true
  });
  if (!confirmed) return;
  signingOutEverywhere.value = true;
  try {
    await authStore.signOutEverywhere();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('settings.security.devices.signOutFailed'));
    signingOutEverywhere.value = false;
  }
}
</script>
