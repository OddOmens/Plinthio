<template>
  <!-- Bouncing equaliser bars: decoration for the listening card. -->
  <div class="flex items-end gap-1 h-16" aria-hidden="true">
    <span
      v-for="i in 28"
      :key="i"
      class="wave-bar w-1.5 rounded-full"
      :style="{ background: i % 3 ? '#f9a77d' : '#f3a6c6', animationDelay: `${-((i * 137) % 900)}ms`, animationDuration: `${700 + ((i * 53) % 500)}ms` }"
    />
  </div>
</template>

<style scoped>
.wave-bar {
  height: 100%;
  transform-origin: bottom;
  animation: bounce ease-in-out infinite alternate;
}
@keyframes bounce {
  from { transform: scaleY(0.15); }
  to { transform: scaleY(1); }
}
@media (prefers-reduced-motion: reduce) {
  .wave-bar { animation: none; transform: scaleY(0.5); }
}
</style>
