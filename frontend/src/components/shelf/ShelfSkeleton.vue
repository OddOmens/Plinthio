<template>
  <!-- Shaped like the chosen card style so the grid doesn't jump when the titles arrive. -->
  <div :class="cardGridClass(variant)" aria-hidden="true">
    <div v-for="i in count" :key="i" :class="shell">
      <template v-if="variant === 'list'">
        <div class="w-11 sm:w-12 aspect-[2/3] rounded-md bg-muted/60 animate-pulse flex-shrink-0" />
        <div class="flex-1 flex flex-col gap-2">
          <div class="h-3.5 w-1/2 rounded bg-muted/60 animate-pulse" />
          <div class="h-3 w-1/3 rounded bg-muted/40 animate-pulse" />
          <div class="h-3 w-1/4 rounded bg-muted/40 animate-pulse" />
        </div>
      </template>
      <template v-else>
        <div class="aspect-[2/3] rounded-lg bg-muted/40 animate-pulse border border-border" />
        <div v-if="variant === 'title'" class="mt-1.5 h-7 flex items-center">
          <div class="h-3.5 w-3/4 rounded bg-muted/60 animate-pulse" />
        </div>
        <div v-else-if="variant === 'detailed'" class="mt-2.5 px-1 flex flex-col">
          <div class="h-8 flex items-start pt-1">
            <div class="h-3.5 w-3/4 rounded bg-muted/60 animate-pulse" />
          </div>
          <div class="mt-1 h-3 w-1/2 rounded bg-muted/40 animate-pulse" />
          <div class="mt-3 h-3 w-1/3 rounded bg-muted/40 animate-pulse" />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { cardGridClass } from '../../composables/useShelfCardStyle';

const props = defineProps({
  variant: { type: String, default: 'detailed' },
  count: { type: Number, default: 12 }
});

const shell = computed(() => {
  if (props.variant === 'list') return 'flex items-center gap-3 bg-card border border-border rounded-xl p-2';
  if (props.variant === 'detailed') return 'bg-card border border-border rounded-xl p-2.5';
  return '';
});
</script>
