<template>
  <!-- The Stats filter bar. v-model is { period: day|month|year|range|all, year, month, day,
       start, end } (utils/recap.js). Quick picks, a view-by switch with the exact date, and
       previous / next. The default slot sits at the end of the first row (Customize). -->
  <div class="flex flex-col gap-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <div class="inline-flex rounded-lg border border-border p-0.5 bg-muted/40" role="radiogroup" :aria-label="$t('recap.period.label')">
        <button
          v-for="kind in KINDS"
          :key="kind"
          type="button"
          role="radio"
          :aria-checked="String(modelValue.period === kind)"
          class="px-2.5 h-7 rounded-md text-xs font-medium whitespace-nowrap transition"
          :class="modelValue.period === kind ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
          @click="setKind(kind)"
        >{{ $t(`recap.period.${kind}`) }}</button>
      </div>

      <div v-if="modelValue.period !== 'all'" class="flex items-center gap-1 min-w-0 max-w-full">
        <button type="button" class="btn btn-secondary btn-icon h-8 w-8" :aria-label="$t('recap.period.previous')" :title="$t('recap.period.previous')" @click="step(-1)">
          <ChevronLeft class="w-4 h-4" />
        </button>

        <input
          v-if="modelValue.period === 'day'"
          type="date"
          class="field field-sm w-auto"
          :value="dayValue"
          :max="today"
          :aria-label="$t('recap.period.whichDay')"
          @change="pickDay($event.target.value)"
        />
        <template v-else-if="modelValue.period === 'range'">
          <input type="date" class="field field-sm w-auto min-w-0 flex-1 sm:flex-none" :value="modelValue.start" :max="modelValue.end || today" :aria-label="$t('recap.period.from')" @change="pickRange('start', $event.target.value)" />
          <span class="text-xs text-muted-foreground" aria-hidden="true">–</span>
          <input type="date" class="field field-sm w-auto min-w-0 flex-1 sm:flex-none" :value="modelValue.end" :min="modelValue.start" :aria-label="$t('recap.period.to')" @change="pickRange('end', $event.target.value)" />
        </template>
        <template v-else>
          <select
            v-if="modelValue.period === 'month'"
            :value="modelValue.month"
            class="field field-sm w-auto"
            :aria-label="$t('recap.period.whichMonth')"
            @change="set({ month: Number($event.target.value) })"
          >
            <option v-for="m in 12" :key="m" :value="m">{{ monthName(`${modelValue.year}-${String(m).padStart(2, '0')}`) }}</option>
          </select>
          <select
            :value="modelValue.year"
            class="field field-sm w-auto"
            :aria-label="$t('recap.period.whichYear')"
            @change="set({ year: Number($event.target.value) })"
          >
            <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}</option>
          </select>
        </template>

        <button type="button" class="btn btn-secondary btn-icon h-8 w-8" :disabled="atEnd" :aria-label="$t('recap.period.next')" :title="$t('recap.period.next')" @click="step(1)">
          <ChevronRight class="w-4 h-4" />
        </button>
      </div>

      <div class="flex items-center gap-2 ml-auto">
        <slot />
      </div>
    </div>

    <div class="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5" role="group" :aria-label="$t('recap.period.quick')">
      <button
        v-for="key in QUICK"
        :key="key"
        type="button"
        class="px-3 h-7 rounded-lg text-xs font-medium border transition whitespace-nowrap flex-shrink-0"
        :class="active === key ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted/50'"
        :aria-pressed="String(active === key)"
        @click="emit('update:modelValue', presetPeriod(key))"
      >{{ $t(`recap.period.presets.${key}`) }}</button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { monthName, presetPeriod, samePeriod, shiftPeriod, periodEndsAfterToday, isoDay } from '../../utils/recap';

const props = defineProps({
  modelValue: { type: Object, required: true },
  years: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:modelValue']);

const KINDS = ['day', 'month', 'year', 'range', 'all'];
const QUICK = ['today', 'last7', 'last30', 'thisMonth', 'thisYear', 'all'];

const today = isoDay(new Date());

// Years with play, plus this year, newest first.
const yearOptions = computed(() => {
  const set = new Set([new Date().getFullYear(), ...props.years, props.modelValue.year].filter(Boolean));
  return [...set].sort((a, b) => b - a);
});

const active = computed(() => QUICK.find((key) => samePeriod(presetPeriod(key), props.modelValue)) || null);
const atEnd = computed(() => periodEndsAfterToday(props.modelValue));
const dayValue = computed(() => {
  const { year, month, day } = props.modelValue;
  return year && month && day ? isoDay(new Date(year, month - 1, day)) : today;
});

const set = (patch) => emit('update:modelValue', { ...props.modelValue, ...patch });
const step = (dir) => emit('update:modelValue', shiftPeriod(props.modelValue, dir));

// Switching the view keeps the date in focus: a month shows the month of the chosen day,
// a range starts as the current view's span.
function setKind(kind) {
  const p = props.modelValue;
  if (kind === p.period) return;
  if (kind === 'range') {
    const span = rangeOf(p);
    set({ period: 'range', ...span });
  } else {
    const now = new Date();
    const keep = p.period === 'range' && p.end ? new Date(`${p.end}T12:00:00`) : null;
    set({
      period: kind,
      year: keep ? keep.getFullYear() : p.year || now.getFullYear(),
      month: keep ? keep.getMonth() + 1 : p.month || now.getMonth() + 1,
      day: keep ? keep.getDate() : Math.min(p.day || now.getDate(), new Date(p.year || now.getFullYear(), p.month || now.getMonth() + 1, 0).getDate())
    });
  }
}

function rangeOf(p) {
  const now = new Date();
  if (p.period === 'day') {
    const d = isoDay(new Date(p.year, p.month - 1, p.day));
    return { start: d, end: d };
  }
  if (p.period === 'month') return { start: isoDay(new Date(p.year, p.month - 1, 1)), end: isoDay(new Date(p.year, p.month, 0)) };
  if (p.period === 'year') return { start: `${p.year}-01-01`, end: `${p.year}-12-31` };
  return { start: isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)), end: today };
}

function pickDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const [year, month, day] = value.split('-').map(Number);
  set({ year, month, day });
}

function pickRange(which, value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const next = { ...props.modelValue, [which]: value };
  // Keep start ≤ end by moving the other end.
  if (next.start > next.end) {
    if (which === 'start') next.end = value;
    else next.start = value;
  }
  emit('update:modelValue', next);
}
</script>
