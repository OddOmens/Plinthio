<template>
  <!-- A number that counts up from zero when it appears (at once with reduced motion). -->
  <span>{{ format(shown) }}</span>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';

const props = defineProps({
  value: { type: Number, default: 0 },
  format: { type: Function, default: (v) => String(Math.round(v)) },
  duration: { type: Number, default: 1400 },
  delay: { type: Number, default: 0 }
});

const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const shown = ref(reduced ? props.value : 0);
let frame = 0;
let timer = 0;

function run() {
  cancelAnimationFrame(frame);
  if (reduced) { shown.value = props.value; return; }
  const start = performance.now();
  const target = props.value;
  const tick = (now) => {
    const t = Math.min(1, (now - start) / props.duration);
    const eased = 1 - Math.pow(1 - t, 3);
    shown.value = target * eased;
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

onMounted(() => { timer = setTimeout(run, props.delay); });
watch(() => props.value, run);
onBeforeUnmount(() => { cancelAnimationFrame(frame); clearTimeout(timer); });
</script>
