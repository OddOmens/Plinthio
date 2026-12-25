<template>
  <!-- The play history as a list: one row per title (or series, author, genre, type, and for
       admins person), sortable, searchable, paged, and downloadable as CSV. -->
  <SettingsCard :title="$t('recap.breakdown.title')" :description="$t('recap.breakdown.description')" flush>
    <template #actions>
      <slot name="actions" />
      <button type="button" class="btn btn-secondary" :disabled="!total || exporting" @click="exportCsv">
        <Download class="w-3.5 h-3.5" /> {{ $t('recap.breakdown.export') }}
      </button>
    </template>

    <div class="px-4 sm:px-5 py-3 flex flex-wrap items-center gap-2 border-b border-border">
      <label class="sr-only" for="breakdown-group">{{ $t('recap.breakdown.groupBy') }}</label>
      <select id="breakdown-group" v-model="group" class="field field-sm w-auto">
        <option v-for="g in groups" :key="g" :value="g">{{ $t(`recap.breakdown.groups.${g}`) }}</option>
      </select>
      <label class="sr-only" for="breakdown-type">{{ $t('recap.breakdown.type') }}</label>
      <select id="breakdown-type" v-model="type" class="field field-sm w-auto">
        <option value="">{{ $t('recap.breakdown.allTypes') }}</option>
        <option v-for="ty in MEDIA_TYPE_ORDER" :key="ty" :value="ty">{{ mediaTypeLabel(ty) }}</option>
      </select>
      <div class="relative flex-1 min-w-[10rem] max-w-xs">
        <Search class="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          v-model="search"
          type="search"
          class="field h-8 text-xs pl-8 w-full"
          :placeholder="$t('recap.breakdown.search')"
          :aria-label="$t('recap.breakdown.search')"
        />
      </div>
      <span class="text-xs text-muted-foreground ml-auto">{{ countText('rows', total) }}</span>
    </div>

    <p v-if="failed" class="px-4 sm:px-5 py-6 text-sm text-muted-foreground">{{ $t('recap.failed') }}</p>
    <p v-else-if="!loading && !rows.length" class="px-4 sm:px-5 py-6 text-sm text-muted-foreground">{{ $t('recap.breakdown.empty') }}</p>
    <div v-else class="overflow-x-auto" :class="loading ? 'opacity-60' : ''">
      <table class="w-full text-sm">
        <thead>
          <tr class="text-xs text-muted-foreground">
            <th
              v-for="col in columns"
              :key="col.key"
              scope="col"
              :aria-sort="sort === col.key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'"
              class="font-medium py-2 whitespace-nowrap first:pl-4 sm:first:pl-5 last:pr-4 sm:last:pr-5 px-3"
              :class="col.num ? 'text-right' : 'text-left'"
            >
              <button
                v-if="col.sortable !== false"
                type="button"
                class="inline-flex items-center gap-1 hover:text-foreground"
                :class="sort === col.key ? 'text-foreground' : ''"
                @click="sortBy(col.key)"
              >
                {{ col.label }}
                <component :is="sort === col.key ? (dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown" class="w-3 h-3" :class="sort === col.key ? '' : 'opacity-40'" />
              </button>
              <span v-else>{{ col.label }}</span>
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border border-t border-border">
          <tr v-for="row in rows" :key="row.key" class="hover:bg-muted/30">
            <td class="pl-4 sm:pl-5 pr-3 py-2">
              <div class="flex items-center gap-3 min-w-0 max-w-[18rem]">
                <img
                  v-if="showCovers && row.coverId"
                  :src="coverUrl({ id: row.coverId, updated_at: row.coverUpdatedAt }, { width: 64 })"
                  alt=""
                  loading="lazy"
                  class="w-7 h-10 rounded object-cover bg-muted flex-shrink-0"
                  @error="($event.target.style.visibility = 'hidden')"
                />
                <div class="min-w-0">
                  <router-link
                    v-if="group === 'title' && row.inLibrary && row.itemId"
                    :to="`/title/${row.itemId}`"
                    class="font-medium text-foreground truncate block hover:underline"
                  >{{ rowName(row) }}</router-link>
                  <span v-else class="font-medium text-foreground truncate block">{{ rowName(row) }}</span>
                  <span class="text-[11px] text-muted-foreground truncate block">
                    <span v-if="row.episode" class="font-mono">{{ row.episode }} · </span>
                    <template v-if="group !== 'type'">{{ row.mediaTypes.map(mediaTypeLabel).join(', ') }}</template>
                    <template v-if="group === 'title' && !row.inLibrary"> · {{ $t('recap.breakdown.notInLibrary') }}</template>
                  </span>
                </div>
              </div>
            </td>
            <td class="px-3 py-2 text-right font-mono text-xs whitespace-nowrap">{{ row.seconds ? hoursText(row.seconds) : '—' }}</td>
            <td class="px-3 py-2 text-right font-mono text-xs">{{ row.pages ? n(row.pages) : '—' }}</td>
            <td class="px-3 py-2 text-right font-mono text-xs">{{ row.finishes ? n(row.finishes) : '—' }}</td>
            <td class="px-3 py-2 text-right font-mono text-xs">{{ row.days ? n(row.days) : '—' }}</td>
            <td v-if="group !== 'title'" class="px-3 py-2 text-right font-mono text-xs">{{ n(row.titles) }}</td>
            <td v-if="everyone && group !== 'user'" class="px-3 py-2 text-right font-mono text-xs">{{ n(row.people) }}</td>
            <td class="pl-3 pr-4 sm:pr-5 py-2 text-right text-xs text-muted-foreground whitespace-nowrap">{{ shortDate(row.lastAt) }}</td>
          </tr>
        </tbody>
        <tfoot v-if="total > 1">
          <tr class="border-t border-border text-xs font-semibold">
            <td class="pl-4 sm:pl-5 pr-3 py-2">{{ $t('recap.charts.total') }}</td>
            <td class="px-3 py-2 text-right font-mono whitespace-nowrap">{{ hoursText(totals.seconds) }}</td>
            <td class="px-3 py-2 text-right font-mono">{{ n(totals.pages) }}</td>
            <td class="px-3 py-2 text-right font-mono">{{ n(totals.finishes) }}</td>
            <td :colspan="columns.length - 4" />
          </tr>
        </tfoot>
      </table>
    </div>

    <template v-if="total > PAGE" #footer>
      <span class="text-xs text-muted-foreground">{{ $t('recap.breakdown.showing', { from: n(offset + 1), to: n(Math.min(offset + PAGE, total)), total: n(total) }) }}</span>
      <div class="flex gap-2">
        <button type="button" class="btn btn-secondary btn-icon" :disabled="offset === 0" :aria-label="$t('recap.story.previous')" @click="offset = Math.max(0, offset - PAGE)">
          <ChevronLeft class="w-3.5 h-3.5" />
        </button>
        <button type="button" class="btn btn-secondary btn-icon" :disabled="offset + PAGE >= total" :aria-label="$t('recap.story.next')" @click="offset += PAGE">
          <ChevronRight class="w-3.5 h-3.5" />
        </button>
      </div>
    </template>
  </SettingsCard>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { Download, Search, ArrowUp, ArrowDown, ArrowUpDown, ChevronLeft, ChevronRight } from '@lucide/vue';
