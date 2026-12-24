<template>
  <!-- Admin → Appearance and Settings → Appearance: a miniature of what users will see, redrawn as each setting
       changes. Screens are laid out at a fixed "virtual" size and scaled to fit, so they look
       like the real thing rather than a squashed version of it. Posters come from this
       server's own movies when it has any. -->
  <div class="bg-card border border-border rounded-xl p-3 flex flex-col gap-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <span class="relative flex w-2 h-2">
          <span class="absolute inline-flex h-full w-full rounded-full bg-primary opacity-60 animate-ping"></span>
          <span class="relative inline-flex w-2 h-2 rounded-full bg-primary"></span>
        </span>
        <h3 class="text-xs font-semibold text-foreground uppercase tracking-wider">{{ $t('preview.live') }}</h3>
      </div>
      <div v-if="shownViews.length > 1" class="flex items-center gap-0.5 bg-muted/60 p-0.5 rounded-lg border border-border text-[12px]">
        <button
          v-for="v in shownViews"
          :key="v.id"
          type="button"
          @click="$emit('update:view', v.id)"
          :class="[
            'px-2 py-1 rounded-md font-medium whitespace-nowrap transition',
            view === v.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          ]"
        >{{ v.label }}</button>
      </div>
    </div>

    <!-- Its own accent and surface, so it shows the colours being picked rather than the page's. -->
    <div ref="frameEl" :data-accent="settings.accentTheme || 'zinc'" :data-surface="settings.surface || themeStore.surface" :class="{ dark: themeStore.isDark }" class="relative w-full overflow-hidden rounded-lg border border-border bg-background" :style="{ height: `${frameHeight}px` }">
      <div class="absolute top-0 left-0 origin-top-left" :style="{ width: `${virtualWidth}px`, height: `${virtualHeight}px`, transform: `scale(${scale})` }">
        <!-- Shelf: the navigation layout, page width, card style, branding and accent colour.
             Drawn on a big monitor, where Contained visibly stops at 1440px and Full width
             doesn't. -->
        <div v-if="view === 'shelf'" class="w-full h-full bg-background text-foreground flex" :class="settings.layoutMode === 'sidebar' ? 'flex-row' : 'flex-col'">
          <aside v-if="settings.layoutMode === 'sidebar'" class="w-[230px] shrink-0 border-r border-border bg-card/40 p-4 flex flex-col gap-1">
            <div class="flex items-center gap-2.5 mb-5 px-1">
              <AppLogo class="w-9 h-9" />
              <span class="text-base font-semibold tracking-tight truncate">{{ brand }}</span>
            </div>
            <div
              v-for="tab in navTabs"
              :key="tab.label"
              :class="['flex items-center gap-2.5 px-3 h-9 rounded-lg text-sm font-medium', tab.active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground']"
            >
              <component :is="tab.icon" class="w-4 h-4" />{{ tab.label }}
            </div>
          </aside>
          <header v-else class="h-[60px] shrink-0 border-b border-border">
            <div class="h-full mx-auto px-8 flex items-center justify-between gap-4" :style="widthStyle">
            <div class="flex items-center gap-3">
              <AppLogo class="w-9 h-9" />
              <span class="text-lg font-semibold tracking-tight">{{ brand }}</span>
            </div>
            <nav class="flex items-center gap-1 bg-muted/50 p-1 rounded-xl border border-border">
              <span
                v-for="tab in navTabs"
                :key="tab.label"
                :class="['px-3 h-8 rounded-lg text-sm font-medium flex items-center gap-1.5', tab.active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground']"
              ><component :is="tab.icon" class="w-4 h-4" />{{ tab.label }}</span>
            </nav>
            <div class="flex items-center gap-2">
              <div class="w-44 h-9 rounded-lg border border-border bg-muted/30 flex items-center gap-2 px-3 text-sm text-muted-foreground"><Search class="w-4 h-4" />{{ $t('common.search') }}</div>
              <div class="w-9 h-9 rounded-full bg-secondary"></div>
            </div>
            </div>
          </header>

          <main class="flex-1 min-w-0 w-full mx-auto px-8 py-6 flex flex-col gap-4 overflow-hidden" :style="widthStyle">
            <div class="flex items-end justify-between">
              <div>
                <h1 class="text-2xl font-semibold tracking-tight">{{ $t('common.mediaTypes.movie') }}</h1>
                <p class="text-sm text-muted-foreground">{{ samples.length ? $t('preview.titles', { count: samples.length }) : $t('preview.yourLibrary') }}</p>
              </div>
              <span class="px-3 h-9 rounded-lg bg-primary text-primary-foreground text-sm font-medium flex items-center gap-1.5 shadow-sm"><Play class="w-4 h-4" />{{ $t('preview.continueWatching') }}</span>
            </div>
            <div v-if="cardStyle === 'list'" class="flex flex-col gap-2.5">
              <div v-for="(card, i) in shelfCards.slice(0, LIST_ROWS)" :key="i" class="flex items-center gap-4 p-2.5 pr-5 rounded-xl border border-border bg-card min-w-0">
                <div class="w-14 aspect-[2/3] shrink-0 rounded-md overflow-hidden bg-muted border border-border/60">
                  <img :src="card.cover" alt="" class="w-full h-full object-cover" />
                </div>
                <div class="flex-1 min-w-0">
                  <p class="text-base font-semibold truncate">{{ card.title }}</p>
                  <p class="text-sm text-muted-foreground font-mono">{{ card.year }}</p>
                </div>
                <div v-if="i === 1" class="w-40 h-1.5 rounded-full bg-muted overflow-hidden"><div class="h-full w-2/3 bg-primary"></div></div>
              </div>
            </div>
            <div v-else class="grid" :class="cardStyle === 'poster' ? 'gap-3' : 'gap-5'" :style="{ gridTemplateColumns: `repeat(${shelfColumns}, minmax(0, 1fr))` }">
              <div
                v-for="(card, i) in shelfCards"
                :key="i"
                class="flex flex-col gap-2 min-w-0"
                :class="cardStyle === 'detailed' ? 'p-2.5 rounded-xl border border-border bg-card' : ''"
              >
                <div class="aspect-[2/3] rounded-lg overflow-hidden bg-muted border border-border relative">
                  <img v-if="card.cover" :src="card.cover" alt="" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full bg-gradient-to-br from-muted to-secondary flex items-center justify-center"><Film class="w-8 h-8 text-muted-foreground/50" /></div>
                  <div v-if="i === 1" class="absolute bottom-0 inset-x-0 h-1.5 bg-black/40"><div class="h-full w-2/3 bg-primary"></div></div>
                </div>
                <p v-if="cardStyle !== 'poster'" class="text-sm font-medium truncate">{{ card.title }}</p>
                <p v-if="cardStyle === 'detailed'" class="-mt-1.5 text-xs text-muted-foreground font-mono">{{ card.year }}</p>
              </div>
            </div>
          </main>
        </div>

        <!-- Title page: ratings, watch parties, collections -->
        <div v-else-if="view === 'title'" class="w-full h-full bg-background text-foreground px-10 py-8 flex flex-col gap-6 overflow-hidden">
          <div class="flex gap-8">
            <div class="w-[220px] aspect-[2/3] shrink-0 rounded-xl overflow-hidden bg-muted border border-border shadow-lg">
              <img v-if="hero.cover" :src="hero.cover" alt="" class="w-full h-full object-cover" />
              <div v-else class="w-full h-full bg-gradient-to-br from-muted to-secondary flex items-center justify-center"><Film class="w-10 h-10 text-muted-foreground/50" /></div>
            </div>
            <div class="flex flex-col gap-3 min-w-0 pt-2">
              <p class="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{{ $t('common.mediaType.movie') }}</p>
              <h1 class="text-4xl font-bold tracking-tight leading-tight">{{ hero.title }}</h1>
              <p class="text-sm text-muted-foreground">{{ heroMeta }}</p>

              <div v-if="ratingsOn" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <div v-if="settings.ratings.showPersonal" class="inline-flex items-center gap-1.5">
                  <span class="text-muted-foreground font-medium">{{ $t('preview.yourRating') }}</span>
                  <Star v-for="n in 5" :key="n" :class="['w-4 h-4', n <= 4 ? 'text-amber-400 fill-amber-400' : 'text-muted-foreground/40']" />
                </div>
                <span v-if="settings.ratings.showPersonal && (settings.ratings.showCommunity || settings.ratings.showExternal)" class="h-3.5 w-px bg-border" />
                <div v-if="settings.ratings.showCommunity" class="inline-flex items-center gap-1">
                  <Users class="w-4 h-4 text-muted-foreground" /><span class="text-muted-foreground">{{ brand }}</span>
                  <Star class="w-4 h-4 text-amber-400 fill-amber-400" /><span class="font-semibold">4.3</span><span class="text-muted-foreground">(12)</span>
                </div>
                <span v-if="settings.ratings.showCommunity && settings.ratings.showExternal" class="h-3.5 w-px bg-border" />
                <div v-if="settings.ratings.showExternal" class="inline-flex items-center gap-1">
                  <span class="text-[11px] font-bold px-1.5 py-0.5 rounded bg-sky-600 text-white">TMDB</span><span class="font-semibold">7.8</span>
                </div>
              </div>
              <p v-else class="text-sm text-muted-foreground italic">{{ $t('preview.ratingsHidden') }}</p>

              <p class="text-sm text-muted-foreground leading-relaxed line-clamp-3 max-w-2xl">{{ hero.description || $t('preview.sample.description') }}</p>
              <div class="flex items-center gap-2 mt-1">
                <span class="px-5 h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold flex items-center gap-2 shadow-sm"><Play class="w-4 h-4 fill-current" />{{ $t('common.play') }}</span>
                <span v-if="settings.partyModeEnabled" class="px-4 h-10 rounded-lg border border-border text-sm font-medium flex items-center gap-2"><Users class="w-4 h-4" />{{ $t('preview.watchTogether') }}</span>
                <span class="w-10 h-10 rounded-lg border border-border flex items-center justify-center"><Plus class="w-4 h-4" /></span>
              </div>
            </div>
          </div>

          <div class="flex flex-col gap-3">
            <h2 class="text-lg font-semibold tracking-tight">{{ $t('preview.collection') }}</h2>
            <div class="flex gap-4">
              <div v-for="(card, i) in collectionCards" :key="i" class="w-[130px] flex flex-col gap-1.5">
                <div class="aspect-[2/3] rounded-lg overflow-hidden bg-muted border border-border relative" :class="card.missing ? 'opacity-40 grayscale' : ''">
                  <img v-if="card.cover" :src="card.cover" alt="" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full bg-gradient-to-br from-muted to-secondary"></div>
                </div>
                <p class="text-xs font-medium truncate" :class="card.missing ? 'text-muted-foreground' : ''">{{ card.title }}</p>
                <span v-if="card.missing" class="self-start text-[11px] font-medium px-2 py-0.5 rounded-md border border-primary/40 text-primary">{{ $t('preview.request') }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Sign-in: server name and the sign-in notice, laid out like LoginView -->
        <div v-else-if="view === 'login'" class="w-full h-full bg-background relative overflow-hidden flex items-center justify-center">
          <div class="absolute -top-40 -left-24 w-[640px] h-[640px] rounded-full blur-[100px] bg-[hsl(213_55%_50%/0.28)]"></div>
          <div class="absolute -bottom-48 -right-24 w-[560px] h-[560px] rounded-full blur-[100px] bg-[hsl(255_45%_50%/0.24)]"></div>
          <div class="relative w-[448px] flex flex-col items-center gap-8">
            <div class="flex flex-col items-center text-center gap-4">
              <AppLogo class="w-24 h-24" />
              <h1 class="text-4xl font-bold tracking-tight leading-tight text-foreground">{{ $t('auth.welcome', { name: brand }) }}</h1>
              <p class="text-base text-muted-foreground leading-relaxed">{{ $t('auth.tagline') }}</p>
            </div>
            <div class="w-full bg-card/80 border border-border rounded-2xl p-7 shadow-2xl flex flex-col gap-4">
              <div v-if="settings.loginMessage" class="flex items-start gap-2.5 p-3 rounded-xl bg-primary/10 border border-primary/20 text-sm text-foreground leading-relaxed">
                <Megaphone class="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                <p class="whitespace-pre-line">{{ settings.loginMessage }}</p>
              </div>
              <div v-for="field in ['username', 'password']" :key="field">
                <p class="text-xs font-medium text-foreground mb-1.5">{{ $t(`common.${field}`) }}</p>
                <div class="w-full h-10 bg-background/70 border border-border rounded-lg"></div>
              </div>
              <div class="w-full h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center shadow-lg">{{ $t('auth.signIn') }}</div>
            </div>
          </div>
        </div>

        <!-- Pause screen: the real component, over a stand-in for the paused picture -->
        <div v-else class="w-full h-full bg-black relative overflow-hidden">
          <img v-if="hero.backdrop" :src="hero.backdrop" alt="" class="absolute inset-0 w-full h-full object-cover" />
          <img v-else :src="hero.cover" alt="" class="absolute inset-0 w-full h-full object-cover blur-sm scale-105" />
          <PauseScreen
            v-if="pauseMode !== 'simple'"
            :key="`${pauseMode}-${hero.id}`"
            :mode="pauseMode"
            :item="pauseItem"
            :credits="heroItem ? heroCredits : sampleCredits"
            :poster-url="heroItem ? '' : hero.cover"
            :current-time="pauseItem.duration * 0.42"
            :duration="pauseItem.duration"
            :season-rest="null"
          />
          <div v-else class="absolute inset-x-0 bottom-0 p-6 bg-gradient-to-t from-black/80 to-transparent text-white flex items-center gap-4">
            <Play class="w-7 h-7 fill-current" />
            <div class="flex-1 h-1.5 rounded-full bg-white/25"><div class="h-full w-[42%] rounded-full bg-white"></div></div>
            <span class="text-base tabular-nums text-white/80">{{ simpleTime }}</span>
          </div>
        </div>
      </div>
    </div>

    <p class="text-[12px] text-muted-foreground leading-snug">{{ caption }}</p>
  </div>
</template>

<script setup>
import AppLogo from './AppLogo.vue';
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { Search, Play, Film, Tv, Headphones, Book, Users, Star, Plus, LayoutGrid, Megaphone } from '@lucide/vue';
import api from '../api/client';
import { coverUrl } from '../utils/cover';
import PauseScreen from './PauseScreen.vue';
import { useThemeStore } from '../stores/theme';
import { ACCENT_OPTIONS, optionLabel } from '../constants/appearance';
import { releaseYear } from './shelf/cardInfo';
import { t } from '../i18n';

const props = defineProps({
  // { accentTheme, layoutMode, pageWidth, cardStyle, serverName, loginMessage, ratings, showMissingFilms, partyModeEnabled,
  //   pauseScreen, surface?, posterSize? } (the last two are this device's own when left out)
  settings: { type: Object, required: true },
  view: { type: String, default: 'shelf' },
  // Which screens to offer (ids from `views`); all of them by default.
  only: { type: Array, default: null }
});
defineEmits(['update:view']);

const views = computed(() => ['shelf', 'title', 'login', 'pause'].map((id) => ({ id, label: t(`preview.views.${id}`) })));

const themeStore = useThemeStore();
const shownViews = computed(() => (props.only ? views.value.filter((v) => props.only.includes(v.id)) : views.value));

// The virtual screen: app views at a laptop's 16:10, the player at 16:9, and the shelf on a
// 1920px monitor so the page width setting shows (Contained only differs past 1440px).
const virtualWidth = computed(() => (props.view === 'shelf' ? 1920 : 1280));
const virtualHeight = computed(() => ({ shelf: 1200, pause: 720 }[props.view] || 800));
const contained = computed(() => props.settings.pageWidth === 'contained');
const widthStyle = computed(() => (contained.value ? { maxWidth: '1440px' } : {}));
// Roughly what the real shelf fits: more posters per row when it uses the whole screen, and a
// step either way for the poster size (assets/main.css --poster-cols: two at full width).
const shelfColumns = computed(() => {
  const sidebar = props.settings.layoutMode === 'sidebar';
  const base = contained.value ? (sidebar ? 5 : 6) : (sidebar ? 8 : 9);
  const step = contained.value ? 1 : 2;
  const size = props.settings.posterSize || themeStore.posterSize;
  return base + (size === 'compact' ? step : size === 'large' ? -step : 0);
});
const frameEl = ref(null);
const frameWidth = ref(640);
const scale = computed(() => frameWidth.value / virtualWidth.value);
const frameHeight = computed(() => Math.round(virtualHeight.value * scale.value));
let observer = null;

const brand = computed(() => (props.settings.serverName || '').trim() || 'Plinthio');
const ratingsOn = computed(() => {
  const r = props.settings.ratings || {};
  return r.showPersonal || r.showCommunity || r.showExternal;
});
const pauseMode = computed(() => props.settings.pauseScreen || 'simple');
const cardStyle = computed(() => props.settings.cardStyle || 'detailed');
// As many list rows as fill the virtual screen below the header.
const LIST_ROWS = 11;

const navTabs = computed(() => [
  { label: t('common.all'), icon: LayoutGrid },
  { label: t('common.mediaTypes.movie'), icon: Film, active: true },
  { label: t('common.mediaTypes.show'), icon: Tv },
  { label: t('common.mediaTypes.book'), icon: Book },
  { label: t('common.mediaTypes.audiobook'), icon: Headphones }
]);

// Sample titles: the server's own movies when it has some, placeholders otherwise. The
// placeholder titles, names and genres stand in for library metadata, so they stay as-is;
// only the prose around them is translated.
const samples = ref([]);
const heroItem = ref(null);
const heroCredits = ref(null);
const PLACEHOLDER_TITLES = ['The Long Voyage', 'Northern Lights', 'City of Glass', 'Paper Moon', 'Harbour', 'The Quiet Year', 'Second Wind'];
const PLACEHOLDER_YEARS = ['2021', '2019', '2008', '1973', '2015', '2023', '2011'];
// A stand-in poster: a two-tone gradient with the title on it, so an empty server's preview
// still looks like a shelf rather than a row of grey boxes.
function samplePoster(title, i) {
  const hue = (i * 47 + 200) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,42%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},55%,12%)"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#g)"/><circle cx="300" cy="170" r="90" fill="hsla(${(hue + 180) % 360},70%,75%,0.35)"/>
