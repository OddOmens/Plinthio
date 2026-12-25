<template>
  <!-- Recap: a year (or all time) told as full-screen cards, like a story. Cards move on by
       themselves (press and hold to pause, or the pause button); tap the left third to go back,
       anywhere else to go on; arrow keys and Space work too. Always dark. -->
  <div class="dark fixed inset-0 z-50 bg-[#09090d] text-white select-none overflow-hidden" @keydown="onKey" tabindex="-1" ref="root">
    <!-- Moving colour blobs, tinted per card -->
    <div class="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div class="blob blob-a" :style="{ '--c': palette[0] }" />
      <div class="blob blob-b" :style="{ '--c': palette[1] }" />
      <div class="blob blob-c" :style="{ '--c': palette[2] || palette[0] }" />
      <div class="absolute inset-0 bg-[radial-gradient(transparent_40%,rgba(0,0,0,0.55))]" />
    </div>

    <!-- Progress, pause, close -->
    <div class="absolute top-0 inset-x-0 z-30 px-4 pt-[max(env(safe-area-inset-top),12px)]">
      <div class="flex gap-1 max-w-xl mx-auto" role="progressbar" :aria-valuenow="index + 1" :aria-valuemin="1" :aria-valuemax="slides.length || 1" :aria-label="$t('recap.story.progress', { current: index + 1, total: slides.length })">
        <div v-for="(s, i) in slides" :key="s.id" class="h-1 flex-1 rounded-full bg-white/20 overflow-hidden">
          <!-- The running bar is moved straight from the frame loop (setBar), not through Vue,
               so the cards aren't redrawn 60 times a second. -->
          <div
            class="h-full bg-white origin-left will-change-transform"
            :ref="(el) => { if (i === index) currentBar = el; }"
            :style="i === index ? undefined : { transform: `scaleX(${i < index ? 1 : 0})` }"
          />
        </div>
      </div>
      <div class="flex items-center justify-between max-w-xl mx-auto mt-3">
        <span class="text-xs font-semibold tracking-wide text-white/70 truncate">{{ serverName }} · {{ $t('recap.entry') }}</span>
        <div class="flex items-center -mr-2">
          <button v-if="slides.length" @click="userPaused = !userPaused" class="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10" :aria-label="paused ? $t('recap.story.play') : $t('recap.story.pause')">
            <component :is="paused ? Play : Pause" class="w-4 h-4" />
          </button>
          <button @click="close" class="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10" :aria-label="$t('recap.story.close')">
            <X class="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="loading" class="absolute inset-0 flex items-center justify-center">
      <Loader2 class="w-7 h-7 animate-spin text-white/60" />
    </div>
    <div v-else-if="failed || !slides.length" class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 px-8 text-center">
      <Sparkles class="w-10 h-10 text-white/50" />
      <p class="text-white/80 max-w-sm">{{ failed ? $t('recap.failed') : $t('recap.empty') }}</p>
      <YearSelect v-if="!failed" />
    </div>

    <template v-else>
      <!-- Tap zones under the content: left third back, the rest forward; holding pauses. -->
      <button
        class="absolute inset-y-0 left-0 w-1/3 z-0 cursor-w-resize"
        :aria-label="$t('recap.story.previous')"
        @pointerdown="holdStart" @pointerup="holdEnd" @pointerleave="holding = false" @click="tap(-1)"
      />
      <button
        class="absolute inset-y-0 right-0 w-2/3 z-0 cursor-e-resize"
        :aria-label="$t('recap.story.next')"
        @pointerdown="holdStart" @pointerup="holdEnd" @pointerleave="holding = false" @click="tap(1)"
      />

      <Transition :name="direction > 0 ? 'recap-next' : 'recap-prev'" mode="out-in">
        <section :key="current.id" class="relative z-10 h-full pointer-events-none" aria-live="polite">
          <FloatingCovers v-if="current.covers?.length" :items="current.covers" :opacity="current.id === 'intro' ? 0.22 : 0.14" />
          <ConfettiBurst v-if="current.id === 'summary'" />

          <div class="relative h-full max-w-xl mx-auto px-6 pt-28 pb-14 flex flex-col justify-center">
            <!-- Intro -->
            <template v-if="current.id === 'intro'">
              <p class="kicker rise">{{ me.period.kind === 'all' ? $t('recap.story.intro.kickerAll', { server: serverName }) : $t('recap.story.intro.kicker', { period: periodLabel(me.period), server: serverName }) }}</p>
              <p class="mt-4 rise" style="--d: 150ms">
                <CountUp :value="hoursNumber(me.totals.seconds)" :format="bigHours" class="block text-[7rem] sm:text-[9rem] font-black leading-none tracking-tighter gradient-text" />
                <span class="block text-2xl font-bold text-white/90 -mt-1">{{ hoursWord(me.totals.seconds) }}</span>
              </p>
              <p class="sub rise" style="--d: 450ms">{{ $t('recap.story.intro.sub', { days: daysText(me.totals.seconds) }) }}</p>
              <p v-if="sleepNights >= 1" class="sub rise" style="--d: 600ms">{{ $t('recap.story.intro.sleep', { nights: countText('nights', sleepNights) }) }}</p>
              <p class="sub rise" style="--d: 750ms">{{ $t('recap.story.intro.titles', { titles: countText('titles', me.totals.titles) }) }}</p>
              <p v-if="me.first" class="mt-6 text-sm text-white/60 rise" style="--d: 900ms">{{ $t('recap.story.first', { title: me.first.title }) }}</p>
              <div class="mt-8 pointer-events-auto w-fit rise" style="--d: 1000ms"><YearSelect /></div>
            </template>

            <!-- Watch -->
            <template v-else-if="current.id === 'watch'">
              <p class="kicker rise">{{ $t('recap.story.watch.kicker') }}</p>
              <h1 class="headline rise" style="--d: 120ms">
                <CountUp :value="me.totals.watchSeconds" :format="hoursText" />
                <span class="block text-white/70 text-2xl font-bold mt-1">{{ $t('recap.story.watch.label') }}</span>
              </h1>
              <p v-if="watchFinished" class="sub rise" style="--d: 300ms">{{ watchFinished }}</p>
              <Podium v-if="watchTop.length" :entries="watchTop" :title="$t('recap.story.watch.top')" />
            </template>

            <!-- Listen -->
            <template v-else-if="current.id === 'listen'">
              <p class="kicker rise">{{ $t('recap.story.listen.kicker') }}</p>
              <SoundWave class="mt-4 rise" style="--d: 80ms" />
              <h1 class="headline rise" style="--d: 160ms">
                <CountUp :value="spokenSeconds" :format="hoursText" />
                <span class="block text-white/70 text-2xl font-bold mt-1">{{ $t('recap.story.listen.label') }}</span>
              </h1>
              <p v-if="me.byType.audiobook.finishes" class="sub rise" style="--d: 300ms">{{ $t('recap.story.listen.finished', { count: me.byType.audiobook.finishes, value: n(me.byType.audiobook.finishes) }) }}</p>
              <Podium v-if="me.top.audiobooks.length" :entries="me.top.audiobooks" :title="$t('recap.story.listen.top')" :square="true" />
            </template>

            <!-- Music -->
            <template v-else-if="current.id === 'music'">
              <p class="kicker rise">{{ $t('music.recap.kicker') }}</p>
              <SoundWave class="mt-4 rise" style="--d: 80ms" />
              <h1 class="headline rise" style="--d: 160ms">
                <CountUp :value="me.music.seconds" :format="hoursText" />
                <span class="block text-white/70 text-2xl font-bold mt-1">{{ $t('music.recap.label') }}</span>
              </h1>
              <p class="sub rise" style="--d: 300ms">{{ $t('music.recap.plays', { plays: $t('music.count.plays', { count: me.music.plays, value: n(me.music.plays) }), songs: $t('music.count.songs', { count: me.music.songs, value: n(me.music.songs) }) }) }}</p>
              <p v-if="me.music.mostPlayed" class="sub rise" style="--d: 420ms">{{ $t('music.recap.onRepeat', { title: me.music.mostPlayed.title, count: me.music.mostPlayed.plays }) }}</p>
              <Podium v-if="me.music.top.songs.length" :entries="me.music.top.songs" :title="$t('music.recap.topSongs')" :square="true" :plays="true" />
            </template>

            <!-- Artists -->
            <template v-else-if="current.id === 'artists'">
              <p class="kicker rise">{{ $t('music.recap.artistsKicker') }}</p>
              <h1 class="headline !text-4xl rise" style="--d: 120ms">{{ $t('music.recap.topArtist', { artist: me.music.top.artists[0].title }) }}</h1>
              <p class="sub rise" style="--d: 250ms">{{ $t('music.recap.artistCount', { count: me.music.artists, value: n(me.music.artists) }) }}</p>
              <ol class="mt-6 space-y-2">
                <li v-for="(a, i) in me.music.top.artists" :key="a.key" class="relative rounded-lg overflow-hidden rise" :style="{ '--d': `${400 + i * 120}ms` }">
                  <div class="absolute inset-y-0 left-0 bar-grow bg-white/12" :style="{ width: `${(a.finishes / me.music.top.artists[0].finishes) * 100}%`, animationDelay: `${500 + i * 120}ms` }" />
                  <div class="relative flex items-center gap-3 px-3 py-2">
                    <span class="w-5 font-mono text-white/50">{{ i + 1 }}</span>
                    <span class="flex-1 truncate font-semibold">{{ a.title }}</span>
                    <span class="font-mono text-sm">{{ $t('music.count.plays', { count: a.finishes, value: n(a.finishes) }) }}</span>
                  </div>
                </li>
              </ol>
              <div v-if="me.music.top.albums[0]" class="mt-6 flex items-center gap-4 pop" style="animation-delay: 1100ms">
                <img :src="coverUrl({ id: me.music.top.albums[0].itemId }, { width: 200 })" alt="" class="w-20 aspect-square rounded-xl object-cover bg-white/10 shadow-2xl rotate-2" />
                <div class="min-w-0">
                  <p class="text-xs font-semibold uppercase tracking-widest text-white/60">{{ $t('music.recap.topAlbum') }}</p>
                  <p class="text-lg font-bold line-clamp-2">{{ me.music.top.albums[0].title }}</p>
                  <p v-if="me.music.top.albums[0].artist" class="text-sm text-white/70 truncate">{{ me.music.top.albums[0].artist }}</p>
                </div>
              </div>
            </template>

            <!-- Read -->
            <template v-else-if="current.id === 'read'">
              <p class="kicker rise">{{ $t('recap.story.read.kicker') }}</p>
              <div class="flex items-end gap-5 mt-4">
                <div v-if="me.totals.pages" class="relative w-20 flex-shrink-0 rise" style="--d: 100ms" aria-hidden="true">
                  <div
                    v-for="i in stackSheets"
                    :key="i"
                    class="sheet h-2.5 rounded-sm bg-white/90 border-b border-black/20 mb-[2px]"
                    :style="{ width: `${100 - (i % 3) * 6}%`, marginLeft: `${(i * 7) % 10}%`, animationDelay: `${200 + (stackSheets - i) * 45}ms` }"
                  />
                </div>
                <h1 class="headline !mt-0 rise" style="--d: 150ms">
                  <template v-if="me.totals.pages">
                    <CountUp :value="me.totals.pages" :format="(v) => n(Math.round(v))" />
                    <span class="block text-white/70 text-2xl font-bold mt-1">{{ $t('recap.story.read.label') }}</span>
                  </template>
                  <template v-else>
                    <CountUp :value="me.totals.readSeconds" :format="hoursText" />
                    <span class="block text-white/70 text-2xl font-bold mt-1">{{ $t('recap.story.read.timeLabel') }}</span>
                  </template>
                </h1>
              </div>
              <p v-if="me.totals.pages" class="sub rise" style="--d: 350ms">{{ $t('recap.story.read.stack', { height: stackHeight }) }}</p>
              <p v-if="me.totals.pages" class="sub rise" style="--d: 450ms">{{ $t('recap.story.read.time', { time: hoursText(me.totals.readSeconds) }) }}</p>
              <p v-if="me.byType.book.finishes + me.byType.manga.finishes" class="sub rise" style="--d: 550ms">{{ $t('recap.story.read.finished', { count: me.byType.book.finishes + me.byType.manga.finishes, value: n(me.byType.book.finishes + me.byType.manga.finishes) }) }}</p>
              <Podium v-if="readTop.length" :entries="readTop" :title="$t('recap.story.read.top')" />
            </template>

            <!-- Genres -->
            <template v-else-if="current.id === 'genres'">
              <p class="kicker rise">{{ $t('recap.story.genres.kicker') }}</p>
              <h1 class="headline rise" style="--d: 120ms">{{ $t('recap.story.genres.headline', { genre: me.top.genres[0].title }) }}</h1>
              <GenreBubbles :genres="me.top.genres" class="mt-6" />
            </template>

            <!-- Rhythm -->
            <template v-else-if="current.id === 'rhythm'">
              <p class="kicker rise">{{ $t('recap.story.rhythm.kicker') }}</p>
              <h1 class="headline !text-4xl rise" style="--d: 120ms">{{ $t(`recap.story.rhythm.persona.${dayPart || 'evening'}`) }}</h1>
              <div class="mt-6 rise" style="--d: 200ms"><DayClock :hours="me.hours" :part="dayPart || 'evening'" /></div>
              <ul class="mt-6 space-y-2.5 text-white/90">
                <li v-if="busiestMonth" class="flex items-center gap-2.5 rise" style="--d: 900ms"><CalendarDays class="w-4 h-4 text-[#f7c75a] flex-shrink-0" />{{ $t('recap.story.rhythm.busiestMonth', { month: monthName(busiestMonth.month) }) }}</li>
                <li v-if="me.biggestDay" class="flex items-center gap-2.5 rise" style="--d: 1050ms"><Trophy class="w-4 h-4 text-[#f7c75a] flex-shrink-0" />{{ $t('recap.story.rhythm.biggestDay', { date: dayName(me.biggestDay.date), time: hoursText(me.biggestDay.seconds) }) }}</li>
                <li v-if="me.streak.longest > 1" class="flex items-center gap-2.5 rise" style="--d: 1200ms"><Flame class="w-4 h-4 text-[#f9a77d] flex-shrink-0" />{{ $t('recap.story.rhythm.streak', { days: countText('days', me.streak.longest) }) }}</li>
              </ul>
            </template>

            <!-- Replays -->
            <template v-else-if="current.id === 'replays'">
              <p class="kicker rise">{{ $t('recap.story.replays.kicker') }}</p>
              <h1 class="headline rise" style="--d: 120ms">{{ $t('recap.story.replays.headline') }}</h1>
              <div class="mt-8 grid grid-cols-3 gap-4">
                <div v-for="(r, i) in me.replays.slice(0, 3)" :key="r.itemId" class="pop text-center" :style="{ animationDelay: `${300 + i * 180}ms` }">
                  <div class="relative">
                    <img :src="coverUrl(reportCover(r), { width: 240 })" alt="" class="w-full aspect-[2/3] rounded-xl object-cover bg-white/10 shadow-2xl" :style="{ transform: `rotate(${[-4, 2, 5][i]}deg)` }" />
                    <span class="absolute -top-3 -right-3 min-w-[2.75rem] h-11 px-2 rounded-full bg-[#f7c75a] text-[#0b0b0f] font-black text-lg flex items-center justify-center shadow-lg">×{{ r.finishes }}</span>
                  </div>
                  <p class="mt-3 text-sm font-semibold line-clamp-2">{{ r.title }}</p>
                </div>
              </div>
            </template>

            <!-- Server -->
            <template v-else-if="current.id === 'server'">
              <p class="kicker rise">{{ $t('recap.story.server.kicker', { server: serverName }) }}</p>
              <h1 class="headline !text-4xl rise" style="--d: 120ms">{{ $t('recap.story.server.headline', { time: hoursText(server.totals.seconds) }) }}</h1>
              <p class="sub rise" style="--d: 250ms">{{ $t('recap.story.server.people', { count: n(server.activeUsers) }) }}</p>
              <div v-if="server.totals.seconds > 0" class="mt-6 rise" style="--d: 300ms">
                <ShareRing :share="me.totals.seconds / server.totals.seconds" :label="$t('recap.story.server.you')" />
              </div>
              <div v-if="compare && compare.length > 1" class="mt-6">
                <p class="text-xs font-semibold uppercase tracking-widest text-white/60 mb-3">{{ $t('recap.story.server.compare') }}</p>
                <ol class="space-y-2">
                  <li v-for="(u, i) in compare.slice(0, 5)" :key="u.userId" class="relative rounded-lg overflow-hidden rise" :style="{ '--d': `${600 + i * 120}ms` }">
                    <div class="absolute inset-y-0 left-0 bar-grow" :class="u.userId === myId ? 'bg-[#5fd9bd]/45' : 'bg-white/12'" :style="{ width: `${(u.seconds / compare[0].seconds) * 100}%`, animationDelay: `${700 + i * 120}ms` }" />
                    <div class="relative flex items-center gap-3 px-3 py-2">
                      <span class="w-5 font-mono text-white/50">{{ i + 1 }}</span>
                      <span class="flex-1 truncate font-semibold">{{ u.username }}</span>
                      <span class="font-mono text-sm">{{ hoursText(u.seconds) }}</span>
                    </div>
                  </li>
                </ol>
              </div>
            </template>

            <!-- Summary -->
            <template v-else-if="current.id === 'summary'">
              <p class="kicker rise">{{ me.period.kind === 'all' ? $t('recap.story.summary.kickerAll') : $t('recap.story.summary.kicker', { period: periodLabel(me.period) }) }}</p>
              <div class="mt-4 rounded-3xl border border-white/15 bg-white/[0.08] p-6 grid grid-cols-2 gap-x-6 gap-y-5 shadow-2xl pop" style="animation-delay: 150ms">
                <div v-if="me.top.titles[0]" class="col-span-2 flex items-center gap-4">
                  <img :src="coverUrl(reportCover(me.top.titles[0]), { width: 160 })" alt="" class="w-16 h-24 rounded-lg object-cover bg-white/10 shadow-lg -rotate-3" />
                  <div class="min-w-0">
                    <p class="label">{{ $t('recap.story.summary.topTitle') }}</p>
                    <p class="text-xl font-bold line-clamp-2">{{ me.top.titles[0].title }}</p>
                  </div>
                </div>
                <div v-for="cat in CATEGORIES" :key="cat">
                  <p class="label flex items-center gap-1.5"><span class="w-2 h-2 rounded-sm" :style="{ background: categoryColor(cat) }" />{{ $t(`recap.categories.${cat}`) }}</p>
                  <CountUp :value="me.totals[`${cat}Seconds`]" :format="hoursText" class="block text-2xl font-black" :delay="300" />
                </div>
                <div>
                  <p class="label">{{ $t('recap.tiles.finished') }}</p>
                  <CountUp :value="me.totals.finishes" :format="(v) => n(Math.round(v))" class="block text-2xl font-black" :delay="300" />
                </div>
                <div v-if="me.totals.pages">
                  <p class="label">{{ $t('recap.tiles.pages') }}</p>
                  <CountUp :value="me.totals.pages" :format="(v) => n(Math.round(v))" class="block text-2xl font-black" :delay="300" />
                </div>
                <div v-if="me.music?.top.songs[0]" class="col-span-2 flex items-center gap-4">
                  <img :src="coverUrl({ id: me.music.top.songs[0].itemId }, { width: 120 })" alt="" class="w-12 h-12 rounded-lg object-cover bg-white/10 shadow-lg rotate-3" />
                  <div class="min-w-0">
                    <p class="label">{{ $t('music.recap.summarySong') }}</p>
                    <p class="text-lg font-bold truncate">{{ me.music.top.songs[0].title }}<span v-if="me.music.top.songs[0].artist" class="font-normal text-white/70"> · {{ me.music.top.songs[0].artist }}</span></p>
                  </div>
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
          </div>
        </section>
      </Transition>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, h } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { X, Loader2, Play, Pause, Sparkles, CalendarDays, Trophy, Flame } from '@lucide/vue';