import api from '../../api/client';
import { t, n, d } from '../../i18n';
import { coverUrl } from '../../utils/cover';
import { MEDIA_TYPE_ORDER, mediaTypeLabel, parseServerDate } from '../../utils/settingsFormat';
import { periodParams, hoursText, countText } from '../../utils/recap';
import SettingsCard from '../settings/SettingsCard.vue';

const props = defineProps({
  // As from PeriodPicker (utils/recap.js periodParams).
  period: { type: Object, required: true },
  // Admin only: '' = everyone, or an account id.
  userId: { type: String, default: '' },
  admin: { type: Boolean, default: false }
});

const PAGE = 50;
const group = ref('title');
const type = ref('');
const search = ref('');
const sort = ref('seconds');
const dir = ref('desc');
const offset = ref(0);
const rows = ref([]);
const total = ref(0);
const totals = ref({ seconds: 0, pages: 0, finishes: 0 });
const loading = ref(false);
const failed = ref(false);
const exporting = ref(false);
let requestId = 0;
let searchTimer;

const everyone = computed(() => props.admin && !props.userId);
// Album and artist only make sense for music.
const groups = computed(() => ['title', 'series', 'author', 'genre', 'type', ...(type.value === 'music' ? ['album', 'artist'] : []), ...(everyone.value ? ['user'] : [])]);
const showCovers = computed(() => ['title', 'series'].includes(group.value));

