<template>
  <!-- A row of totals: a label with its icon over a big number. -->
  <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
    <div v-for="tile in tiles" :key="tile.label" class="bg-card border border-border rounded-xl p-4 flex flex-col gap-1">
      <span class="text-xs text-muted-foreground flex items-center gap-1.5">
        <component :is="tile.icon" class="w-3.5 h-3.5" :class="tile.tone" /> {{ tile.label }}
      </span>
      <span class="text-xl font-bold font-mono text-foreground">{{ tile.value }}</span>
    </div>
  </div>
</template>

<script setup>
defineProps({
  // [{ label, icon, value, tone? }]: tone is a class for the icon's colour.
  tiles: { type: Array, required: true }
});
</script>
