<template>
  <!-- The headline figures of one report (services/statsReport.js) as tiles. `compact` keeps
       the first five (the server's figures). -->
  <div class="space-y-3">
    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
      <div v-for="tile in tiles" :key="tile.key" class="bg-muted/30 border border-border rounded-xl p-3.5 flex flex-col gap-1 min-w-0">
        <span class="text-xs text-muted-foreground flex items-center gap-1.5">
          <span v-if="tile.color" class="w-2.5 h-2.5 rounded-sm" :style="{ background: tile.color }" aria-hidden="true" />
          <component v-else :is="tile.icon" class="w-3.5 h-3.5" />
          {{ tile.label }}
        </span>
        <span class="text-xl font-bold font-mono text-foreground truncate">{{ tile.value }}</span>
      </div>
    </div>
    <p v-if="report.totals.estimatedShare > 0" class="text-xs text-muted-foreground flex items-start gap-1.5">
      <Info class="w-3.5 h-3.5 mt-px flex-shrink-0" />
      {{ $t('recap.estimated', { percent: n(report.totals.estimatedShare, { style: 'percent' }) }) }}
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { CheckCircle, CalendarDays, Flame, BookOpen, Info, Clock } from '@lucide/vue';
import { t, n } from '../../i18n';
import { categoryColor, hoursText, countText } from '../../utils/recap';

const props = defineProps({
  report: { type: Object, required: true },
  compact: { type: Boolean, default: false }
});

const tiles = computed(() => {
  const r = props.report;
  const list = [
    { key: 'total', label: t('recap.tiles.total'), icon: Clock, value: hoursText(r.totals.seconds) },
    { key: 'watch', label: t('recap.tiles.watched'), color: categoryColor('watch'), value: hoursText(r.totals.watchSeconds) },
    { key: 'listen', label: t('recap.tiles.listened'), color: categoryColor('listen'), value: hoursText(r.totals.listenSeconds) },
    { key: 'read', label: t('recap.tiles.read'), color: categoryColor('read'), value: hoursText(r.totals.readSeconds) },
    { key: 'pages', label: t('recap.tiles.pages'), icon: BookOpen, value: n(r.totals.pages || 0) },
    { key: 'finished', label: t('recap.tiles.finished'), icon: CheckCircle, value: n(r.totals.finishes || 0) },
    { key: 'days', label: t('recap.tiles.activeDays'), icon: CalendarDays, value: n(r.activeDays || 0) },
    { key: 'streak', label: t('recap.tiles.streak'), icon: Flame, value: countText('days', r.streak?.longest || 0) }
  ];
  if (props.compact) return list.slice(0, 6);
  // A single day has no streak or day count worth a tile.
  if (r.period?.kind === 'day') return list.filter((x) => !['days', 'streak'].includes(x.key));
  return list;
});
</script>
