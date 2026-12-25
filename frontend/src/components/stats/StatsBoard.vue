<template>
  <!-- The Stats dashboard: a filter bar (day / month / year / range / all time), then modules
       the viewer can hide, show and reorder (Customize; kept in preferences.statsLayout per
       board, so it follows the account). Used by the Stats page and Settings → Stats (your
       own, board "me") and Admin → Stats (everyone or one person, board "admin"). -->
  <div class="flex flex-col gap-4">
    <div class="bg-card border border-border rounded-xl p-3 sm:p-4 sticky top-2 z-20 shadow-sm">
      <PeriodPicker v-model="period" :years="years">
        <template v-if="admin">
          <label for="stats-user" class="sr-only">{{ $t('recap.admin.person') }}</label>
          <select id="stats-user" v-model="userId" class="field field-sm w-auto">
            <option value="">{{ $t('recap.admin.everyone') }}</option>
            <option v-for="u in users" :key="u.id" :value="u.id">{{ u.username }}</option>
          </select>
        </template>
        <button type="button" class="btn btn-secondary btn-icon h-8 w-8" :aria-label="$t('common.refresh')" :title="$t('common.refresh')" @click="load">
          <RefreshCw class="w-3.5 h-3.5" :class="loading ? 'animate-spin' : ''" />
        </button>
        <button
          type="button"
          class="btn h-8"
          :class="customizing ? 'btn-primary' : 'btn-secondary'"
          :aria-expanded="String(customizing)"
          aria-controls="stats-customize"
          @click="customizing = !customizing"
        >
          <SlidersHorizontal class="w-3.5 h-3.5" />
          {{ customizing ? $t('recap.board.done') : $t('recap.board.customize') }}
          <span v-if="!customizing && hidden.size" class="text-[10px] font-mono opacity-70">−{{ hidden.size }}</span>
        </button>
      </PeriodPicker>
      <p class="mt-2 text-sm font-semibold text-foreground" aria-live="polite">
        {{ periodLabel(period) }}<span v-if="admin && userId" class="text-muted-foreground font-normal"> · {{ users.find((u) => u.id === userId)?.username }}</span>
      </p>
    </div>

    <SettingsCard v-if="customizing" id="stats-customize" :title="$t('recap.board.customizeTitle')" :description="$t('recap.board.customizeDesc')" flush>
      <template #actions>
        <button type="button" class="btn btn-secondary" :disabled="!hidden.size && !order.length" @click="resetLayout">
          <RotateCcw class="w-3.5 h-3.5" /> {{ $t('recap.board.reset') }}
        </button>
      </template>
      <ul class="divide-y divide-border">
        <li v-for="(id, i) in orderedIds" :key="id" class="flex items-center gap-3 px-4 sm:px-5 py-2">
          <label class="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
            <input type="checkbox" class="w-4 h-4 rounded border-border text-primary flex-shrink-0" :checked="!hidden.has(id)" @change="toggle(id)" />
            <span class="min-w-0">
              <span class="block text-sm text-foreground whitespace-nowrap" :class="hidden.has(id) ? 'text-muted-foreground line-through' : ''">{{ $t(`recap.modules.${id}`) }}</span>
              <span v-if="!applies(id)" class="block text-[11px] text-muted-foreground">{{ $t('recap.board.notNow') }}</span>
            </span>
          </label>
          <button type="button" class="btn btn-ghost btn-icon h-7 w-7" :disabled="i === 0" :aria-label="$t('recap.board.moveUp', { name: $t(`recap.modules.${id}`) })" @click="move(id, -1)">
            <ChevronUp class="w-4 h-4" />
          </button>
          <button type="button" class="btn btn-ghost btn-icon h-7 w-7" :disabled="i === orderedIds.length - 1" :aria-label="$t('recap.board.moveDown', { name: $t(`recap.modules.${id}`) })" @click="move(id, 1)">
            <ChevronDown class="w-4 h-4" />
          </button>
        </li>
      </ul>
    </SettingsCard>

    <p v-if="failed" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('recap.failed') }}</p>
    <div v-else-if="loading && !report" class="h-40 flex items-center justify-center">
      <Loader2 class="w-5 h-5 animate-spin text-muted-foreground" />
    </div>
    <template v-else-if="report">
      <p v-if="!played" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('recap.emptyPeriod') }}</p>
      <p v-else-if="!visible.length" class="text-sm text-muted-foreground bg-card border border-border rounded-xl p-4">{{ $t('recap.board.allHidden') }}</p>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:grid-flow-row-dense items-start [&>*]:min-w-0" :class="loading ? 'opacity-60 transition-opacity' : ''">
        <template v-for="id in visible" :key="id">
          <!-- The history list is its own card with its own controls. -->
          <BreakdownTable v-if="id === 'history'" class="lg:col-span-2" :period="period" :user-id="userId" :admin="admin">
            <template #actions><HideButton :id="id" @hide="toggle" /></template>
          </BreakdownTable>

          <SettingsCard
            v-else
            :class="FULL.has(id) ? 'lg:col-span-2' : ''"
            :title="moduleTitle(id)"
            :description="moduleDesc(id)"
            :flush="['people', 'compare'].includes(id)"
          >
            <template #actions><HideButton :id="id" @hide="toggle" /></template>

            <StatTiles v-if="id === 'overview'" :report="report" />

            <ActivityBars v-else-if="id === 'activity'" :bars="activity.bars" :unit="activity.unit" pickable @pick="drill" />

            <DayCalendar v-else-if="id === 'calendar'" :days="report.days || []" :from="report.period.fromDate" :to="report.period.toDate" pickable @pick="drill" />

            <TypeList v-else-if="id === 'types'" :by-type="report.byType" />

            <MusicStats v-else-if="id === 'music'" :music="report.music" />

            <dl v-else-if="id === 'highlights'" class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <template v-for="h in highlights" :key="h.key">
                <div class="min-w-0">
                  <dt class="text-xs text-muted-foreground">{{ h.label }}</dt>
                  <dd class="font-medium text-foreground truncate">
                    <button v-if="h.day" type="button" class="hover:underline text-left" @click="drill(h.day)">{{ h.value }}</button>
                    <router-link v-else-if="h.to" :to="h.to" class="hover:underline">{{ h.value }}</router-link>
                    <template v-else>{{ h.value }}</template>
                  </dd>
                  <dd v-if="h.sub" class="text-[11px] text-muted-foreground truncate">{{ h.sub }}</dd>
                </div>
              </template>
            </dl>

            <HourBars v-else-if="id === 'hours'" :hours="report.hours" />

            <WeekdayBars v-else-if="id === 'weekdays'" :weekdays="report.weekdays" />

            <TopList v-else-if="TOP[id]" :entries="report.top?.[TOP[id]] || []" :covers="!['authors', 'genres'].includes(TOP[id])" />

            <ol v-else-if="id === 'replays'" class="space-y-2">
              <li v-for="r in report.replays" :key="r.itemId" class="flex items-center gap-3 min-w-0">
                <img :src="coverUrl(reportCover(r), { width: 80 })" alt="" loading="lazy" class="w-8 h-11 rounded object-cover bg-muted flex-shrink-0" @error="($event.target.style.visibility = 'hidden')" />
                <router-link :to="`/title/${r.itemId}`" class="text-sm font-medium text-foreground truncate hover:underline flex-1 min-w-0">{{ r.title }}</router-link>
                <span class="text-xs font-mono font-semibold text-foreground bg-muted rounded-md px-1.5 py-0.5">×{{ n(r.finishes) }}</span>
              </li>
            </ol>

            <StatTiles v-else-if="id === 'server'" :report="server" compact />

            <template v-else-if="id === 'compare'">
              <div class="px-4 sm:px-5 py-1">
              <ToggleRow
                :model-value="sharing"
                :label="$t('recap.settings.share')"
                :description="$t('recap.settings.shareDesc')"
                :icon="Users"
                :disabled="savingShare"
                @update:model-value="setSharing"
              />
              </div>
              <div v-if="compare" class="border-t border-border">
                <p class="px-4 sm:px-5 pt-3 text-xs text-muted-foreground">{{ $t('recap.settings.compareDesc') }}</p>
                <CompareTable :rows="compare" :me="authStore.user?.id" />
              </div>
            </template>

            <template v-else-if="id === 'people'">
              <p v-if="!people.length" class="px-4 sm:px-5 py-4 text-sm text-muted-foreground">{{ $t('recap.admin.nobody') }}</p>
              <CompareTable v-else :rows="people" :selected="userId || null" selectable show-sharing @select="pickPerson" />
            </template>
          </SettingsCard>
        </template>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, h } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { RefreshCw, Loader2, Users, SlidersHorizontal, RotateCcw, ChevronUp, ChevronDown, EyeOff } from '@lucide/vue';
