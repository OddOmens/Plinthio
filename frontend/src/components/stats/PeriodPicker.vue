<template>
  <!-- Year / month / all time, plus which year and month. v-model is { period, year, month }. -->
  <div class="flex flex-wrap items-center gap-2">
    <div class="inline-flex rounded-lg border border-border p-0.5 bg-muted/40" role="radiogroup" :aria-label="$t('recap.period.label')">
      <button
        v-for="kind in ['year', 'month', 'all']"
        :key="kind"
        type="button"
        role="radio"
        :aria-checked="String(modelValue.period === kind)"
        class="px-2.5 h-7 rounded-md text-xs font-medium transition"
        :class="modelValue.period === kind ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
        @click="set({ period: kind })"
      >{{ $t(`recap.period.${kind}`) }}</button>
    </div>
    <select
      v-if="modelValue.period !== 'all'"
      :value="modelValue.year"
      class="field w-auto h-8 text-xs"
      :aria-label="$t('recap.period.whichYear')"
      @change="set({ year: Number($event.target.value) })"
    >
      <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}</option>
    </select>
    <select
      v-if="modelValue.period === 'month'"
      :value="modelValue.month"
      class="field w-auto h-8 text-xs"
      :aria-label="$t('recap.period.whichMonth')"
      @change="set({ month: Number($event.target.value) })"
    >
      <option v-for="m in 12" :key="m" :value="m">{{ monthName(`${modelValue.year}-${String(m).padStart(2, '0')}`) }}</option>
    </select>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { monthName } from '../../utils/recap';

const props = defineProps({
  modelValue: { type: Object, required: true },
  years: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:modelValue']);

// Years with play, plus this year, newest first.
const yearOptions = computed(() => {
  const set = new Set([new Date().getFullYear(), ...props.years, props.modelValue.year].filter(Boolean));
  return [...set].sort((a, b) => b - a);
});

const set = (patch) => emit('update:modelValue', { ...props.modelValue, ...patch });
</script>