import { n, t, list } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import { coverUrl } from '../utils/cover';
import {
  fetchRecap, hoursText, hoursNumber, daysText, countText, periodLabel, monthName, dayName, persona,
  hasPlay, reportCover, CATEGORIES, categoryColor
} from '../utils/recap';
import CountUp from '../components/recap/CountUp.vue';
import FloatingCovers from '../components/recap/FloatingCovers.vue';
import GenreBubbles from '../components/recap/GenreBubbles.vue';
import DayClock from '../components/recap/DayClock.vue';
import ShareRing from '../components/recap/ShareRing.vue';
import SoundWave from '../components/recap/SoundWave.vue';
import ConfettiBurst from '../components/recap/ConfettiBurst.vue';

const SLIDE_MS = 9000;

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

// Auto-advance. Off with reduced motion until the viewer presses play.
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const userPaused = ref(!!reducedMotion);
const holding = ref(false);
const hidden = ref(false);
// 0..1 through the current card. Plain, not reactive: see setBar.
let progress = 0;
let currentBar = null;
function setBar(value) {
  progress = value;
  if (currentBar) currentBar.style.transform = `scaleX(${value})`;
}
let downAt = 0;
let frame = 0;
let last = 0;

const year = computed(() => {
  if (route.query.period === 'all') return null;
  const y = Number(route.query.year);
  return Number.isInteger(y) && y > 1970 ? y : new Date().getFullYear();
});

