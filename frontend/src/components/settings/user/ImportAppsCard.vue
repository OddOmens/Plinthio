<template>
  <SettingsCard id="sync-import" :title="$t('features.importApps.title')" :description="$t('features.importApps.description')" :icon="ArrowDownToLine">
    <ImportApps />
  </SettingsCard>
</template>

<script setup>
import { ArrowDownToLine } from '@lucide/vue';
import SettingsCard from '../SettingsCard.vue';
import ImportApps from './ImportApps.vue';
</script>
