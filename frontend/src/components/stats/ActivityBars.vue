<template>
  <!-- Stacked bars, one per month or day (`unit`): watched / listened / read hours. Hover or
       focus a bar for its numbers, click it to open that month or day (`pick`). The table
       below carries the same figures for screen readers. -->
  <div>
    <div class="flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs text-muted-foreground">
      <span v-for="cat in CATEGORIES" :key="cat" class="inline-flex items-center gap-1.5">
        <span class="w-2.5 h-2.5 rounded-sm" :style="{ background: categoryColor(cat) }" aria-hidden="true" />
        {{ $t(`recap.categories.${cat}`) }}
      </span>
    </div>
    <div class="relative" aria-hidden="true">
      <div class="flex items-end h-40 border-b border-border" :class="gap">
        <div
          v-for="(m, i) in bars"
          :key="m.key"
          class="relative flex-1 min-w-0 h-full flex flex-col justify-end outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-[4px]"
          :class="pickable ? 'cursor-pointer' : 'cursor-default'"
          tabindex="0"
          @mouseenter="hover = i"
          @mouseleave="hover = null"
          @focus="hover = i"
          @blur="hover = null"
          @click="pickable && emit('pick', m.key)"
          @keydown.enter="pickable && emit('pick', m.key)"
        >
          <div class="flex flex-col-reverse gap-[2px] rounded-t-[4px] overflow-hidden" :style="{ height: `${pct(total(m))}%` }">
            <div
              v-for="cat in CATEGORIES"
              v-show="m[cat] > 0"
              :key="cat"
              class="w-full"
              :style="{ background: categoryColor(cat), flexGrow: m[cat], flexBasis: 0, minHeight: '2px', opacity: hover === null || hover === i ? 1 : 0.45 }"
            />
          </div>
          <div
            v-if="hover === i"
            class="absolute bottom-full mb-2 z-10 bg-popover text-popover-foreground border border-border rounded-lg shadow-lg px-3 py-2 text-xs whitespace-nowrap pointer-events-none"
            :class="i > bars.length / 2 ? 'right-0' : 'left-0'"
          >
            <p class="font-semibold mb-1">{{ label(m.key, true) }}</p>
            <p v-for="cat in CATEGORIES" :key="cat" class="flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-sm" :style="{ background: categoryColor(cat) }" />
              <span class="text-muted-foreground">{{ $t(`recap.categories.${cat}`) }}</span>
              <span class="ml-auto pl-3 font-mono">{{ hoursText(m[cat]) }}</span>
            </p>
          </div>
        </div>
      </div>
      <div class="flex mt-1.5" :class="gap">
        <span v-for="(m, i) in bars" :key="m.key" class="flex-1 min-w-0 text-center text-[10px] text-muted-foreground overflow-visible whitespace-nowrap">
          {{ i % labelEvery ? '' : label(m.key) }}
        </span>
      </div>
    </div>
    <div class="sr-only">
    <table>
      <caption>{{ unit === 'day' ? $t('recap.charts.tableCaptionDays') : $t('recap.charts.tableCaption') }}</caption>
      <thead>
        <tr>
          <th scope="col">{{ unit === 'day' ? $t('recap.charts.day') : $t('recap.charts.month') }}</th>
          <th v-for="cat in CATEGORIES" :key="cat" scope="col">{{ $t(`recap.categories.${cat}`) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="m in bars" :key="m.key">
          <th scope="row">{{ label(m.key, true) }}</th>
          <td v-for="cat in CATEGORIES" :key="cat">{{ hoursText(m[cat]) }}</td>
        </tr>
      </tbody>
    </table>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { d } from '../../i18n';
import { CATEGORIES, categoryColor, hoursText, monthName, monthShort, dayName } from '../../utils/recap';

const props = defineProps({
  // [{ key: 'YYYY-MM' or 'YYYY-MM-DD', watch, listen, read }] (seconds)
  bars: { type: Array, default: () => [] },
  unit: { type: String, default: 'month' },
  pickable: { type: Boolean, default: false }
});
const emit = defineEmits(['pick']);

const hover = ref(null);
const total = (m) => CATEGORIES.reduce((a, c) => a + (m[c] || 0), 0);
const max = computed(() => Math.max(1, ...props.bars.map(total)));
const pct = (v) => (v > 0 ? Math.max(2, (v / max.value) * 100) : 0);
const gap = computed(() => (props.bars.length > 40 ? 'gap-px' : props.bars.length > 14 ? 'gap-[2px]' : 'gap-1 sm:gap-1.5'));
// Enough labels to read, never crowded.
const labelEvery = computed(() => {
  const n = props.bars.length;
  if (props.unit === 'day') return n <= 10 ? 1 : n <= 31 ? 5 : n <= 62 ? 7 : Math.ceil(n / 10);
  return n <= 12 ? 1 : n <= 36 ? 3 : 12;
});
function label(key, long = false) {
  if (props.unit === 'day') {
    if (long) return dayName(key);
    const [y, m, day] = key.split('-').map(Number);
    return d(new Date(Date.UTC(y, m - 1, day, 12)), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  return long ? monthName(key, props.bars.length > 12) : monthShort(key);
}
</script>
