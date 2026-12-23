<template>
  <!-- Stats as its own page (account menu → Stats); the same as Settings → Stats. -->
  <AppShell>
    <div class="max-w-6xl mx-auto w-full px-4 py-6 flex flex-col gap-4 pb-32">
      <div class="flex flex-wrap items-center gap-3">
        <div class="min-w-0 flex-1">
          <h1 class="text-xl font-bold text-foreground">{{ $t('recap.settings.title') }}</h1>
          <p class="text-sm text-muted-foreground mt-0.5">{{ $t('recap.settings.description') }}</p>
        </div>
        <router-link to="/recap" class="btn btn-primary">
          <Sparkles class="w-3.5 h-3.5" /> {{ $t('recap.settings.openRecap') }}
        </router-link>
      </div>
      <ReadingGoalCard />
      <RecapSection standalone />
    </div>
  </AppShell>
</template>

<script setup>
import { Sparkles } from '@lucide/vue';
import AppShell from '../components/AppShell.vue';
import RecapSection from '../components/settings/user/RecapSection.vue';
import ReadingGoalCard from '../components/features/ReadingGoalCard.vue';
</script>
