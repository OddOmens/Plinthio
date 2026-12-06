<template>
  <!-- Recap: a year (or all time) told as full-screen cards, tapped through like a story.
       Always dark (the `dark` class gives the chart tokens their dark-theme steps). -->
  <div class="dark fixed inset-0 z-50 bg-[#0b0b0f] text-white select-none overflow-hidden" @keydown="onKey" tabindex="-1" ref="root">
    <div class="absolute inset-0 transition-[background] duration-700" :style="{ background: backdrop }" aria-hidden="true" />

    <!-- Progress, close -->
    <div class="absolute top-0 inset-x-0 z-20 px-4 pt-[max(env(safe-area-inset-top),12px)]">
      <div class="flex gap-1 max-w-xl mx-auto" role="progressbar" :aria-valuenow="index + 1" :aria-valuemin="1" :aria-valuemax="slides.length" :aria-label="$t('recap.story.progress', { current: index + 1, total: slides.length })">
        <div v-for="(s, i) in slides" :key="s.id" class="h-1 flex-1 rounded-full bg-white/20 overflow-hidden">
          <div class="h-full bg-white transition-all duration-300" :style="{ width: i <= index ? '100%' : '0%' }" />
        </div>
      </div>
      <div class="flex items-center justify-between max-w-xl mx-auto mt-3">
        <span class="text-xs font-semibold tracking-wide text-white/70">{{ serverName }} · {{ $t('recap.entry') }}</span>
        <button @click="close" class="w-9 h-9 -mr-2 rounded-full flex items-center justify-center hover:bg-white/10" :aria-label="$t('recap.story.close')">
          <X class="w-5 h-5" />
        </button>
      </div>
    </div>

    <div v-if="loading" class="absolute inset-0 flex items-center justify-center">
      <Loader2 class="w-7 h-7 animate-spin text-white/60" />
    </div>
    <div v-else-if="failed || !slides.length" class="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center">
      <p class="text-white/80 max-w-sm">{{ failed ? $t('recap.failed') : $t('recap.empty') }}</p>
      <YearSelect v-if="!failed" />
    </div>

    <template v-else>
      <!-- Tap zones: left third back, the rest forward. Under the content so links still work. -->
      <button class="absolute inset-y-0 left-0 w-1/3 z-0" :aria-label="$t('recap.story.previous')" @click="go(-1)" />
      <button class="absolute inset-y-0 right-0 w-2/3 z-0" :aria-label="$t('recap.story.next')" @click="go(1)" />

      <Transition :name="direction > 0 ? 'recap-next' : 'recap-prev'" mode="out-in">
        <section :key="current.id" class="relative z-10 h-full max-w-xl mx-auto px-6 pt-28 pb-16 flex flex-col justify-center pointer-events-none" aria-live="polite">
          <!-- Intro -->
          <template v-if="current.id === 'intro'">
            <p class="kicker">{{ me.period.kind === 'all' ? $t('recap.story.intro.kickerAll', { server: serverName }) : $t('recap.story.intro.kicker', { period: periodLabel(me.period), server: serverName }) }}</p>
            <h1 class="headline">{{ $t('recap.story.intro.headline', { time: hoursText(me.totals.seconds) }) }}</h1>
            <p class="sub">{{ $t('recap.story.intro.sub', { days: daysText(me.totals.seconds) }) }}</p>
            <p class="sub">{{ $t('recap.story.intro.titles', { titles: countText('titles', me.totals.titles) }) }}</p>
            <p v-if="me.first" class="sub mt-6 text-white/60">{{ $t('recap.story.first', { title: me.first.title }) }}</p>
            <div class="mt-8 pointer-events-auto w-fit"><YearSelect /></div>
          </template>

          <!-- Watch -->
          <template v-else-if="current.id === 'watch'">
            <p class="kicker">{{ $t('recap.story.watch.kicker') }}</p>
            <h1 class="headline">{{ $t('recap.story.watch.headline', { time: hoursText(me.totals.watchSeconds) }) }}</h1>
            <p class="sub">{{ $t('recap.story.watch.finished', { movies: n(me.byType.movie.finishes), episodes: n(me.byType.show.finishes + me.byType.anime.finishes) }) }}</p>
            <CoverRow :title="$t('recap.story.watch.top')" :entries="[...me.top.shows, ...me.top.movies].sort(bySeconds).slice(0, 5)" />
          </template>

          <!-- Listen -->
          <template v-else-if="current.id === 'listen'">
            <p class="kicker">{{ $t('recap.story.listen.kicker') }}</p>
            <h1 class="headline">{{ $t('recap.story.listen.headline', { time: hoursText(me.totals.listenSeconds) }) }}</h1>
            <p class="sub">{{ $t('recap.story.listen.finished', { count: n(me.byType.audiobook.finishes) }) }}</p>
            <CoverRow :title="$t('recap.story.listen.top')" :entries="me.top.audiobooks" />
          </template>

          <!-- Read -->
          <template v-else-if="current.id === 'read'">
            <p class="kicker">{{ $t('recap.story.read.kicker') }}</p>
            <h1 class="headline">{{ me.totals.pages ? $t('recap.story.read.headline', { pages: countText('pages', me.totals.pages) }) : $t('recap.story.read.time', { time: hoursText(me.totals.readSeconds) }) }}</h1>
            <p v-if="me.totals.pages" class="sub">{{ $t('recap.story.read.time', { time: hoursText(me.totals.readSeconds) }) }}</p>
            <p class="sub">{{ $t('recap.story.read.finished', { count: n(me.byType.book.finishes + me.byType.manga.finishes) }) }}</p>
            <CoverRow :title="$t('recap.story.read.top')" :entries="[...me.top.books, ...me.top.manga].sort(bySeconds).slice(0, 5)" />
          </template>

          <!-- Genres -->
          <template v-else-if="current.id === 'genres'">
            <p class="kicker">{{ $t('recap.story.genres.kicker') }}</p>
            <h1 class="headline">{{ $t('recap.story.genres.headline', { genre: me.top.genres[0].title }) }}</h1>
            <ol class="mt-8 space-y-3">
              <li v-for="(g, i) in me.top.genres.slice(0, 5)" :key="g.key" class="flex items-center gap-4">
                <span class="text-2xl font-black text-white/40 w-7 font-mono">{{ i + 1 }}</span>
                <span class="text-xl font-bold flex-1 truncate">{{ g.title }}</span>
                <span class="text-sm text-white/60 font-mono">{{ hoursText(g.seconds) }}</span>
              </li>
            </ol>
          </template>

          <!-- Rhythm -->
          <template v-else-if="current.id === 'rhythm'">
            <p class="kicker">{{ $t('recap.story.rhythm.kicker') }}</p>
            <h1 class="headline">{{ busiestMonth ? $t('recap.story.rhythm.busiestMonth', { month: monthName(busiestMonth.month) }) : $t(`recap.story.rhythm.persona.${dayPart}`) }}</h1>
            <div v-if="me.months.length > 1" class="mt-8 pointer-events-auto"><MonthBars :months="me.months" /></div>
            <ul class="mt-6 space-y-2 text-white/85">
              <li v-if="busiestMonth && dayPart">{{ $t(`recap.story.rhythm.persona.${dayPart}`) }}</li>
              <li v-if="me.biggestDay">{{ $t('recap.story.rhythm.biggestDay', { date: dayName(me.biggestDay.date), time: hoursText(me.biggestDay.seconds) }) }}</li>
              <li v-if="me.streak.longest > 1">{{ $t('recap.story.rhythm.streak', { days: countText('days', me.streak.longest) }) }}</li>
            </ul>
          </template>

          <!-- Replays -->
          <template v-else-if="current.id === 'replays'">
            <p class="kicker">{{ $t('recap.story.replays.kicker') }}</p>
            <h1 class="headline">{{ $t('recap.story.replays.headline') }}</h1>
            <ol class="mt-8 space-y-3">
              <li v-for="r in me.replays" :key="r.itemId" class="flex items-center gap-4">
                <img :src="coverUrl({ id: r.itemId }, { width: 120 })" alt="" class="w-12 h-16 rounded-md object-cover bg-white/10" />
                <span class="text-lg font-bold flex-1 truncate">{{ r.title }}</span>
                <span class="text-sm text-white/70 font-mono whitespace-nowrap">{{ countText('times', r.finishes) }}</span>
              </li>
            </ol>
          </template>

          <!-- Server -->
          <template v-else-if="current.id === 'server'">
            <p class="kicker">{{ $t('recap.story.server.kicker', { server: serverName }) }}</p>
            <h1 class="headline">{{ $t('recap.story.server.headline', { time: hoursText(server.totals.seconds) }) }}</h1>
            <p class="sub">{{ $t('recap.story.server.people', { count: n(server.activeUsers) }) }}</p>
            <p v-if="server.totals.seconds > 0" class="sub">{{ $t('recap.story.server.share', { percent: n(me.totals.seconds / server.totals.seconds, { style: 'percent' }) }) }}</p>
            <div v-if="compare && compare.length > 1" class="mt-8">
              <p class="text-xs font-semibold uppercase tracking-widest text-white/60 mb-3">{{ $t('recap.story.server.compare') }}</p>
              <ol class="space-y-2">
                <li v-for="(u, i) in compare.slice(0, 6)" :key="u.userId" class="flex items-center gap-3" :class="u.userId === myId ? 'text-white' : 'text-white/75'">
                  <span class="w-5 font-mono text-white/40">{{ i + 1 }}</span>
                  <span class="flex-1 truncate font-semibold">{{ u.username }}</span>
                  <span class="font-mono text-sm">{{ hoursText(u.seconds) }}</span>
                </li>
              </ol>
            </div>
          </template>

          <!-- Summary -->
          <template v-else-if="current.id === 'summary'">
            <p class="kicker">{{ me.period.kind === 'all' ? $t('recap.story.summary.kickerAll') : $t('recap.story.summary.kicker', { period: periodLabel(me.period) }) }}</p>
            <div class="mt-4 rounded-3xl border border-white/15 bg-white/5 p-6 grid grid-cols-2 gap-x-6 gap-y-5">
              <div v-if="me.top.titles[0]" class="col-span-2 flex items-center gap-4">
                <img :src="coverUrl({ id: me.top.titles[0].itemId }, { width: 160 })" alt="" class="w-16 h-24 rounded-lg object-cover bg-white/10" />
                <div class="min-w-0">
                  <p class="label">{{ $t('recap.story.summary.topTitle') }}</p>
                  <p class="text-xl font-bold truncate">{{ me.top.titles[0].title }}</p>
                </div>
              </div>
              <div v-for="cat in CATEGORIES" :key="cat">
                <p class="label flex items-center gap-1.5"><span class="w-2 h-2 rounded-sm" :style="{ background: categoryColor(cat) }" />{{ $t(`recap.categories.${cat}`) }}</p>
                <p class="text-2xl font-black font-mono">{{ hoursText(me.totals[`${cat}Seconds`]) }}</p>
              </div>
              <div>
                <p class="label">{{ $t('recap.tiles.finished') }}</p>
                <p class="text-2xl font-black font-mono">{{ n(me.totals.finishes) }}</p>
              </div>
              <div v-if="me.totals.pages">
                <p class="label">{{ $t('recap.tiles.pages') }}</p>
                <p class="text-2xl font-black font-mono">{{ n(me.totals.pages) }}</p>
              </div>
              <div v-if="me.top.genres[0]">
                <p class="label">{{ $t('recap.story.summary.topGenre') }}</p>
                <p class="text-xl font-bold truncate">{{ me.top.genres[0].title }}</p>
              </div>
              <div v-if="me.streak.longest">
                <p class="label">{{ $t('recap.tiles.streak') }}</p>
                <p class="text-xl font-bold">{{ countText('days', me.streak.longest) }}</p>
              </div>
            </div>
            <p v-if="me.totals.estimatedShare > 0" class="mt-4 text-xs text-white/50">{{ $t('recap.estimated', { percent: n(me.totals.estimatedShare, { style: 'percent' }) }) }}</p>
          </template>
        </section>
      </Transition>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick, h } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { X, Loader2 } from '@lucide/vue';