const columns = computed(() => {
  const g = group.value;
  const cols = [{ key: 'name', label: t(`recap.breakdown.groups.${g}`) }];
  cols.push(
    { key: 'seconds', label: t('recap.breakdown.time'), num: true },
    { key: 'pages', label: t('recap.tiles.pages'), num: true },
    { key: 'finishes', label: t('recap.tiles.finished'), num: true },
    { key: 'days', label: t('recap.breakdown.days'), num: true }
  );
  if (g !== 'title') cols.push({ key: 'titles', label: t('recap.breakdown.titles'), num: true });
  if (everyone.value && g !== 'user') cols.push({ key: 'people', label: t('recap.breakdown.people'), num: true });
  cols.push({ key: 'lastAt', label: t('recap.breakdown.lastPlayed'), num: true });
  return cols;
});

// "Oct 23" this year, "Oct 23, 2025" otherwise.
function shortDate(value) {
  const date = parseServerDate(value);
  if (!date) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return d(date, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

const rowName = (row) => (group.value === 'type' ? mediaTypeLabel(row.name) : row.name);

function params(extra = {}) {
  const p = { ...periodParams(props.period), group: group.value, sort: sort.value, dir: dir.value, offset: offset.value, limit: PAGE, ...extra };
  if (type.value) p.type = type.value;
  if (search.value.trim()) p.q = search.value.trim();
  // Admin: '' is everyone. Everywhere else it's your own (the server enforces that too).
  if (!props.admin) p.userId = 'me';
  else if (props.userId) p.userId = props.userId;
  return p;
}

async function load() {
  const id = ++requestId;
  loading.value = true;
  failed.value = false;
  try {
    const res = await api.get('/stats/breakdown', { params: params() });
    if (id !== requestId) return;
    rows.value = res.data.rows || [];
    total.value = res.data.total || 0;
    totals.value = res.data.totals || totals.value;
  } catch (err) {
    if (id !== requestId) return;
    console.warn('Could not load the breakdown:', err);
    failed.value = true;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

function sortBy(key) {
  if (sort.value === key) dir.value = dir.value === 'asc' ? 'desc' : 'asc';
  else {
    sort.value = key;
    dir.value = key === 'name' ? 'asc' : 'desc';
  }
}

// The whole list (every page) with raw numbers, so it opens cleanly in a spreadsheet.
async function exportCsv() {
  exporting.value = true;
  try {
    const res = await api.get('/stats/breakdown', { params: params({ offset: 0, limit: 5000 }) });
    const cols = [columns.value[0], ...(group.value !== 'type' ? [{ key: 'type', label: t('recap.breakdown.type') }] : []), ...columns.value.slice(1)];
    const value = (row, key) => {
      switch (key) {
        case 'name': return row.episode ? `${rowName(row)} ${row.episode}` : rowName(row);
        case 'type': return row.mediaTypes.map(mediaTypeLabel).join(', ');
        case 'seconds': return (row.seconds / 3600).toFixed(2);
        case 'lastAt': return row.lastAt || '';
        default: return row[key] ?? '';
      }
    };
    const header = cols.map((c) => (c.key === 'seconds' ? `${c.label} (h)` : c.label));
    const lines = [header, ...res.data.rows.map((r) => cols.map((c) => value(r, c.key)))]
      .map((line) => line.map((v) => {
        const s = String(v);
        // Quote everything; a leading = + - @ is neutralised so a spreadsheet won't run it.
        const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
      }).join(','));
    const blob = new Blob([`﻿${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const { period: kind, year, month } = props.period;
    const when = kind === 'all' ? 'all-time' : kind === 'month' ? `${year}-${String(month).padStart(2, '0')}` : String(year);
    a.download = `plinthio-stats-${group.value}-${when}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.warn('Could not export the breakdown:', err);
  } finally {
    exporting.value = false;
  }
}

watch(() => [props.period, props.userId], () => { offset.value = 0; load(); }, { deep: true });
watch([group, type, sort, dir], () => {
  if (!groups.value.includes(group.value)) group.value = 'title';
  if (group.value === 'title' && sort.value === 'titles') sort.value = 'seconds';
  offset.value = 0;
  load();
});
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { offset.value = 0; load(); }, 300);
});
watch(offset, load);
watch(everyone, (v) => { if (!v && group.value === 'user') group.value = 'title'; });
onMounted(load);
</script>
