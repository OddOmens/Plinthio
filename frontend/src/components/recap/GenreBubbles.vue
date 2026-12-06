<template>
  <!-- Top genres as bubbles sized by time (area ∝ hours), popping in one after another. -->
  <div class="flex flex-wrap items-center justify-center gap-3 py-4">
    <div
      v-for="(g, i) in bubbles"
      :key="g.key"
      class="bubble rounded-full flex flex-col items-center justify-center text-center px-2 shadow-lg"
      :style="{ width: `${g.size}px`, height: `${g.size}px`, background: g.color, animationDelay: `${150 + i * 140}ms` }"
    >
      <span class="font-black leading-tight text-[#0b0b0f] break-words" :style="{ fontSize: `${Math.max(11, g.size / 7)}px` }">{{ g.title }}</span>
      <span v-if="g.size > 90" class="text-[11px] font-semibold text-[#0b0b0f]/70 mt-0.5">{{ hoursText(g.seconds) }}</span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { hoursText } from '../../utils/recap';

const props = defineProps({
  genres: { type: Array, default: () => [] }
});

// Light steps of the chart hues: dark text on them stays readable.
const COLORS = ['#84b9f3', '#f9a77d', '#5fd9bd', '#f7c75a', '#f3a6c6', '#9fd98a'];

const bubbles = computed(() => {
  const list = props.genres.slice(0, 6);
  const max = Math.max(1, ...list.map((g) => g.seconds));
  return list.map((g, i) => ({
    ...g,
    size: Math.round(64 + 106 * Math.sqrt(g.seconds / max)),
    color: COLORS[i % COLORS.length]
  }));
});
</script>

<style scoped>
.bubble { animation: pop 0.55s cubic-bezier(.34, 1.56, .64, 1) both; }
@keyframes pop {
  from { transform: scale(0); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .bubble { animation: none; }
}
</style>
