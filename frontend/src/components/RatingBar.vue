<template>
  <!-- Inline rating strip for header areas: your stars, then the server-wide average, then
       the world scores (TMDB, Rotten Tomatoes). Each part only renders when the admin has it switched on. -->
  <div
    v-if="item && customizationStore.ratingsEnabled"
    class="flex flex-wrap items-center gap-x-3 gap-y-1"
    :class="[justifyClass, compact ? 'text-[12px]' : 'text-xs']"
  >
    <div v-if="ratings.showPersonal" class="inline-flex items-center gap-1.5">
      <span v-if="!compact" :class="mutedClass" class="font-medium">{{ label || $t('title.rating.yourRating') }}</span>
      <StarRating
        :modelValue="userRating"
        :size="compact ? 'sm' : 'md'"
        @update:modelValue="rate"
      />
      <span v-if="saveError" class="text-destructive">{{ saveError }}</span>
    </div>

    <template v-if="summary">
      <span
        v-if="ratings.showPersonal && (summary.community || worldScores)"
        :class="[dividerClass, communityEmpty && !worldScores ? 'hidden sm:block' : '']"
        class="h-3.5 w-px"
      />

      <!-- An unrated title's "Plinthio —" is noise on a phone, where it wraps under the stars. -->
      <div
        v-if="summary.community"
        class="items-center gap-1"
        :class="communityEmpty ? 'hidden sm:inline-flex' : 'inline-flex'"
        :title="summary.community.count > 0
          ? $t('title.rating.community', { average: oneDecimal(summary.community.average), count: summary.community.count, users: $n(summary.community.count), server: serverName })
          : $t('title.rating.communityNone', { server: serverName })"
      >
        <Users class="w-3.5 h-3.5" :class="mutedClass" />
        <span :class="mutedClass">{{ serverName }}</span>
        <template v-if="summary.community.count > 0">
          <Star class="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
          <span :class="strongClass" class="font-semibold">{{ oneDecimal(summary.community.average) }}</span>
          <span :class="mutedClass">({{ $n(summary.community.count) }})</span>
        </template>
        <span v-else :class="mutedClass">—</span>
      </div>

      <div
        v-if="summary.external"
        class="inline-flex items-center gap-1"
        :title="$t('title.rating.tmdb', { rating: oneDecimal(summary.external.rating), scale: summary.external.scale, count: summary.external.votes, votes: $n(summary.external.votes) })"
      >
        <TmdbBadge />
        <span :class="strongClass" class="font-semibold">{{ oneDecimal(summary.external.rating) }}</span>
        <span :class="mutedClass">/{{ summary.external.scale }}</span>
      </div>

      <a
        v-if="tomatoes.length"
        href="https://mdblist.com"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex flex-wrap items-center gap-x-1.5 hover:underline"
        :title="$t('title.rating.tomatoes')"
        data-testid="rotten-tomatoes"
      >
        <span :class="mutedClass">Rotten Tomatoes</span>
        <span v-for="score in tomatoes" :key="score.kind" :title="score.label" class="inline-flex items-center gap-1 whitespace-nowrap">
          <component :is="score.icon" class="w-4 h-4 flex-shrink-0" />
          <span class="sr-only">{{ score.label }}</span>
          <span aria-hidden="true" :class="strongClass" class="font-semibold">{{ score.percent }}</span>
        </span>
      </a>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import api from '../api/client';
import { useCustomizationStore } from '../stores/customization';
import StarRating from './StarRating.vue';
import { Star, Users } from '@lucide/vue';
import TmdbBadge from './icons/TmdbBadge.vue';
import TomatoIcon from './icons/TomatoIcon.vue';
import PopcornIcon from './icons/PopcornIcon.vue';
import { t, n } from '../i18n';

const props = defineProps({
  item: { type: Object, default: null },
  // 'default' follows the app theme; 'dark' is for the players' black overlay headers.
  tone: { type: String, default: 'default' },
  compact: { type: Boolean, default: false },
  align: { type: String, default: 'start' }, // 'start' | 'center' | 'responsive' (centered on phones)
  // Replaces "Your rating", e.g. to say which volume of a series is being rated.
  label: { type: String, default: '' }
});

