<template>
  <!-- One report (services/statsReport.js) as tiles, charts and top lists. Used by
       Settings → Stats (your own, and the server's) and Admin → Stats. -->
  <div class="space-y-4">
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div v-for="tile in tiles" :key="tile.key" class="bg-card border border-border rounded-xl p-4 flex flex-col gap-1">
        <span class="text-xs text-muted-foreground flex items-center gap-1.5">
          <span v-if="tile.color" class="w-2.5 h-2.5 rounded-sm" :style="{ background: tile.color }" aria-hidden="true" />
          <component v-else :is="tile.icon" class="w-3.5 h-3.5" />
          {{ tile.label }}
        </span>
        <span class="text-xl font-bold font-mono text-foreground">{{ tile.value }}</span>
        <span v-if="tile.sub" class="text-[11px] text-muted-foreground">{{ tile.sub }}</span>
      </div>
    </div>

    <p v-if="report.totals.estimatedShare > 0" class="text-xs text-muted-foreground flex items-start gap-1.5">
      <Info class="w-3.5 h-3.5 mt-px flex-shrink-0" />
      {{ $t('recap.estimated', { percent: n(report.totals.estimatedShare, { style: 'percent' }) }) }}
    </p>

    <template v-if="!compact">
      <SettingsCard v-if="report.months?.length > 1" :title="$t('recap.charts.byMonth')" :description="$t('recap.charts.byMonthDesc')">
        <MonthBars :months="report.months" />
      </SettingsCard>

      <SettingsCard v-if="calendar" :title="$t('recap.charts.calendar')" :description="$t('recap.charts.calendarDesc')">
        <DayCalendar :days="report.days || []" :from="calendar.from" :to="calendar.to" />
      </SettingsCard>

      <SettingsCard v-if="report.hours" :title="$t('recap.charts.byHour')" :description="$t('recap.charts.byHourDesc')">
        <HourBars :hours="report.hours" />
      </SettingsCard>

      <SettingsCard v-if="topLists.length" :title="$t('recap.top.title')">
        <div class="grid sm:grid-cols-2 gap-x-8 gap-y-6">
          <TopList
            v-for="list in topLists"
            :key="list.key"
            :title="$t(`recap.top.${list.key}`)"
            :entries="list.entries"
            :covers="list.covers"
            :link="linkTitles"
          />
        </div>
      </SettingsCard>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { CheckCircle, CalendarDays, Flame, BookOpen, Info } from '@lucide/vue';
import { t, n } from '../../i18n';
import { categoryColor, hoursText, countText } from '../../utils/recap';
import SettingsCard from '../settings/SettingsCard.vue';
import MonthBars from './MonthBars.vue';
import HourBars from './HourBars.vue';
import DayCalendar from './DayCalendar.vue';
import TopList from './TopList.vue';

const props = defineProps({
  report: { type: Object, required: true },
  // Tiles only (the server's figures next to your own).
  compact: { type: Boolean, default: false },
  linkTitles: { type: Boolean, default: true }
});

const tiles = computed(() => {
  const r = props.report;
  const list = [
    { key: 'watch', label: t('recap.tiles.watched'), color: categoryColor('watch'), value: hoursText(r.totals.watchSeconds) },
    { key: 'listen', label: t('recap.tiles.listened'), color: categoryColor('listen'), value: hoursText(r.totals.listenSeconds) },
    { key: 'read', label: t('recap.tiles.read'), color: categoryColor('read'), value: hoursText(r.totals.readSeconds) },
    { key: 'pages', label: t('recap.tiles.pages'), icon: BookOpen, value: n(r.totals.pages || 0) },
    { key: 'finished', label: t('recap.tiles.finished'), icon: CheckCircle, value: n(r.totals.finishes || 0) },
    { key: 'days', label: t('recap.tiles.activeDays'), icon: CalendarDays, value: n(r.activeDays || 0) },
    { key: 'streak', label: t('recap.tiles.streak'), icon: Flame, value: countText('days', r.streak?.longest || 0) }
  ];
  if (props.compact) return list.slice(0, 5);
  return list;
});

const calendar = computed(() => {
  const p = props.report.period;
  if (!p || !props.report.days) return null;
  if (p.kind === 'year') return { from: `${p.year}-01-01`, to: `${p.year}-12-31` };
  if (p.kind === 'month') {
    const last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
    const mm = String(p.month).padStart(2, '0');
    return { from: `${p.year}-${mm}-01`, to: `${p.year}-${mm}-${last}` };
  }
  return null;
});

const topLists = computed(() => {
  const top = props.report.top || {};
  return ['shows', 'movies', 'audiobooks', 'books', 'manga', 'authors', 'genres']
    .map((key) => ({ key, entries: top[key] || [], covers: !['authors', 'genres'].includes(key) }))
    .filter((l) => l.entries.length);
});
</script>
