<template>
  <!-- Settings → Stats. Also the body of the Stats page (views/StatsView.vue), which has its
       own header and keeps the period in the address. -->
  <SectionHeader v-if="!standalone" :title="$t('recap.settings.title')" :description="$t('recap.settings.description')">
    <router-link :to="recapLink" class="btn btn-primary">
      <Sparkles class="w-3.5 h-3.5" /> {{ $t('recap.settings.openRecap') }}
    </router-link>
  </SectionHeader>

  <StatsBoard ref="boardRef" :sync-query="standalone" />
</template>

<script setup>
import { ref, computed } from 'vue';
import { Sparkles } from '@lucide/vue';
import SectionHeader from '../SectionHeader.vue';
import StatsBoard from '../../stats/StatsBoard.vue';

defineProps({
  standalone: { type: Boolean, default: false }
});

const boardRef = ref(null);
// The Recap story covers a year (or all time); other periods open this year's.
const recapLink = computed(() => {
  const p = boardRef.value?.period;
  return { path: '/recap', query: p?.period === 'year' ? { year: p.year } : {} };
});
</script>