const me = computed(() => data.value?.me);
const server = computed(() => data.value?.server);
const compare = computed(() => data.value?.compare);
const bySeconds = (a, b) => b.seconds - a.seconds;

const watchTop = computed(() => (me.value ? [...me.value.top.shows, ...me.value.top.movies].sort(bySeconds).slice(0, 5) : []));
const readTop = computed(() => (me.value ? [...me.value.top.books, ...me.value.top.manga].sort(bySeconds).slice(0, 5) : []));

const watchFinished = computed(() => {
  const bt = me.value.byType;
  const movies = bt.movie.finishes;
  const episodes = bt.show.finishes + bt.anime.finishes;
  // Each part pluralised on its own ("1 movie and 147 episodes").
  const parts = [];
  if (movies) parts.push(t('recap.story.watch.finishedMovies', { count: movies, movies: n(movies) }));
  if (episodes) parts.push(t('recap.story.watch.finishedEpisodes', { count: episodes, episodes: n(episodes) }));
  return list(parts);
});

// Audiobooks and podcasts; music has cards of its own.
const spokenSeconds = computed(() => Math.max(0, (me.value?.totals.listenSeconds || 0) - (me.value?.music?.seconds || 0)));
const musicPlayed = computed(() => (me.value?.music?.plays || 0) > 0);

