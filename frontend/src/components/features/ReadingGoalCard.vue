<template>
  <SettingsCard :title="$t('features.goal.title', { year })" :description="$t('features.goal.description')" :icon="Target">
    <div v-if="data" class="flex flex-col gap-3">
      <div v-if="data.goal.books" class="flex flex-col gap-1.5">
        <div class="flex items-baseline justify-between text-xs">
          <span class="font-semibold text-foreground">{{ $t('features.goal.booksProgress', { done: data.progress.books, goal: data.goal.books }) }}</span>
          <span :class="pace >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'">
            {{ pace >= 0 ? $t('features.goal.ahead', { count: pace }) : $t('features.goal.behind', { count: -pace }) }}
          </span>
        </div>
        <div class="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" :aria-valuenow="data.progress.books" :aria-valuemax="data.goal.books" aria-valuemin="0">
          <div class="h-full bg-primary transition-all" :style="{ width: `${Math.min(100, (data.progress.books / data.goal.books) * 100)}%` }" />
        </div>
      </div>
      <div v-if="data.goal.hours" class="flex flex-col gap-1.5">
        <span class="text-xs font-semibold text-foreground">{{ $t('features.goal.hoursProgress', { done: n(data.progress.hours), goal: n(data.goal.hours) }) }}</span>
        <div class="h-2 rounded-full bg-muted overflow-hidden">
          <div class="h-full bg-sky-500 transition-all" :style="{ width: `${Math.min(100, (data.progress.hours / data.goal.hours) * 100)}%` }" />
        </div>
      </div>
      <p v-if="!data.goal.books && !data.goal.hours" class="text-xs text-muted-foreground">
        {{ $t('features.goal.none', { count: data.progress.books }) }}
      </p>

      <form class="flex flex-wrap items-end gap-2" @submit.prevent="save">
        <label class="flex flex-col gap-1 text-[11px] text-muted-foreground">
          {{ $t('features.goal.booksLabel') }}
          <input v-model.number="books" type="number" min="0" max="10000" class="field w-24" />
        </label>
        <label class="flex flex-col gap-1 text-[11px] text-muted-foreground">
          {{ $t('features.goal.hoursLabel') }}
          <input v-model.number="hours" type="number" min="0" max="8760" step="1" class="field w-24" />
        </label>
        <button type="submit" class="btn btn-primary" :disabled="saving">{{ $t('common.save') }}</button>
      </form>
      <details v-if="data.finished.length" class="text-xs">
        <summary class="cursor-pointer text-muted-foreground">{{ $t('features.goal.finishedList', { count: data.finished.length }) }}</summary>
        <ul class="mt-2 flex flex-col gap-1">
          <li v-for="f in data.finished" :key="f.itemId" class="flex justify-between gap-2">
            <router-link :to="`/title/${f.itemId}`" class="truncate hover:underline text-foreground">{{ f.title }}</router-link>
            <span class="text-muted-foreground flex-shrink-0">{{ formatDate(f.finishedAt) }}</span>
          </li>
        </ul>
      </details>
      <p v-if="error" class="text-xs text-destructive">{{ error }}</p>
    </div>
    <p v-else-if="error" class="text-xs text-destructive">{{ error }}</p>
  </SettingsCard>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { Target } from '@lucide/vue';
import api from '../../api/client';
import { n } from '../../i18n';
import { formatDate } from '../../utils/settingsFormat';
import SettingsCard from '../settings/SettingsCard.vue';
import { errorText } from './ui';

const year = new Date().getFullYear();
const data = ref(null);
const books = ref('');
const hours = ref('');
const saving = ref(false);
const error = ref('');

// Books ahead of (or behind) where the goal would have you by today.
const pace = computed(() => {
  if (!data.value?.expectedByNow && data.value?.expectedByNow !== 0) return 0;
  return Math.round(data.value.progress.books - data.value.expectedByNow);
});

function apply(res) {
  data.value = res.data;
  books.value = res.data.goal.books ?? '';
  hours.value = res.data.goal.hours ?? '';
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    apply(await api.put('/reading/goal', { year, books: books.value || null, hours: hours.value || null }));
  } catch (err) {
    error.value = errorText(err);
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  try {
    apply(await api.get('/reading/goal', { params: { year } }));
  } catch (err) {
    error.value = errorText(err);
  }
});
</script>
