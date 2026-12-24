<template>
  <!-- Someone's signed-in devices in their Admin → Users dialog, so a lost phone or a TV
       they've given away can be signed out without signing them out everywhere. -->
  <section :aria-labelledby="headingId" class="flex flex-col gap-2">
    <div>
      <h4 :id="headingId" class="field-label flex items-center gap-1.5 !mb-0.5">
        <MonitorSmartphone class="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
        {{ $t('devices.admin.title') }}
      </h4>
      <p class="text-[12px] text-muted-foreground leading-relaxed">{{ $t('devices.admin.desc', { user: user.username }) }}</p>
    </div>
    <div class="border border-border rounded-lg overflow-hidden">
      <DeviceList
        :devices="devices"
        :loading="loading"
        :failed="failed"
        :empty-text="$t('devices.admin.empty', { user: user.username })"
        :label="$t('devices.admin.title')"
        :revoke="revoke"
        :owner="isSelf ? '' : user.username"
        @removed="removed"
      />
    </div>
  </section>
</template>

<script setup>
import { ref, useId, onMounted } from 'vue';
import { MonitorSmartphone } from '@lucide/vue';
import api from '../../api/client';
import DeviceList from '../settings/DeviceList.vue';

const props = defineProps({
  user: { type: Object, required: true },
  isSelf: { type: Boolean, default: false }
});

const headingId = useId();
const devices = ref([]);
const loading = ref(true);
const failed = ref(false);

onMounted(async () => {
  try {
    const { data } = await api.get(`/users/${encodeURIComponent(props.user.id)}/sessions`);
    devices.value = data.sessions || [];
  } catch (err) {
    failed.value = true;
  } finally {
    loading.value = false;
  }
});

function revoke(device) {
  return api.delete(`/users/${encodeURIComponent(props.user.id)}/sessions/${encodeURIComponent(device.id)}`);
}

function removed(id) {
  devices.value = devices.value.filter((d) => d.id !== id);
}
</script>
