<template>
  <!-- One burst of confetti falling from the top (none with reduced motion). -->
  <div class="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
    <span v-for="p in pieces" :key="p.id" class="confetti absolute top-0" :style="p.style" />
  </div>
</template>

<script setup>
const COLORS = ['#84b9f3', '#f9a77d', '#5fd9bd', '#f7c75a', '#f3a6c6', '#ffffff'];
// Seeded so the pattern is the same each time (no Math.random in render).
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pieces = Array.from({ length: 70 }, (_, id) => ({
  id,
  style: {
    left: `${rand() * 100}%`,
    width: `${6 + rand() * 6}px`,
    height: `${10 + rand() * 8}px`,
    background: COLORS[id % COLORS.length],
    borderRadius: id % 4 === 0 ? '999px' : '2px',
    animationDelay: `${rand() * 0.9}s`,
    animationDuration: `${2.4 + rand() * 1.8}s`,
    '--drift': `${(rand() - 0.5) * 160}px`,
    '--spin': `${(rand() - 0.5) * 1080}deg`
  }
}));
</script>

<style scoped>
.confetti {
  opacity: 0;
  animation: fall cubic-bezier(.25, .6, .45, 1) both;
}
@keyframes fall {
  0% { opacity: 1; transform: translate3d(0, -20px, 0) rotate(0); }
  85% { opacity: 1; }
  100% { opacity: 0; transform: translate3d(var(--drift), 105vh, 0) rotate(var(--spin)); }
}
@media (prefers-reduced-motion: reduce) {
  .confetti { display: none; }
}
</style>
