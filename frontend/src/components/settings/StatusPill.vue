<template>
  <!-- A short state beside a setting's title: "On", "Custom key", "VAAPI". Green when `on`. -->
  <span
    :class="[
      'flex-shrink-0 text-[11px] font-mono uppercase tracking-wide px-2 py-0.5 rounded-full border',
      on ? 'text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10' : 'text-muted-foreground border-border bg-muted/40'
    ]"
  ><slot /></span>
</template>

<script setup>
defineProps({
  on: { type: Boolean, default: false }
});
</script>