<text x="32" y="540" font-family="system-ui,sans-serif" font-size="38" font-weight="700" fill="#fff">${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
const sampleCredits = computed(() => ({
  tagline: t('preview.sample.tagline'),
  crew: [{ name: 'Maren Holt', job: 'Director' }, { name: 'Tomas Reyes', job: 'Original Music Composer' }, { name: 'Ada Kwan', job: 'Director of Photography' }],
  cast: ['Ingrid Solberg', 'Theo Marsh', 'Nadia Farouk', 'Sam Okafor'].map((name, i) => ({ name, character: ['Elin', 'Jonah', 'Mira', 'The Harbourmaster'][i] })),
  studios: ['Northlight Pictures'],
  keywords: ['lighthouse', 'island', 'letters', 'second chances'],
  facts: { originalLanguage: 'en', budget: 18000000, revenue: 64000000 }
}));

const shelfCards = computed(() => Array.from({ length: shelfColumns.value * 3 }, (_, i) => {
  // A small library repeats rather than leaving gaps.
  const item = samples.value.length ? samples.value[i % samples.value.length] : null;
  const n = i % PLACEHOLDER_TITLES.length;
  return item
    ? { title: item.title, cover: coverUrl(item, { width: 300 }), year: releaseYear(item) }
    : { title: PLACEHOLDER_TITLES[n], cover: samplePoster(PLACEHOLDER_TITLES[n], i), year: PLACEHOLDER_YEARS[n] };
}));

const hero = computed(() => {
  const item = heroItem.value;
  if (!item) return { id: 0, title: 'The Long Voyage', cover: samplePoster('The Long Voyage', 0), backdrop: '', description: '' };
  return {
    id: item.id,
    title: item.title,
    cover: coverUrl(item, { width: 440 }),
    backdrop: coverUrl(item, { width: 1280 }),
    description: item.description
  };
});
const heroMeta = computed(() => {
  const item = heroItem.value;
  const parts = [];
  const year = (item?.release_date || '').slice(0, 4);
  parts.push(year || '2021');
  const minutes = Math.round((item?.duration || 7440) / 60);
  parts.push(t('preview.runtime', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }));
  if (item?.age_rating) parts.push(item.age_rating);
  parts.push(item?.genres ? String(item.genres).split(',').slice(0, 2).map((g) => g.trim()).join(', ') : 'Drama, Adventure');
  return parts.join(' · ');
});