import api from '../../api/client';
import { t, n, d } from '../../i18n';
import { useAuthStore } from '../../stores/auth';
import { coverUrl } from '../../utils/cover';
import {
  fetchRecap, fetchAdminRecap, hasPlay, hoursText, countText, dayName, periodLabel,
  periodFromQuery, periodQuery, presetPeriod, samePeriod, dayPeriod, reportCover
} from '../../utils/recap';
import SettingsCard from '../settings/SettingsCard.vue';
import ToggleRow from '../settings/ToggleRow.vue';
import PeriodPicker from './PeriodPicker.vue';
import StatTiles from './StatTiles.vue';
import ActivityBars from './ActivityBars.vue';
import DayCalendar from './DayCalendar.vue';
import HourBars from './HourBars.vue';
import WeekdayBars from './WeekdayBars.vue';
import TypeList from './TypeList.vue';
import MusicStats from './MusicStats.vue';
import TopList from './TopList.vue';
import CompareTable from './CompareTable.vue';
import BreakdownTable from './BreakdownTable.vue';

const props = defineProps({
  admin: { type: Boolean, default: false },
  // Admin: every account, for the person picker.
  users: { type: Array, default: () => [] },
  // Keep the period in the address (?period=…), so a reload or a shared link keeps it.
  syncQuery: { type: Boolean, default: false }
});

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const board = props.admin ? 'admin' : 'me';

