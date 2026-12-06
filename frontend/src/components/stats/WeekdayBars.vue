<template>
  <!-- Seven bars, one per weekday (one series, so no legend), Monday or Sunday first as the
       viewer's language usually counts the week. -->
  <div>
    <div class="flex items-end gap-1.5 h-24 border-b border-border" role="img" :aria-label="summary">
      <div
        v-for="w in order"
        :key="w"
        class="relative flex-1 h-full flex flex-col justify-end outline-none"
        tabindex="0"
        @mouseenter="hover = w"
        @mouseleave="hover = null"
        @focus="hover = w"
        @blur="hover = null"
      >
        <div
          class="w-full rounded-t-[4px]"
          :style="{ height: (weekdays[w] || 0) > 0 ? `${Math.max(3, (weekdays[w] / max) * 100)}%` : '0', background: 'var(--viz-seq-4)', opacity: hover === null || hover === w ? 1 : 0.5 }"
        />
        <div
          v-if="hover === w"
          class="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-10 bg-popover text-popover-foreground border border-border rounded-lg shadow-lg px-2.5 py-1.5 text-xs whitespace-nowrap pointer-events-none"
        >
          <span class="font-semibold">{{ name(w, 'long') }}</span>
          <span class="ml-2 font-mono">{{ hoursText(weekdays[w] || 0) }}</span>
        </div>
      </div>
    </div>
    <div class="flex gap-1.5 mt-1.5 text-[10px] text-muted-foreground" aria-hidden="true">
      <span v-for="w in order" :key="w" class="flex-1 text-center">{{ name(w, 'short') }}</span>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { d } from '../../i18n';
import { hoursText } from '../../utils/recap';

const props = defineProps({
  // Seconds per weekday, 0 = Sunday (report.weekdays).
  weekdays: { type: Array, default: () => Array(7).fill(0) }
});

const hover = ref(null);
const max = computed(() => Math.max(1, ...props.weekdays));
// The browser's region decides (en-US starts on Sunday, en-GB on Monday).
function startsSunday() {
  const tag = typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US';
  try {
    const loc = new Intl.Locale(tag);
    const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
    if (info?.firstDay) return info.firstDay === 7;
  } catch { /* older browsers */ }
  return /^(en-US|en-CA|ja|ko|zh|pt-BR|he)/.test(tag);
}
const order = startsSunday() ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
// 2026-01-04 was a Sunday.
const name = (w, weekday) => d(new Date(Date.UTC(2026, 0, 4 + w, 12)), { weekday, timeZone: 'UTC' });
const summary = computed(() => order.map((w) => `${name(w, 'long')}: ${hoursText(props.weekdays[w] || 0)}`).join(', '));
</script>