const emit = defineEmits(['rated']);

const customizationStore = useCustomizationStore();
const ratings = computed(() => customizationStore.ratings);
const serverName = computed(() => customizationStore.serverName || 'Plinthio');

const summary = ref(null);
const userRating = ref(null);
const saving = ref(false);
const saveError = ref('');

const justifyClass = computed(() => ({
  center: 'justify-center',
  responsive: 'justify-center md:justify-start'
}[props.align] || 'justify-start'));
const mutedClass = computed(() => (props.tone === 'dark' ? 'text-white/65' : 'text-muted-foreground'));
const strongClass = computed(() => (props.tone === 'dark' ? 'text-white' : 'text-foreground'));
// 4.5 → "4.5" / "4,5".
const oneDecimal = (value) => n(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const communityEmpty = computed(() => summary.value?.community?.count === 0);
// A tomato for critics and popcorn for the audience, named in the tooltip and to screen
// readers; whichever are known. Older servers don't send them.
const TOMATO_ICONS = { critics: TomatoIcon, audience: PopcornIcon };
const tomatoes = computed(() => ['critics', 'audience']
  .filter((kind) => summary.value?.rottenTomatoes?.[kind] != null)
  .map((kind) => {
    const percent = n(summary.value.rottenTomatoes[kind] / 100, { style: 'percent' });
    return { kind, percent, icon: TOMATO_ICONS[kind], label: t(`title.rating.${kind}`, { score: percent }) };
  }));
const worldScores = computed(() => !!summary.value?.external || tomatoes.value.length > 0);
const dividerClass = computed(() => (props.tone === 'dark' ? 'bg-white/25' : 'bg-border'));

let loadToken = 0;
async function load() {
  const itemId = props.item?.id;
  summary.value = null;
  saveError.value = '';
  userRating.value = props.item?.user_rating ?? null;
  if (!itemId || !customizationStore.ratingsEnabled) return;

  // Guards against a slow response for the previous item landing after a switch
  // (next episode, next volume).
  const token = ++loadToken;
  try {
    const res = await api.get(`/ratings/${itemId}`);
    if (token !== loadToken) return;
    summary.value = res.data;
    if ('userRating' in res.data) userRating.value = res.data.userRating;
  } catch (err) {
    console.warn('Failed to load ratings:', err);
  }
}

// The stars stay usable while a rating saves (disabling them would drop keyboard focus); a
// change made mid-save is sent once the first finishes, so only the latest value sticks. Each
// value remembers its item, since the bar can move on (next episode) mid-save.
let pending;
async function rate(value) {
  const itemId = props.item?.id;
  if (!itemId) return;
  userRating.value = value;
  saveError.value = '';
  if (saving.value) { pending = { itemId, value }; return; }
  saving.value = true;
  let next = { itemId, value };
  try {
    for (;;) {
      const res = await api.put(`/ratings/${next.itemId}`, { rating: next.value });
      // The last value for this item: it's saved, so report it.
      if (pending === undefined || pending.itemId !== next.itemId) {
        const rating = res.data.userRating ?? null;
        if (props.item?.id === next.itemId) {
          summary.value = res.data;
          userRating.value = rating;
        }
        emit('rated', { itemId: next.itemId, rating });
      }
      if (pending === undefined) break;
      next = pending;
      pending = undefined;
    }
  } catch (err) {
    pending = undefined;
    if (props.item?.id === next.itemId) {
      // Back to the last saved rating.
      userRating.value = summary.value?.userRating ?? props.item?.user_rating ?? null;
      saveError.value = err.response?.data?.error || t('title.rating.saveFailed');
    }
  } finally {
    saving.value = false;
  }
}

watch(() => [props.item?.id, customizationStore.ratingsEnabled], load, { immediate: true });
</script>
