<template>
  <!-- Your share of the server's total as a ring that fills in. -->
  <div class="relative w-48 h-48 mx-auto">
    <svg viewBox="0 0 120 120" class="w-full h-full -rotate-90" aria-hidden="true">
      <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="14" />
      <circle
        cx="60" cy="60" r="50" fill="none" stroke="#5fd9bd" stroke-width="14" stroke-linecap="round"
        :stroke-dasharray="`${C} ${C}`"
        :stroke-dashoffset="offset"
        class="ring"
      />
    </svg>
    <div class="absolute inset-0 flex flex-col items-center justify-center">
      <CountUp :value="share" :format="(v) => n(v, { style: 'percent', maximumFractionDigits: v < 0.1 ? 1 : 0 })" class="text-3xl font-black" />
      <span class="text-xs text-white/60 mt-0.5">{{ label }}</span>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { n } from '../../i18n';
import CountUp from './CountUp.vue';

const props = defineProps({
  share: { type: Number, default: 0 },
  label: { type: String, default: '' }
});

const C = 2 * Math.PI * 50;
const drawn = ref(0);
const offset = computed(() => C * (1 - Math.min(1, Math.max(0, drawn.value))));
onMounted(() => requestAnimationFrame(() => { drawn.value = props.share; }));
</script>

<style scoped>
.ring { transition: stroke-dashoffset 1.4s cubic-bezier(.2, .8, .2, 1) 0.2s; }
@media (prefers-reduced-motion: reduce) {
  .ring { transition: none; }
}
</style>
