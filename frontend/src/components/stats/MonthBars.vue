<template>
  <!-- Stacked bars, one per month: watched / listened / read hours. Hover or focus a month for
       its numbers; the table below carries the same figures for screen readers. -->
  <div>
    <div class="flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs text-muted-foreground">
      <span v-for="cat in CATEGORIES" :key="cat" class="inline-flex items-center gap-1.5">
        <span class="w-2.5 h-2.5 rounded-sm" :style="{ background: categoryColor(cat) }" aria-hidden="true" />
        {{ $t(`recap.categories.${cat}`) }}
      </span>
    </div>
    <div class="relative" aria-hidden="true">
      <div class="flex items-end gap-1 sm:gap-1.5 h-40 border-b border-border">
        <div
          v-for="(m, i) in months"
          :key="m.month"
          class="relative flex-1 h-full flex flex-col justify-end cursor-default outline-none"
          tabindex="0"
          @mouseenter="hover = i"
          @mouseleave="hover = null"
          @focus="hover = i"
          @blur="hover = null"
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
            :class="i > months.length / 2 ? 'right-0' : 'left-0'"
          >
            <p class="font-semibold mb-1">{{ label(m.month, true) }}</p>
            <p v-for="cat in CATEGORIES" :key="cat" class="flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-sm" :style="{ background: categoryColor(cat) }" />
              <span class="text-muted-foreground">{{ $t(`recap.categories.${cat}`) }}</span>
              <span class="ml-auto pl-3 font-mono">{{ hoursText(m[cat]) }}</span>
            </p>
          </div>
        </div>
      </div>
      <div class="flex gap-1 sm:gap-1.5 mt-1.5">
        <span v-for="(m, i) in months" :key="m.month" class="flex-1 text-center text-[10px] text-muted-foreground truncate">
          {{ months.length > 12 && i % 3 ? '' : label(m.month) }}
        </span>
      </div>
    </div>
    <table class="sr-only">
      <caption>{{ $t('recap.charts.tableCaption') }}</caption>
      <thead>
        <tr>
          <th scope="col">{{ $t('recap.charts.month') }}</th>
          <th v-for="cat in CATEGORIES" :key="cat" scope="col">{{ $t(`recap.categories.${cat}`) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="m in months" :key="m.month">
          <th scope="row">{{ label(m.month, true) }}</th>
          <td v-for="cat in CATEGORIES" :key="cat">{{ hoursText(m[cat]) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { CATEGORIES, categoryColor, hoursText, monthName, monthShort } from '../../utils/recap';

const props = defineProps({
  months: { type: Array, default: () => [] }
});

const hover = ref(null);
const total = (m) => CATEGORIES.reduce((a, c) => a + (m[c] || 0), 0);
const max = computed(() => Math.max(1, ...props.months.map(total)));
const pct = (v) => (v > 0 ? Math.max(2, (v / max.value) * 100) : 0);
const label = (key, long = false) => (long ? monthName(key, props.months.length > 12) : monthShort(key));
</script>
