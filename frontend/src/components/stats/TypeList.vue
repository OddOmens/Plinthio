<template>
  <!-- One row per media type with play: time (as a share of the period), pages, finishes and
       titles. Colour is the watch / listen / read category; the name always sits beside it. -->
  <ul class="space-y-3">
    <li v-for="row in rows" :key="row.type" class="min-w-0">
      <div class="flex items-baseline gap-2 text-sm">
        <span class="w-2.5 h-2.5 rounded-sm flex-shrink-0 self-center" :style="{ background: categoryColor(row.cat) }" aria-hidden="true" />
        <span class="font-medium text-foreground truncate">{{ mediaTypeLabel(row.type) }}</span>
        <span class="ml-auto font-mono text-xs text-foreground whitespace-nowrap">{{ hoursText(row.seconds) }}</span>
      </div>
      <div class="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
        <div class="h-full rounded-full" :style="{ width: `${row.share * 100}%`, background: categoryColor(row.cat) }" />
      </div>
      <p class="mt-1 text-[11px] text-muted-foreground">
        <template v-if="row.type === 'music'">
          {{ [$t('music.count.songs', { count: row.titles, value: n(row.titles) }), row.finishes ? $t('music.count.plays', { count: row.finishes, value: n(row.finishes) }) : null].filter(Boolean).join(' · ') }}
        </template>
        <template v-else>
          {{ [countText('titles', row.titles), row.pages ? countText('pages', row.pages) : null, row.finishes ? $t('recap.types.finished', { count: row.finishes, value: n(row.finishes) }) : null].filter(Boolean).join(' · ') }}
        </template>
      </p>
    </li>
  </ul>
</template>

<script setup>
import { computed } from 'vue';
import { n } from '../../i18n';
import { categoryColor, hoursText, countText } from '../../utils/recap';
import { MEDIA_TYPE_ORDER, mediaTypeLabel } from '../../utils/settingsFormat';

const props = defineProps({
  // report.byType
  byType: { type: Object, default: () => ({}) }
});

const CAT = { movie: 'watch', show: 'watch', anime: 'watch', audiobook: 'listen', podcast: 'listen', music: 'listen', book: 'read', manga: 'read' };

const rows = computed(() => {
  const list = MEDIA_TYPE_ORDER
    .map((type) => ({ type, cat: CAT[type], ...(props.byType[type] || {}) }))
    .filter((r) => r.seconds > 0 || r.pages > 0 || r.finishes > 0 || r.plays > 0);
  const max = Math.max(1, ...list.map((r) => r.seconds || 0));
  return list
    .map((r) => ({ ...r, seconds: r.seconds || 0, share: (r.seconds || 0) / max }))
    .sort((a, b) => b.seconds - a.seconds || b.pages - a.pages);
});
</script>
