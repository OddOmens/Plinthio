<template>
  <!-- Also the body of the Stats page (views/StatsView.vue), which has its own header. -->
  <SectionHeader v-if="!standalone" :title="$t('recap.settings.title')" :description="$t('recap.settings.description')">
    <router-link :to="recapLink" class="btn btn-primary">
      <Sparkles class="w-3.5 h-3.5" /> {{ $t('recap.settings.openRecap') }}
    </router-link>
  </SectionHeader>

  <PeriodPicker v-model="period" :years="years" />

  <p v-if="failed" class="text-sm text-muted-foreground">{{ $t('recap.failed') }}</p>
  <div v-else-if="loading && !data" class="h-40 flex items-center justify-center">
    <Loader2 class="w-5 h-5 animate-spin text-muted-foreground" />
  </div>
  <template v-else-if="data">
    <p v-if="!hasPlay(data.me)" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('recap.empty') }}</p>
    <StatsDashboard v-else :report="data.me" :class="loading ? 'opacity-60' : ''" />

    <BreakdownTable :period="period" />

    <SettingsCard :title="$t('recap.settings.server')" :description="$t('recap.settings.serverDesc')">
      <StatsDashboard :report="data.server" compact />
    </SettingsCard>

    <SettingsCard>
      <ToggleRow
        :model-value="sharing"
        :label="$t('recap.settings.share')"
        :description="$t('recap.settings.shareDesc')"
        :icon="Users"
        :disabled="savingShare"
        @update:model-value="setSharing"
      />
    </SettingsCard>

    <SettingsCard v-if="data.compare" :title="$t('recap.settings.compareTitle')" :description="$t('recap.settings.compareDesc')" flush>
      <CompareTable :rows="data.compare" :me="authStore.user?.id" />
    </SettingsCard>
  </template>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { Sparkles, Loader2, Users } from '@lucide/vue';
import api from '../../../api/client';
import { useAuthStore } from '../../../stores/auth';
import { fetchRecap, hasPlay } from '../../../utils/recap';
import SectionHeader from '../SectionHeader.vue';
import SettingsCard from '../SettingsCard.vue';
import ToggleRow from '../ToggleRow.vue';
import PeriodPicker from '../../stats/PeriodPicker.vue';
import StatsDashboard from '../../stats/StatsDashboard.vue';
import CompareTable from '../../stats/CompareTable.vue';
import BreakdownTable from '../../stats/BreakdownTable.vue';

defineProps({
  standalone: { type: Boolean, default: false }
});

const authStore = useAuthStore();
const now = new Date();
const period = ref({ period: 'year', year: now.getFullYear(), month: now.getMonth() + 1 });
const data = ref(null);
const years = ref([]);
const loading = ref(false);
const failed = ref(false);
const sharing = ref(false);
const savingShare = ref(false);
let requestId = 0;

const recapLink = computed(() => ({ path: '/recap', query: period.value.period === 'year' ? { year: period.value.year } : {} }));

async function load() {
  const id = ++requestId;
  loading.value = true;
  failed.value = false;
  try {
    const res = await fetchRecap(period.value);
    if (id !== requestId) return;
    data.value = res;
    years.value = res.years || [];
    sharing.value = !!res.sharing;
  } catch (err) {
    if (id !== requestId) return;
    console.warn('Could not load stats:', err);
    failed.value = true;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

async function setSharing(value) {
  savingShare.value = true;
  try {
    await api.patch('/users/preferences', { shareStats: value });
    sharing.value = value;
    if (authStore.user?.preferences) authStore.user.preferences.shareStats = value;
    await load();
  } catch (err) {
    console.warn('Could not save the sharing choice:', err);
  } finally {
    savingShare.value = false;
  }
}

watch(period, load, { deep: true });
onMounted(load);
</script>
