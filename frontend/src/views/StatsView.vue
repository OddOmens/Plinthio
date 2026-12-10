<template>
  <!-- Stats as its own page (account menu → Stats); the same as Settings → Stats. -->
  <div class="max-w-6xl mx-auto px-4 py-6 flex flex-col gap-4 safe-top pb-32">
    <div class="flex flex-wrap items-center gap-3">
      <router-link
        to="/"
        class="w-9 h-9 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/80 flex items-center justify-center transition active:scale-95 flex-shrink-0"
        :title="$t('nav.backToShelves')"
        :aria-label="$t('nav.backToShelves')"
      >
        <ArrowLeft class="w-4 h-4" />
      </router-link>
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
</template>

<script setup>
import { ArrowLeft, Sparkles } from '@lucide/vue';
import RecapSection from '../components/settings/user/RecapSection.vue';
import ReadingGoalCard from '../components/features/ReadingGoalCard.vue';
</script>