// ─── Modules ────────────────────────────────────────────────────────────────────────────
const TOP = {
  topTitles: 'titles', topShows: 'shows', topMovies: 'movies', topAudiobooks: 'audiobooks',
  topBooks: 'books', topManga: 'manga', topAuthors: 'authors', topGenres: 'genres'
};
const MODULES = props.admin
  ? ['people', 'overview', 'activity', 'calendar', 'types', 'highlights', 'hours', 'weekdays', ...Object.keys(TOP), 'music', 'replays', 'history']
  : ['overview', 'activity', 'calendar', 'types', 'highlights', 'hours', 'weekdays', ...Object.keys(TOP), 'music', 'replays', 'history', 'server', 'compare'];
const FULL = new Set(['overview', 'activity', 'calendar', 'history', 'people', 'compare', 'server', 'music']);
// Always shown when there's nothing played in the period: they aren't about your own play.
const WITHOUT_PLAY = new Set(['people', 'server', 'compare']);

const saved = authStore.user?.preferences?.statsLayout?.[board] || {};
const hidden = ref(new Set((saved.hidden || []).filter((id) => MODULES.includes(id))));
const order = ref((saved.order || []).filter((id) => MODULES.includes(id)));
const customizing = ref(false);

const orderedIds = computed(() => [...order.value, ...MODULES.filter((id) => !order.value.includes(id))]);

