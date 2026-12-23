<template>
  <!-- The way across between Settings and Admin, under the section list. -->
  <router-link
    :to="to"
    class="flex items-center gap-3 px-3.5 md:px-2.5 h-12 md:h-9 rounded-xl md:rounded-lg border border-border md:border-0 bg-card md:bg-transparent text-sm md:text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition"
  >
    <component :is="icon" class="w-4 h-4" />
    <span class="flex-1">{{ label }}</span>
    <ArrowRight class="w-3.5 h-3.5" />
  </router-link>
</template>

<script setup>
import { ArrowRight } from '@lucide/vue';

defineProps({
  to: { type: [String, Object], required: true },
  icon: { type: [Object, Function], required: true },
  label: { type: String, required: true }
});
</script>
