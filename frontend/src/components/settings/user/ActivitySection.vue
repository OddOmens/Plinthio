<template>
  <SectionHeader :title="$t('settings.activity.title')" :description="$t('settings.activity.description')" />

  <StatTiles id="activity-totals" class="scroll-mt-24 rounded-xl" :tiles="tiles" />

  <SettingsCard id="activity-recent" :title="$t('settings.activity.recent')" flush>
    <ActivityList :entries="activity" :loading="loading" :failed="failed" />
  </SettingsCard>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { Headphones, BookOpen, CheckCircle, Clock } from '@lucide/vue';
import api from '../../../api/client';
import { formatHours } from '../../../utils/settingsFormat';
import { t, n } from '../../../i18n';
import SectionHeader from '../SectionHeader.vue';
import SettingsCard from '../SettingsCard.vue';
import ActivityList from '../ActivityList.vue';
import StatTiles from '../StatTiles.vue';

const stats = ref({});
const activity = ref([]);
const loading = ref(true);
const failed = ref(false);

const tiles = computed(() => [
  { label: t('settings.activity.tiles.listened'), icon: Headphones, value: formatHours(stats.value.totalSecondsListened) },
  { label: t('settings.activity.tiles.pagesRead'), icon: BookOpen, value: n(stats.value.totalPagesRead || 0) },
  { label: t('settings.activity.tiles.finished'), icon: CheckCircle, tone: 'text-emerald-500', value: n(stats.value.completedCount || 0) },
  { label: t('settings.activity.tiles.inProgress'), icon: Clock, value: n(stats.value.inProgressCount || 0) }
]);

onMounted(async () => {
  try {
    const [statsRes, activityRes] = await Promise.all([
      api.get('/stats/me'),
      api.get('/activity/me', { params: { limit: 25 } })
    ]);
    stats.value = statsRes.data.stats || {};
    activity.value = activityRes.data.activity || [];
  } catch (err) {
    console.warn('Could not load your activity:', err);
    failed.value = true;
  } finally {
    loading.value = false;
  }
});
</script>