// Whether a module has anything to show for this period and data.
function applies(id) {
  const r = report.value;
  if (!r) return false;
  const kind = r.period?.kind;
  switch (id) {
    case 'activity': return kind !== 'day' && activity.value.bars.length > 1;
    case 'calendar': return ['year', 'month', 'range'].includes(kind) && r.period.days <= 400 && r.period.days > 1;
    case 'weekdays': return kind !== 'day';
    case 'hours': return !!r.hours;
    case 'replays': return (r.replays || []).length > 0;
    case 'music': return (r.music?.plays || 0) > 0 || (r.music?.seconds || 0) > 0;
    case 'server': return !!server.value;
    case 'compare': return true;
    case 'people': return props.admin;
    default: return TOP[id] ? (r.top?.[TOP[id]] || []).length > 0 : true;
  }
}

const visible = computed(() => orderedIds.value.filter((id) => !hidden.value.has(id) && applies(id) && (played.value || WITHOUT_PLAY.has(id))));

const HideButton = (p, { emit }) => h('button', {
  type: 'button',
  class: 'btn btn-ghost btn-icon h-7 w-7 text-muted-foreground',
  title: t('recap.board.hide'),
  'aria-label': t('recap.board.hideNamed', { name: t(`recap.modules.${p.id}`) }),
  onClick: () => emit('hide', p.id)
}, [h(EyeOff, { class: 'w-3.5 h-3.5' })]);
HideButton.props = ['id'];
HideButton.emits = ['hide'];

function toggle(id) {
  const next = new Set(hidden.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  hidden.value = next;
  saveLayout();
}

function move(id, step) {
  const ids = [...orderedIds.value];
  const i = ids.indexOf(id);
  const j = i + step;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  order.value = ids;
  saveLayout();
}

function resetLayout() {
  hidden.value = new Set();
  order.value = [];
  saveLayout();
}

let saveTimer;
function saveLayout() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const prefs = authStore.user?.preferences || {};
    const statsLayout = { ...(prefs.statsLayout || {}), [board]: { hidden: [...hidden.value], order: order.value } };
    try {
      await api.patch('/users/preferences', { statsLayout });
      if (authStore.user) authStore.user.preferences = { ...prefs, statsLayout };
    } catch (err) {
      console.warn('Could not save the Stats layout:', err);
    }
  }, 400);
}

const moduleTitle = (id) => {
  if (id === 'activity') return activity.value.unit === 'day' ? t('recap.charts.byDay') : t('recap.charts.byMonth');
  return t(`recap.modules.${id}`);
};
const DESCS = {
  activity: () => (activity.value.unit === 'day' ? t('recap.charts.byDayDesc') : t('recap.charts.byMonthDesc')),
  calendar: () => t('recap.charts.calendarDesc'),
  hours: () => t('recap.charts.byHourDesc'),
  weekdays: () => t('recap.charts.byWeekdayDesc'),
  types: () => t('recap.types.desc'),
  replays: () => t('recap.replays.desc'),
  music: () => t('music.stats.desc'),
  server: () => t('recap.settings.serverDesc'),
  people: () => t('recap.admin.peopleDesc')
};
const moduleDesc = (id) => DESCS[id]?.() || '';

// ─── Period and data ────────────────────────────────────────────────────────────────────
const period = ref(props.syncQuery && route.query.period ? periodFromQuery(route.query) : presetPeriod('thisYear'));
const userId = ref('');
const data = ref(null);
const years = ref([]);
const loading = ref(false);
const failed = ref(false);
const sharing = ref(false);
const savingShare = ref(false);
let requestId = 0;

const report = computed(() => (props.admin ? data.value?.report : data.value?.me) || null);
const server = computed(() => (props.admin ? null : data.value?.server || null));
const compare = computed(() => (props.admin ? null : data.value?.compare || null));
const people = computed(() => (props.admin ? data.value?.users || [] : []));
const played = computed(() => hasPlay(report.value));