import { n, t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import { coverUrl } from '../utils/cover';
import {
  fetchRecap, hoursText, daysText, countText, periodLabel, monthName, dayName, persona,
  hasPlay, CATEGORIES, categoryColor
} from '../utils/recap';
import MonthBars from '../components/stats/MonthBars.vue';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const customization = useCustomizationStore();
const serverName = computed(() => customization.serverName || 'Plinthio');
const myId = computed(() => authStore.user?.id);

const root = ref(null);
const loading = ref(true);
const failed = ref(false);
const data = ref(null);
const index = ref(0);
const direction = ref(1);

const year = computed(() => {
  if (route.query.period === 'all') return null;
  const y = Number(route.query.year);
  return Number.isInteger(y) && y > 1970 ? y : new Date().getFullYear();
});

const me = computed(() => data.value?.me);
const server = computed(() => data.value?.server);
const compare = computed(() => data.value?.compare);
const bySeconds = (a, b) => b.seconds - a.seconds;

const busiestMonth = computed(() => {
  const months = me.value?.months || [];
  if (months.length < 2) return null;
  const total = (m) => m.watch + m.listen + m.read;
  const best = months.reduce((a, m) => (total(m) > total(a) ? m : a), months[0]);
  return total(best) > 0 ? best : null;
});
const dayPart = computed(() => persona(me.value?.hours));

const slides = computed(() => {
  const r = me.value;
  if (!hasPlay(r)) return [];
  const list = [{ id: 'intro', tint: 'watch' }];
  if (r.totals.watchSeconds >= 60) list.push({ id: 'watch', tint: 'watch' });
  if (r.totals.listenSeconds >= 60) list.push({ id: 'listen', tint: 'listen' });
  if (r.totals.readSeconds >= 60 || r.totals.pages > 0) list.push({ id: 'read', tint: 'read' });
  if (r.top.genres.length >= 2) list.push({ id: 'genres', tint: 'listen' });
  if (busiestMonth.value || dayPart.value) list.push({ id: 'rhythm', tint: 'read' });
  if (r.replays.length) list.push({ id: 'replays', tint: 'watch' });
  if (server.value && server.value.activeUsers > 1) list.push({ id: 'server', tint: 'listen' });
  list.push({ id: 'summary', tint: 'read' });
  return list;
});
const current = computed(() => slides.value[Math.min(index.value, slides.value.length - 1)] || {});

const backdrop = computed(() => {
  const c = categoryColor(current.value.tint || 'watch');
  return `radial-gradient(120% 80% at 10% 0%, color-mix(in srgb, ${c} 45%, transparent), transparent 60%),
          radial-gradient(90% 70% at 100% 100%, color-mix(in srgb, ${c} 25%, transparent), transparent 70%)`;
});

function go(step) {
  const next = index.value + step;
  if (next < 0) return;
  if (next >= slides.value.length) return close();
  direction.value = step;
  index.value = next;
}

function onKey(e) {
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  else if (e.key === 'Escape') close();
}

function close() {
  if (window.history.state?.back) router.back();
  else router.push({ path: '/settings', query: { tab: 'recap' } });
}

async function load() {
  loading.value = true;
  failed.value = false;
  index.value = 0;
  try {
    data.value = await fetchRecap(year.value ? { period: 'year', year: year.value } : { period: 'all' });
  } catch (err) {
    console.warn('Could not load Recap:', err);
    failed.value = true;
  } finally {
    loading.value = false;
    await nextTick();
    root.value?.focus();
  }
}

// The period switcher on the first card: years with play, plus all time.
const YearSelect = () => {
  const years = [...new Set([new Date().getFullYear(), ...(data.value?.years || [])])].sort((a, b) => b - a);
  return h('select', {
    class: 'pointer-events-auto bg-white/10 border border-white/20 rounded-full px-4 h-9 text-sm text-white',
    'aria-label': t('recap.period.whichYear'),
    value: year.value ? String(year.value) : 'all',
    onClick: (e) => e.stopPropagation(),
    onChange: (e) => {
      const v = e.target.value;
      router.replace({ query: v === 'all' ? { period: 'all' } : { year: v } });
    }
  }, [
    ...years.map((y) => h('option', { value: String(y), class: 'text-black' }, String(y))),
    h('option', { value: 'all', class: 'text-black' }, t('recap.period.all'))
  ]);
};

// Up to five covers with names and amounts.
const CoverRow = (props) => {
  if (!props.entries?.length) return null;
  return h('div', { class: 'mt-8' }, [
    h('p', { class: 'text-xs font-semibold uppercase tracking-widest text-white/60 mb-3' }, props.title),
    h('ol', { class: 'space-y-3' }, props.entries.slice(0, 5).map((e, i) => h('li', { key: e.key, class: 'flex items-center gap-4' }, [
      h('span', { class: 'w-5 font-mono text-white/40' }, String(i + 1)),
      h('img', { src: coverUrl({ id: e.itemId }, { width: 120 }), alt: '', class: 'w-10 h-14 rounded-md object-cover bg-white/10' }),
      h('span', { class: 'flex-1 min-w-0 truncate font-semibold' }, e.title),
      h('span', { class: 'text-sm text-white/60 font-mono whitespace-nowrap' }, e.pages > 0 && e.seconds < 60 ? countText('pages', e.pages) : hoursText(e.seconds))
    ])))
  ]);
};
CoverRow.props = ['title', 'entries'];

watch(() => [route.query.year, route.query.period], load);
onMounted(load);
</script>

<style scoped>
.kicker { @apply text-sm font-semibold uppercase tracking-widest text-white/70; }
.headline { @apply mt-3 text-4xl sm:text-5xl font-black leading-[1.05] tracking-tight; text-wrap: balance; }
.sub { @apply mt-3 text-lg text-white/85; }
.label { @apply text-[11px] font-semibold uppercase tracking-wider text-white/55; }

.recap-next-enter-active, .recap-next-leave-active,
.recap-prev-enter-active, .recap-prev-leave-active { transition: opacity 0.25s ease, transform 0.25s ease; }
.recap-next-enter-from { opacity: 0; transform: translateX(24px); }
.recap-next-leave-to { opacity: 0; transform: translateX(-24px); }
.recap-prev-enter-from { opacity: 0; transform: translateX(-24px); }
.recap-prev-leave-to { opacity: 0; transform: translateX(24px); }
@media (prefers-reduced-motion: reduce) {
  .recap-next-enter-from, .recap-next-leave-to, .recap-prev-enter-from, .recap-prev-leave-to { transform: none; }
}
</style>
