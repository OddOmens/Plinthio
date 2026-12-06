<template>
  <SectionHeader :title="$t('recap.admin.title')" :description="$t('recap.admin.description')">
    <label for="stats-user" class="sr-only">{{ $t('recap.admin.person') }}</label>
    <select id="stats-user" v-model="userId" class="field w-auto">
      <option value="">{{ $t('recap.admin.everyone') }}</option>
      <option v-for="u in users" :key="u.id" :value="u.id">{{ u.username }}</option>
    </select>
    <button @click="load" class="btn btn-secondary btn-icon" :aria-label="$t('common.refresh')" :title="$t('common.refresh')">
      <RefreshCw class="w-3.5 h-3.5" :class="loading ? 'animate-spin' : ''" />
    </button>
  </SectionHeader>

  <PeriodPicker v-model="period" :years="years" />

  <p v-if="failed" class="text-sm text-muted-foreground">{{ $t('recap.failed') }}</p>
  <div v-else-if="loading && !data" class="h-40 flex items-center justify-center">
    <Loader2 class="w-5 h-5 animate-spin text-muted-foreground" />
  </div>
  <template v-else-if="data">
    <SettingsCard :title="$t('recap.admin.people')" :description="$t('recap.admin.peopleDesc')" flush>
      <p v-if="!data.users.length" class="px-4 sm:px-5 py-4 text-sm text-muted-foreground">{{ $t('recap.admin.nobody') }}</p>
      <CompareTable v-else :rows="data.users" :selected="userId || null" selectable show-sharing @select="pick" />
    </SettingsCard>

    <p v-if="!hasPlay(data.report)" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('recap.empty') }}</p>
    <StatsDashboard v-else :report="data.report" :class="loading ? 'opacity-60' : ''" />
    <BreakdownTable :period="period" :user-id="userId" admin />
  </template>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue';
import { RefreshCw, Loader2 } from '@lucide/vue';
import { fetchAdminRecap, hasPlay } from '../../utils/recap';
import SectionHeader from '../settings/SectionHeader.vue';
import SettingsCard from '../settings/SettingsCard.vue';
import PeriodPicker from '../stats/PeriodPicker.vue';
import StatsDashboard from '../stats/StatsDashboard.vue';
import CompareTable from '../stats/CompareTable.vue';
import BreakdownTable from '../stats/BreakdownTable.vue';

defineProps({
  users: { type: Array, default: () => [] }
});

const now = new Date();
const period = ref({ period: 'year', year: now.getFullYear(), month: now.getMonth() + 1 });
const userId = ref('');
const data = ref(null);
const years = ref([]);
const loading = ref(false);
const failed = ref(false);
let requestId = 0;

const pick = (id) => { userId.value = userId.value === id ? '' : id; };

async function load() {
  const id = ++requestId;
  loading.value = true;
  failed.value = false;
  try {
    const res = await fetchAdminRecap(period.value, userId.value);
    if (id !== requestId) return;
    data.value = res;
    years.value = res.years || [];
  } catch (err) {
    if (id !== requestId) return;
    console.warn('Could not load server stats:', err);
    failed.value = true;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

watch([period, userId], load, { deep: true });
onMounted(load);
</script>
