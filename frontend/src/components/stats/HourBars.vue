<template>
  <!-- 24 bars, one per hour of the day (one series, so no legend). -->
  <div>
    <div class="flex items-end gap-[2px] h-24 border-b border-border" role="img" :aria-label="summary">
      <div
        v-for="(s, h) in hours"
        :key="h"
        class="relative flex-1 h-full flex flex-col justify-end outline-none"
        tabindex="0"
        @mouseenter="hover = h"
        @mouseleave="hover = null"
        @focus="hover = h"
        @blur="hover = null"
      >
        <div
          class="w-full rounded-t-[4px]"
          :style="{ height: s > 0 ? `${Math.max(3, (s / max) * 100)}%` : '0', background: 'var(--viz-seq-3)', opacity: hover === null || hover === h ? 1 : 0.5 }"
        />
        <div
          v-if="hover === h"
          class="absolute bottom-full mb-2 z-10 bg-popover text-popover-foreground border border-border rounded-lg shadow-lg px-2.5 py-1.5 text-xs whitespace-nowrap pointer-events-none"
          :class="h > 12 ? 'right-0' : 'left-0'"
        >
          <span class="font-semibold">{{ hourLabel(h) }}</span>
          <span class="ml-2 font-mono">{{ hoursText(s) }}</span>
        </div>
      </div>
    </div>
    <div class="flex justify-between mt-1.5 text-[10px] text-muted-foreground" aria-hidden="true">
      <span>{{ hourLabel(0) }}</span><span>{{ hourLabel(6) }}</span><span>{{ hourLabel(12) }}</span><span>{{ hourLabel(18) }}</span><span>{{ hourLabel(23) }}</span>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { d } from '../../i18n';
import { hoursText } from '../../utils/recap';

const props = defineProps({
  hours: { type: Array, default: () => Array(24).fill(0) }
});

const hover = ref(null);
const max = computed(() => Math.max(1, ...props.hours));
const hourLabel = (h) => d(new Date(Date.UTC(2026, 0, 1, h)), { hour: 'numeric', timeZone: 'UTC' });
const summary = computed(() => props.hours.map((s, h) => `${hourLabel(h)}: ${hoursText(s)}`).join(', '));
</script>
