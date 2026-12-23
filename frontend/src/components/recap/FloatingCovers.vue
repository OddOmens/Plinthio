<template>
  <!-- Covers drifting behind a card: decoration only. -->
  <div class="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
    <img
      v-for="(c, i) in placed"
      :key="c.item.id + i"
      :src="coverUrl(c.item, { width: 200 })"
      alt=""
      decoding="async"
      class="absolute rounded-xl shadow-2xl object-cover floating-cover"
      :style="c.style"
      @error="($event.target.style.display = 'none')"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { coverUrl } from '../../utils/cover';

const props = defineProps({
  // Titles as coverUrl() takes them: { id, updated_at }.
  items: { type: Array, default: () => [] },
  opacity: { type: Number, default: 0.22 }
});

// Fixed spots around the edges so text in the middle stays readable.
const SPOTS = [
  [4, 8, -12], [72, 4, 10], [86, 40, -6], [-16, 50, 8], [10, 78, -9], [70, 74, 12], [40, -6, 4], [44, 88, -4]
];

const placed = computed(() => props.items.filter((item) => item?.id).slice(0, SPOTS.length).map((item, i) => {
  const [x, y, rot] = SPOTS[i];
  return {
    item,
    style: {
      left: `${x}%`,
      top: `${y}%`,
      width: `${88 + (i % 3) * 22}px`,
      aspectRatio: '2 / 3',
      opacity: props.opacity,
      '--rot': `${rot}deg`,
      animationDelay: `${-i * 1.7}s`,
      animationDuration: `${11 + (i % 4) * 2}s`
    }
  };
}));
</script>

<style scoped>
.floating-cover {
  transform: rotate(var(--rot));
  animation: drift ease-in-out infinite alternate;
  will-change: transform;
}
@keyframes drift {
  from { transform: translateY(-10px) rotate(var(--rot)); }
  to { transform: translateY(14px) rotate(calc(var(--rot) * -0.6)); }
}
@media (prefers-reduced-motion: reduce) {
  .floating-cover { animation: none; }
}
</style>