const sleepNights = computed(() => Math.floor((me.value?.totals.seconds || 0) / (8 * 3600)));

// A page is about 0.1 mm of paper.
const stackHeight = computed(() => {
  const cm = (me.value?.totals.pages || 0) * 0.01;
  return cm >= 100
    ? n(cm / 100, { style: 'unit', unit: 'meter', maximumFractionDigits: 1 })
    : n(cm, { style: 'unit', unit: 'centimeter', maximumFractionDigits: cm < 10 ? 1 : 0 });
});
const stackSheets = computed(() => Math.max(3, Math.min(14, Math.round(Math.log2((me.value?.totals.pages || 1) + 1) * 1.3))));

const bigHours = (v) => n(hoursNumber(v * 3600) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
const hoursWord = (seconds) => {
  const count = hoursNumber(seconds);
  return t('recap.units.hours', { count, value: '' }).trim();
};

const busiestMonth = computed(() => {
  const months = me.value?.months || [];
  if (months.length < 2) return null;
  const total = (m) => m.watch + m.listen + m.read;
  const best = months.reduce((a, m) => (total(m) > total(a) ? m : a), months[0]);
  return total(best) > 0 ? best : null;
});
const dayPart = computed(() => persona(me.value?.hours));

const topCovers = (entries) => entries.map(reportCover).filter(Boolean);

// Each card: id, its colour blobs, and covers drifting behind it.
const slides = computed(() => {
  const r = me.value;
  if (!hasPlay(r)) return [];
  const list = [{ id: 'intro', palette: ['#3b5bdb', '#9c36b5', '#1971c2'], covers: topCovers(r.top.titles) }];
  if (r.totals.watchSeconds >= 60) list.push({ id: 'watch', palette: ['#1c7ed6', '#3b5bdb', '#0b7285'] });
  if (spokenSeconds.value >= 60) list.push({ id: 'listen', palette: ['#e8590c', '#c2255c', '#f08c00'] });
  if (musicPlayed.value) list.push({ id: 'music', palette: ['#d6336c', '#7048e8', '#f76707'], covers: topCovers(r.music.top.songs) });
  if (musicPlayed.value && r.music.top.artists.length) list.push({ id: 'artists', palette: ['#7048e8', '#1098ad', '#d6336c'], covers: topCovers(r.music.top.albums) });
  if (r.totals.readSeconds >= 60 || r.totals.pages > 0) list.push({ id: 'read', palette: ['#0ca678', '#2b8a3e', '#0b7285'] });
  if (r.top.genres.length >= 2) list.push({ id: 'genres', palette: ['#c2255c', '#f08c00', '#9c36b5'] });
  if (busiestMonth.value || dayPart.value) list.push({ id: 'rhythm', palette: ['#364fc7', '#1864ab', '#5f3dc4'] });
  if (r.replays.length) list.push({ id: 'replays', palette: ['#f08c00', '#e03131', '#c2255c'], covers: topCovers(r.replays) });
  if (server.value && server.value.activeUsers > 1) list.push({ id: 'server', palette: ['#0b7285', '#1c7ed6', '#0ca678'] });
  list.push({ id: 'summary', palette: ['#9c36b5', '#1c7ed6', '#e8590c'] });
  return list;
});
const current = computed(() => slides.value[Math.min(index.value, slides.value.length - 1)] || {});
const palette = computed(() => current.value.palette || ['#3b5bdb', '#9c36b5']);
const isLast = computed(() => index.value >= slides.value.length - 1);
const paused = computed(() => userPaused.value || holding.value || hidden.value || isLast.value);

function go(step) {
  const next = index.value + step;
  if (next < 0) { setBar(0); return; }
  if (next >= slides.value.length) return close();
  direction.value = step;
  index.value = next;
  setBar(0);
  preloadCovers(next + 1);
}

// The next card's covers load while this one shows, so they don't pop in mid-change.
const preloaded = new Set();
function preloadCovers(i) {
  for (const item of slides.value[i]?.covers || []) {
    const src = coverUrl(item, { width: 200 });
    if (preloaded.has(src)) continue;
    preloaded.add(src);
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
  }
}

function holdStart() {
  downAt = performance.now();
  holding.value = true;
}
function holdEnd() {
  holding.value = false;
}
// A long press only paused; a quick tap moves.
function tap(step) {
  if (downAt && performance.now() - downAt > 300) { downAt = 0; return; }
  downAt = 0;
  go(step);
}

function loop(now) {
  const dt = last ? now - last : 0;
  last = now;
  if (!paused.value && slides.value.length) {
    setBar(Math.min(1, progress + dt / SLIDE_MS));
    if (progress >= 1) go(1);
  }
  frame = requestAnimationFrame(loop);
}

function onKey(e) {
  if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  else if (e.key === ' ') { e.preventDefault(); userPaused.value = !userPaused.value; }
  else if (e.key === 'Escape') close();
}

function close() {
  if (window.history.state?.back) router.back();
  else router.push('/stats');
}

const onVisibility = () => { hidden.value = document.hidden; };

async function load() {
  loading.value = true;
  failed.value = false;
  index.value = 0;
  setBar(0);
  try {
    data.value = await fetchRecap(year.value ? { period: 'year', year: year.value } : { period: 'all' });
  } catch (err) {
    console.warn('Could not load Recap:', err);
    failed.value = true;
  } finally {
    loading.value = false;
    await nextTick();
    root.value?.focus();
    preloadCovers(1);
  }
}

const OPTION_STYLE = { backgroundColor: '#18181b', color: '#fafafa' };

// The period switcher on the first card: years with play, plus all time.
const YearSelect = () => {
  const years = [...new Set([new Date().getFullYear(), ...(data.value?.years || [])])].sort((a, b) => b - a);
  return h('select', {
    // Same shape as every other dropdown; the open list is drawn dark like the story.
    class: 'pointer-events-auto bg-black/40 border border-white/20 rounded-lg pl-3 h-9 text-sm text-white',
    style: { colorScheme: 'dark' },
    'aria-label': t('recap.period.whichYear'),
    value: year.value ? String(year.value) : 'all',
    onClick: (e) => e.stopPropagation(),
    onPointerdown: (e) => e.stopPropagation(),
    onFocus: () => { userPaused.value = true; },
    onChange: (e) => {
      const v = e.target.value;
      router.replace({ query: v === 'all' ? { period: 'all' } : { year: v } });
    }
  }, [
    ...years.map((y) => h('option', { value: String(y), style: OPTION_STYLE }, String(y))),
    h('option', { value: 'all', style: OPTION_STYLE }, t('recap.period.all'))
  ]);
};

// #1 big with a glow, the rest in a row beneath, each popping in.
const Podium = (props) => {
  const [first, ...rest] = props.entries.slice(0, 5);
  const amount = (e) => (props.plays
    ? t('music.count.plays', { count: e.finishes, value: n(e.finishes) })
    : e.pages > 0 && e.seconds < 60 ? countText('pages', e.pages) : hoursText(e.seconds));
  const ratio = props.square ? 'aspect-square' : 'aspect-[2/3]';
  return h('div', { class: 'mt-7' }, [
    h('p', { class: 'text-xs font-semibold uppercase tracking-widest text-white/60 mb-3 rise', style: '--d: 350ms' }, props.title),
    h('div', { class: 'flex items-center gap-4 pop', style: 'animation-delay: 450ms' }, [
      h('div', { class: 'relative flex-shrink-0' }, [
        h('div', { class: 'absolute -inset-3 rounded-2xl bg-white/25 blur-xl' }),
        h('img', { src: coverUrl(reportCover(first), { width: 240 }), alt: '', class: `relative w-24 ${ratio} rounded-xl object-cover bg-white/10 shadow-2xl -rotate-3` }),
        h('span', { class: 'absolute -top-2 -left-2 w-8 h-8 rounded-full bg-[#f7c75a] text-[#0b0b0f] font-black flex items-center justify-center shadow-lg' }, '1')
      ]),
      h('div', { class: 'min-w-0' }, [
        h('p', { class: 'text-xl font-black leading-tight line-clamp-2' }, first.title),
        h('p', { class: 'text-sm text-white/70 mt-1 font-mono' }, amount(first))
      ])
    ]),
    rest.length ? h('ol', { class: 'mt-5 grid grid-cols-4 gap-3' }, rest.map((e, i) => h('li', { key: e.key, class: 'pop min-w-0', style: `animation-delay: ${650 + i * 120}ms` }, [
      h('div', { class: 'relative' }, [
        h('img', { src: coverUrl(reportCover(e), { width: 160 }), alt: '', class: `w-full ${ratio} rounded-lg object-cover bg-white/10 shadow-lg` }),
        h('span', { class: 'absolute -top-1.5 -left-1.5 w-6 h-6 rounded-full bg-white text-[#0b0b0f] text-xs font-black flex items-center justify-center' }, String(i + 2))
      ]),
      h('p', { class: 'mt-1.5 text-[11px] font-semibold truncate' }, e.title),
      h('p', { class: 'text-[10px] text-white/60 font-mono' }, amount(e))
    ]))) : null
  ]);
};
Podium.props = ['title', 'entries', 'square', 'plays'];

watch(() => [route.query.year, route.query.period], load);
onMounted(() => {
  load();
  frame = requestAnimationFrame(loop);
  document.addEventListener('visibilitychange', onVisibility);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  document.removeEventListener('visibilitychange', onVisibility);
});
</script>

<style scoped>
.kicker { @apply text-sm font-semibold uppercase tracking-widest text-white/75; }
.headline { @apply mt-3 text-5xl sm:text-6xl font-black leading-[1.02] tracking-tight; text-wrap: balance; }
.sub { @apply mt-3 text-lg text-white/85; }
.label { @apply text-[11px] font-semibold uppercase tracking-wider text-white/55; }

.gradient-text {
  background: linear-gradient(100deg, #fff 10%, #f7c75a 45%, #f3a6c6 75%, #84b9f3);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

/* Blobs drift slowly; their colour eases between cards. A soft radial gradient rather than
   a blur filter: blurring layers this big made every frame and every card change costly.
   Only transform animates, on its own layer. */
@property --c {
  syntax: '<color>';
  inherits: false;
  initial-value: #3b5bdb;
}
.blob {
  position: absolute;
  width: 70vmax;
  height: 70vmax;
  border-radius: 9999px;
  background: radial-gradient(closest-side, var(--c), transparent);
  opacity: 0.6;
  transition: --c 1.2s ease;
  animation: float 18s ease-in-out infinite alternate;
  will-change: transform;
}
.blob-a { top: -30vmax; left: -25vmax; }
.blob-b { bottom: -35vmax; right: -25vmax; animation-duration: 22s; animation-delay: -6s; }
.blob-c { top: 30%; left: 40%; width: 45vmax; height: 45vmax; opacity: 0.35; animation-duration: 26s; animation-delay: -12s; }
@keyframes float {
  from { transform: translate(0, 0) scale(1); }
  to { transform: translate(8vmax, 6vmax) scale(1.15); }
}

/* Staggered entrances: set --d for the delay. */
.rise { animation: rise 0.6s cubic-bezier(.2, .8, .2, 1) both; animation-delay: var(--d, 0ms); }
@keyframes rise {
  from { opacity: 0; transform: translateY(18px); }
  to { opacity: 1; transform: none; }
}
.pop { animation: pop 0.55s cubic-bezier(.34, 1.56, .64, 1) both; }
@keyframes pop {
  from { opacity: 0; transform: scale(0.7) translateY(10px); }
  to { opacity: 1; transform: none; }
}
.sheet { animation: drop 0.4s cubic-bezier(.34, 1.56, .64, 1) both; }
@keyframes drop {
  from { opacity: 0; transform: translateY(-30px); }
  to { opacity: 1; transform: none; }
}
.bar-grow { transform-origin: left; animation: grow-x 0.8s cubic-bezier(.2, .8, .2, 1) both; }
@keyframes grow-x {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}

.recap-next-enter-active, .recap-next-leave-active,
.recap-prev-enter-active, .recap-prev-leave-active { transition: opacity 0.3s ease, transform 0.3s ease; }
.recap-next-enter-from { opacity: 0; transform: translateX(30px) scale(0.98); }
.recap-next-leave-to { opacity: 0; transform: translateX(-30px) scale(0.98); }
.recap-prev-enter-from { opacity: 0; transform: translateX(-30px) scale(0.98); }
.recap-prev-leave-to { opacity: 0; transform: translateX(30px) scale(0.98); }

@media (prefers-reduced-motion: reduce) {
  .blob, .rise, .pop, .sheet, .bar-grow { animation: none; }
  .recap-next-enter-from, .recap-next-leave-to, .recap-prev-enter-from, .recap-prev-leave-to { transform: none; }
}
</style>
