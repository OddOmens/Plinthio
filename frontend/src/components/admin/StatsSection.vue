<template>
  <SectionHeader :title="$t('recap.admin.title')" :description="$t('recap.admin.description')" />
  <StatsBoard admin :users="users" />
</template>

<script setup>
import SectionHeader from '../settings/SectionHeader.vue';
import StatsBoard from '../stats/StatsBoard.vue';

defineProps({
  users: { type: Array, default: () => [] }
});
</script>
