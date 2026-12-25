<template>
  <!-- Signed-in devices with Rename and Sign out. Signing out asks first; the current
       device signs out here too, as it would on a 401. -->
  <div ref="rootEl" tabindex="-1" class="outline-none">
    <p v-if="!devices.length" class="px-4 sm:px-5 py-8 text-center text-xs text-muted-foreground">
      {{ loading ? $t('common.loading') : failed ? $t('common.loadFailed') : emptyText }}
    </p>
    <ul v-else ref="listEl" role="list" :aria-label="label" class="divide-y divide-border">
      <DeviceRow
        v-for="device in devices"
        :key="device.id"
        :device="device"
        :rename="rename ? (name) => rename(device, name) : null"
        :sign-out="(button) => confirmSignOut(device, button)"
        :busy="signingOut === device.id"
      />
    </ul>
  </div>
</template>

<script setup>
import { ref, nextTick } from 'vue';
import DeviceRow from './DeviceRow.vue';
import { useAuthStore } from '../../stores/auth';
import { useDialogStore } from '../../stores/dialog';
import { t } from '../../i18n';

const props = defineProps({
  devices: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  failed: { type: Boolean, default: false },
  emptyText: { type: String, default: '' },
  label: { type: String, default: '' },
  // async (device, name) => true when saved; null where renaming isn't offered.
  rename: { type: Function, default: null },
  // async (device) => resolves once it's signed out.
  revoke: { type: Function, required: true },
  // Whose devices these are, when they aren't yours (Admin).
  owner: { type: String, default: '' }
});
const emit = defineEmits(['removed']);

const authStore = useAuthStore();
const dialog = useDialogStore();
const rootEl = ref(null);
const listEl = ref(null);
const signingOut = ref(null);

function confirmMessage(device) {
  const name = device.name || device.description;
  if (device.current) return { title: t('devices.confirm.currentTitle'), message: t('devices.confirm.currentMessage') };
  return {
    title: t('devices.confirm.title'),
    message: props.owner
      ? t('devices.confirm.someoneMessage', { device: name, user: props.owner })
      : t('devices.confirm.message', { device: name })
  };
}

// The dialog doesn't hand focus back, so the button that opened it gets it again, or the
// next row's Sign out once this row is gone.
async function confirmSignOut(device, button) {
  const ok = await dialog.confirm({ ...confirmMessage(device), confirmText: t('devices.row.signOut'), danger: true });
  if (!ok) {
    button?.focus();
    return;
  }
  const index = props.devices.indexOf(device);
  signingOut.value = device.id;
  try {
    await props.revoke(device);
  } catch (err) {
    // Signed out elsewhere in the meantime: it's gone either way.
    if (err.response?.status !== 404) {
      await dialog.alert(err.response?.data?.error || t('devices.confirm.failed'));
      button?.focus();
      return;
    }
  } finally {
    signingOut.value = null;
  }
  if (device.current) {
    authStore.logout();
    return;
  }
  emit('removed', device.id);
  await nextTick();
  const buttons = listEl.value ? [...listEl.value.querySelectorAll('[data-sign-out]')] : [];
  (buttons[Math.min(index, buttons.length - 1)] || rootEl.value)?.focus();
}

function focus() {
  rootEl.value?.focus();
}

defineExpose({ focus });
</script>