const collectionCards = computed(() => {
  const owned = samples.value.slice(0, 3).map((item) => ({ title: item.title, cover: coverUrl(item, { width: 260 }) }));
  while (owned.length < 3) owned.push({ title: PLACEHOLDER_TITLES[owned.length + 1], cover: samplePoster(PLACEHOLDER_TITLES[owned.length + 1], owned.length + 1) });
  if (props.settings.showMissingFilms) {
    owned.push({ title: 'The Long Voyage II', cover: samplePoster('The Long Voyage II', 5), missing: true });
    owned.push({ title: 'The Long Voyage III', cover: samplePoster('The Long Voyage III', 6), missing: true });
  }
  return owned;
});

const pauseItem = computed(() => heroItem.value
  ? { ...heroItem.value, duration: heroItem.value.duration || 7440 }
  : {
      id: null,
      title: 'The Long Voyage',
      media_type: 'movie',
      description: t('preview.sample.description'),
      release_date: '2021-06-11',
      genres: 'Drama, Adventure',
      age_rating: 'PG-13',
      duration: 7440
    });
const simpleTime = computed(() => {
  const mins = Math.round(pauseItem.value.duration * 0.42 / 60);
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}:00`;
});

const caption = computed(() => {
  switch (props.view) {
    case 'title': return t('preview.captions.title');
    case 'login': return t('preview.captions.login');
    case 'pause': return ['simple', 'details', 'cinematic', 'bedtime'].includes(pauseMode.value)
      ? t(`preview.captions.pause.${pauseMode.value}`)
      : '';
    default: return t('preview.captions.shelf', {
      layout: t(`preview.layouts.${props.settings.layoutMode === 'sidebar' ? 'sidebar' : 'topnav'}`),
      width: t(`preview.widths.${contained.value ? 'contained' : 'full'}`),
      accent: optionLabel(ACCENT_OPTIONS, props.settings.accentTheme || 'zinc')
    });
  }
});

async function loadSamples() {
  try {
    const res = await api.get('/items', { params: { mediaType: 'movie', sort: 'added', limit: 30 } });
    samples.value = (res.data.items || []).filter((i) => i.cover_path);
    const first = samples.value[0];
    if (!first) return;
    const [full, credits] = await Promise.allSettled([
      api.get(`/items/${first.id}`),
      api.get(`/items/${first.id}/credits`)
    ]);
    heroItem.value = full.status === 'fulfilled' ? full.value.data.item : first;
    heroCredits.value = credits.status === 'fulfilled' ? credits.value.data.credits || null : null;
  } catch (e) {
    // Placeholders are fine.
  }
}

onMounted(() => {
  if (frameEl.value) {
    frameWidth.value = frameEl.value.clientWidth || 640;
    observer = new ResizeObserver(([entry]) => { frameWidth.value = entry.contentRect.width; });
    observer.observe(frameEl.value);
  }
  loadSamples();
});
onBeforeUnmount(() => observer?.disconnect());
</script>