// By day for up to two months, by month beyond.
const activity = computed(() => {
  const r = report.value;
  if (!r) return { unit: 'month', bars: [] };
  const p = r.period;
  if (p && p.fromDate && p.days <= 62) {
    const byDate = new Map((r.days || []).map((d) => [d.date, d]));
    const bars = [];
    const start = new Date(`${p.fromDate}T00:00:00Z`).getTime();
    for (let i = 0; i < p.days; i++) {
      const key = new Date(start + i * 86400000).toISOString().slice(0, 10);
      const d = byDate.get(key) || {};
      bars.push({ key, watch: d.watch || 0, listen: d.listen || 0, read: d.read || 0 });
    }
    return { unit: 'day', bars };
  }
  return { unit: 'month', bars: (r.months || []).map((m) => ({ key: m.month, watch: m.watch, listen: m.listen, read: m.read })) };
});

const highlights = computed(() => {
  const r = report.value;
  if (!r) return [];
  const list = [];
  const short = (date) => d(new Date(`${date}T12:00:00Z`), { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (r.period?.kind !== 'day') {
    list.push({ key: 'current', label: t('recap.highlights.currentStreak'), value: countText('days', r.streak?.current || 0) });
    list.push({
      key: 'longest', label: t('recap.highlights.longestStreak'), value: countText('days', r.streak?.longest || 0),
      sub: r.streak?.longest > 1 ? `${short(r.streak.longestFrom)} – ${short(r.streak.longestTo)}` : ''
    });
    if (r.biggestDay) list.push({ key: 'biggest', label: t('recap.highlights.biggestDay'), value: dayName(r.biggestDay.date), sub: hoursText(r.biggestDay.seconds), day: r.biggestDay.date });
  }
  list.push({ key: 'titles', label: t('recap.highlights.titles'), value: n(r.totals.titles || 0) });
  if (r.first) list.push({ key: 'first', label: t('recap.highlights.first'), value: r.first.title, to: `/title/${r.first.itemId}` });
  if (props.admin && !userId.value) list.push({ key: 'people', label: t('recap.highlights.people'), value: n(r.activeUsers || 0) });
  return list;
});

// A bar or calendar square opens that month or day.
function drill(key) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    const [y, m, d] = key.split('-').map(Number);
    period.value = dayPeriod(new Date(y, m - 1, d));
  } else if (/^\d{4}-\d{2}$/.test(key)) {
    const [y, m] = key.split('-').map(Number);
    period.value = { ...period.value, period: 'month', year: y, month: m, day: 1 };
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const pickPerson = (id) => { userId.value = userId.value === id ? '' : id; };

async function load() {
  const id = ++requestId;
  loading.value = true;
  failed.value = false;
  try {
    const res = props.admin ? await fetchAdminRecap(period.value, userId.value) : await fetchRecap(period.value);
    if (id !== requestId) return;
    data.value = res;
    years.value = res.years || [];
    if (!props.admin) sharing.value = !!res.sharing;
  } catch (err) {
    if (id !== requestId) return;
    console.warn('Could not load stats:', err);
    failed.value = true;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

async function setSharing(value) {
  savingShare.value = true;
  try {
    await api.patch('/users/preferences', { shareStats: value });
    sharing.value = value;
    if (authStore.user?.preferences) authStore.user.preferences.shareStats = value;
    await load();
  } catch (err) {
    console.warn('Could not save the sharing choice:', err);
  } finally {
    savingShare.value = false;
  }
}

watch(period, (p, old) => {
  if (old && samePeriod(p, old)) return;
  if (props.syncQuery) router.replace({ query: { ...withoutPeriod(route.query), ...periodQuery(p) } });
  load();
}, { deep: true });
watch(userId, load);

// Drops the old period keys so a switch from a day to a year doesn't leave ?day= behind.
const PERIOD_KEYS = ['period', 'year', 'month', 'day', 'start', 'end'];
const withoutPeriod = (query) => Object.fromEntries(Object.entries(query).filter(([k]) => !PERIOD_KEYS.includes(k)));

defineExpose({ period });
onMounted(load);
</script>
