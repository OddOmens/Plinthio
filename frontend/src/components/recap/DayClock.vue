<template>
  <!-- 24 bars around a dial, one per hour of the day (midnight at the top), growing outwards. -->
  <div class="relative w-64 h-64 sm:w-72 sm:h-72 mx-auto">
    <svg viewBox="-110 -110 220 220" class="w-full h-full overflow-visible" role="img" :aria-label="summary">
      <circle r="44" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1" />
      <g v-for="(s, h) in hours" :key="h" :transform="`rotate(${h * 15})`">
        <rect
          x="-4"
          :y="-48 - len(s)"
          width="8"
          :height="Math.max(2, len(s))"
          rx="4"
          class="clock-bar"
          :fill="h === peak ? '#f7c75a' : 'rgba(255,255,255,0.75)'"
          :style="{ animationDelay: `${200 + h * 35}ms` }"
        />
      </g>
      <text v-for="m in marks" :key="m.h" :x="m.x" :y="m.y" text-anchor="middle" dominant-baseline="middle" class="fill-white/50" style="font-size: 9px">{{ m.label }}</text>
    </svg>
    <div class="absolute inset-0 flex items-center justify-center">
      <component :is="icon" class="w-8 h-8 text-[#f7c75a]" />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Sunrise, Sun, Sunset, Moon } from '@lucide/vue';
import { d } from '../../i18n';
import { hoursText } from '../../utils/recap';

const props = defineProps({
  hours: { type: Array, default: () => Array(24).fill(0) },
  part: { type: String, default: 'evening' }
});

const max = computed(() => Math.max(1, ...props.hours));
const len = (s) => (s > 0 ? 6 + (s / max.value) * 52 : 0);
const peak = computed(() => props.hours.indexOf(Math.max(...props.hours)));
const icon = computed(() => ({ morning: Sunrise, afternoon: Sun, evening: Sunset, night: Moon }[props.part] || Sun));
const hourLabel = (h) => d(new Date(Date.UTC(2026, 0, 1, h)), { hour: 'numeric', timeZone: 'UTC' });
const marks = computed(() => [0, 6, 12, 18].map((h) => {
  const a = (h * 15 - 90) * (Math.PI / 180);
  return { h, x: Math.cos(a) * 30, y: Math.sin(a) * 30, label: hourLabel(h) };
}));
const summary = computed(() => props.hours.map((s, h) => `${hourLabel(h)}: ${hoursText(s)}`).join(', '));
</script>

<style scoped>
.clock-bar {
  transform-box: fill-box;
  transform-origin: bottom;
  animation: grow 0.6s cubic-bezier(.2, .8, .2, 1) both;
}
@keyframes grow {
  from { transform: scaleY(0); }
  to { transform: scaleY(1); }
}
@media (prefers-reduced-motion: reduce) {
  .clock-bar { animation: none; }
}
</style>
