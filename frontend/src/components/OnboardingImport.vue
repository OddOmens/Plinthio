<template>
  <!-- The welcome steps' optional "bring your history" step: the import card, compact. -->
  <section class="flex flex-col gap-6">
    <header class="text-center space-y-2">
      <h2 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('onboarding.import.title') }}</h2>
      <p class="text-sm text-muted-foreground max-w-md mx-auto">{{ $t('onboarding.import.text') }}</p>
    </header>
    <div class="rounded-2xl border border-border bg-card p-5">
      <ImportApps compact @imported="emit('imported')" />
    </div>
  </section>
</template>

<script setup>
import ImportApps from './settings/user/ImportApps.vue';

const emit = defineEmits(['imported']);
</script>
