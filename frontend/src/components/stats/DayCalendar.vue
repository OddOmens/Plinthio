<template>
  <!-- Every day of the period as a square, weeks in columns, shaded by time spent (one-hue
       ramp, five steps by quantile so one marathon day doesn't wash out the rest). -->
  <div>
    <div class="overflow-x-auto pb-1">
      <div class="inline-grid grid-flow-col gap-[3px]" style="grid-template-rows: repeat(7, 11px)">
        <template v-for="(cell, i) in cells" :key="i">
          <div
            v-if="cell"
            class="w-[11px] h-[11px] rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :class="pickable && cell.seconds ? 'cursor-pointer hover:ring-1 hover:ring-foreground/40' : ''"
            :style="{ background: cell.level ? `var(--viz-seq-${cell.level})` : 'hsl(var(--muted))' }"
            @click="pickable && cell.seconds && emit('pick', cell.date)"
            :title="`${dayName(cell.date)}: ${cell.seconds ? hoursText(cell.seconds) : $t('recap.charts.noPlay')}`"
          />
          <div v-else class="w-[11px] h-[11px]" />
        </template>
      </div>
    </div>
    <div class="flex items-center gap-1.5 mt-2 text-[10px] text-muted-foreground" aria-hidden="true">
      {{ $t('recap.charts.less') }}
      <span class="w-[11px] h-[11px] rounded-[2px]" style="background: hsl(var(--muted))" />
      <span v-for="l in 5" :key="l" class="w-[11px] h-[11px] rounded-[2px]" :style="{ background: `var(--viz-seq-${l})` }" />
      {{ $t('recap.charts.more') }}
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { dayName, hoursText } from '../../utils/recap';

const props = defineProps({
  days: { type: Array, default: () => [] },
  // Local dates 'YYYY-MM-DD', inclusive.
  from: { type: String, required: true },
  to: { type: String, required: true },
  // Clicking a day with play emits pick('YYYY-MM-DD').
  pickable: { type: Boolean, default: false }
});
const emit = defineEmits(['pick']);

const cells = computed(() => {
  const byDate = new Map(props.days.map((d) => [d.date, d.seconds]));
  const values = props.days.map((d) => d.seconds).filter((s) => s > 0).sort((a, b) => a - b);
  const cut = (q) => values[Math.min(values.length - 1, Math.floor(q * values.length))] || 0;
  const steps = [cut(0.2), cut(0.4), cut(0.6), cut(0.8)];
  const level = (s) => (s <= 0 ? 0 : 1 + steps.filter((c) => s > c).length);

  const out = [];
  const start = new Date(`${props.from}T00:00:00Z`);
  const end = new Date(`${props.to}T00:00:00Z`);
  // Pad to Sunday so rows line up with weekdays.
  for (let i = 0; i < start.getUTCDay(); i++) out.push(null);
  for (let t = start.getTime(); t <= end.getTime(); t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10);
    const seconds = byDate.get(date) || 0;
    out.push({ date, seconds, level: level(seconds) });
  }
  return out;
});
</script>
