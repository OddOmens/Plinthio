<template>
  <!-- Intro and credits, set while watching: the Skip buttons and Up next use them. Editors only
       (the server refuses anyone else). Lives inside the player's settings panel. -->
  <div class="space-y-3">
    <div class="flex items-center gap-2">
      <button
        type="button"
        @click="emit('back')"
        class="w-8 h-8 -ml-1 rounded-lg hover:bg-white/10 flex items-center justify-center flex-shrink-0"
        :aria-label="$t('common.back')"
        :title="$t('common.back')"
      >
        <ArrowLeft class="w-4 h-4" aria-hidden="true" />
      </button>
      <div class="min-w-0">
        <p class="text-sm font-semibold">{{ $t('player.video.markers.title') }}</p>
        <p class="text-[12px] text-white/50">{{ sourceLabel }}</p>
      </div>
    </div>

    <fieldset v-for="type in TYPES" :key="type" class="space-y-1.5">
      <legend class="text-[12px] font-semibold uppercase tracking-wider text-white/50 mb-1">
        {{ type === 'intro' ? $t('player.video.markers.intro') : $t('player.video.markers.credits') }}
      </legend>
      <div v-for="edge in EDGES" :key="edge" class="flex items-center gap-1.5">
        <label :for="`marker-${type}-${edge}`" class="text-xs text-white/70 w-16 flex-shrink-0">
          {{ edge === 'start' ? $t('player.video.markers.starts') : $t('player.video.markers.ends') }}
        </label>
        <input
          :id="`marker-${type}-${edge}`"
          v-model="draft[type][edge]"
          type="text"
          inputmode="numeric"
          placeholder="0:00"
          @change="tidy(type, edge)"
          class="w-[4.5rem] h-8 rounded-lg bg-white/10 border border-white/10 px-2 text-sm tabular-nums text-white placeholder:text-white/40 focus:outline-none focus:border-white/40"
        />
        <button
          type="button"
          @click="setNow(type, edge)"
          class="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium whitespace-nowrap"
          :title="$t('player.video.markers.nowHint', { time: clock(currentTime) })"
        >
          {{ $t('player.video.markers.now') }}
        </button>
        <button
          v-if="draft[type][edge]"
          type="button"
          @click="emit('seek', parse(draft[type][edge]))"
          class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center flex-shrink-0"
          :aria-label="$t('player.video.markers.jump', { time: draft[type][edge] })"
          :title="$t('player.video.markers.jump', { time: draft[type][edge] })"
        >
          <CornerDownRight class="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <button
        v-if="draft[type].start || draft[type].end"
        type="button"
        @click="clear(type)"
        class="text-xs text-white/60 hover:text-white underline underline-offset-2"
      >
        {{ type === 'intro' ? $t('player.video.markers.clearIntro') : $t('player.video.markers.clearCredits') }}
      </button>
    </fieldset>

    <p v-if="error" role="alert" class="text-xs text-red-300">{{ error }}</p>
    <p v-else-if="notice" role="status" class="text-xs text-emerald-300">{{ notice }}</p>

    <div class="flex flex-col gap-1.5">
      <button
        type="button"
        :disabled="busy || !dirty"
        @click="save()"
        class="min-h-9 py-1.5 px-3 rounded-lg bg-white text-black text-sm font-semibold hover:bg-white/90 disabled:opacity-40 transition"
      >
        {{ $t('player.video.markers.save') }}
      </button>
      <button
        v-if="isEpisode"
        type="button"
        :disabled="busy || !hasAny"
        @click="copyToSeason"
        class="min-h-9 py-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-medium disabled:opacity-40 transition"
      >
        {{ $t('player.video.markers.wholeSeason') }}
      </button>
      <button
        v-if="source === 'manual' || source === 'copied'"
        type="button"
        :disabled="busy"
        @click="reset"
        class="min-h-9 py-1.5 px-3 rounded-lg hover:bg-white/10 text-xs text-white/70 hover:text-white disabled:opacity-40 transition"
      >
        {{ $t('player.video.markers.useChapters') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue';
import { ArrowLeft, CornerDownRight } from '@lucide/vue';
import api from '../../api/client';
import { t } from '../../i18n';
import { formatClock } from '../../utils/time';

const props = defineProps({
  item: { type: Object, required: true },
  markers: { type: Array, default: () => [] },
  source: { type: String, default: null },
  currentTime: { type: Number, default: 0 },
  duration: { type: Number, default: 0 }
});
const emit = defineEmits(['back', 'seek', 'changed']);

const TYPES = ['intro', 'credits'];
const EDGES = ['start', 'end'];

const clock = (seconds) => formatClock(seconds);

// "1:23", "1:02:03", "83" or "83.5" → seconds; null when it isn't a time.
function parse(text) {
  const value = String(text ?? '').trim();
  if (!value) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(value)) return null;
  return value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

const draft = reactive({ intro: { start: '', end: '' }, credits: { start: '', end: '' } });
// Times taken from the player keep their fractions; typed ones are whole seconds.
const exact = reactive({ intro: { start: null, end: null }, credits: { start: null, end: null } });
const busy = ref(false);
const error = ref('');
const notice = ref('');

function fill(markers) {
  for (const type of TYPES) {
    const m = markers.find((x) => x.type === type);
    draft[type].start = m ? clock(m.startSeconds) : '';
    draft[type].end = m ? clock(m.endSeconds) : '';
    exact[type].start = m ? m.startSeconds : null;
    exact[type].end = m ? m.endSeconds : null;
  }
}
fill(props.markers);
watch(() => props.markers, (markers) => { if (!busy.value) fill(markers); });

function seconds(type, edge) {
  const typed = parse(draft[type][edge]);
  if (typed === null) return null;
  const precise = exact[type][edge];
  return precise !== null && clock(precise) === draft[type][edge] ? precise : typed;
}

function setNow(type, edge) {
  const now = Math.round(props.currentTime * 10) / 10;
  draft[type][edge] = clock(now);
  exact[type][edge] = now;
  notice.value = '';
}

function tidy(type, edge) {
  const value = parse(draft[type][edge]);
  if (value !== null) draft[type][edge] = clock(value);
  exact[type][edge] = null;
}

function clear(type) {
  draft[type].start = '';
  draft[type].end = '';
  exact[type].start = null;
  exact[type].end = null;
  notice.value = '';
}

const isEpisode = computed(() => ['show', 'anime'].includes(props.item.media_type) && props.item.series && props.item.volume != null);

// What the boxes say, as the server wants it; an error string when they don't make sense.
const built = computed(() => {
  const out = [];
  for (const type of TYPES) {
    const startText = draft[type].start.trim();
    const endText = draft[type].end.trim();
    if (!startText && !endText) continue;
    const start = seconds(type, 'start');
    const end = seconds(type, 'end');
    if (start === null || end === null) return { error: t('player.video.markers.bothTimes') };
    if (!(end > start)) return { error: t('player.video.markers.endAfterStart') };
    out.push({ type, startSeconds: start, endSeconds: end });
  }
  return { markers: out };
});

const hasAny = computed(() => (built.value.markers || []).length > 0 || props.markers.length > 0);

const dirty = computed(() => {
  const next = built.value.markers;
  if (!next) return true;
  if (next.length !== props.markers.length) return true;
  return next.some((m) => {
    const was = props.markers.find((x) => x.type === m.type);
    return !was || Math.abs(was.startSeconds - m.startSeconds) > 0.05 || Math.abs(was.endSeconds - m.endSeconds) > 0.05;
  });
});

const sourceLabel = computed(() => ({
  manual: t('player.video.markers.source.manual'),
  copied: t('player.video.markers.source.copied'),
  chapters: t('player.video.markers.source.chapters')
}[props.source] || t('player.video.markers.source.none')));

const failure = (err, fallback) => err.response?.data?.error || fallback;

async function save({ quiet = false } = {}) {
  error.value = '';
  notice.value = '';
  if (built.value.error) {
    error.value = built.value.error;
    return false;
  }
  busy.value = true;
  try {
    const res = await api.put(`/media/video/${props.item.id}/markers`, { markers: built.value.markers });
    emit('changed', { markers: res.data.markers || [], source: res.data.source || 'manual' });
    if (!quiet) notice.value = t('player.video.markers.saved');
    return true;
  } catch (err) {
    error.value = failure(err, t('player.video.markers.saveFailed'));
    return false;
  } finally {
    busy.value = false;
  }
}

async function copyToSeason() {
  if (dirty.value && !await save({ quiet: true })) return;
  error.value = '';
  notice.value = '';
  busy.value = true;
  try {
    const res = await api.post(`/media/video/${props.item.id}/markers/season`);
    const { copied = 0, skipped = 0 } = res.data || {};
    if (!copied && !skipped) notice.value = t('player.video.markers.noOtherEpisodes');
    else if (skipped) notice.value = `${t('player.video.markers.copied', { count: copied })} ${t('player.video.markers.keptOwn', { count: skipped })}`;
    else notice.value = t('player.video.markers.copied', { count: copied });
  } catch (err) {
    error.value = failure(err, t('player.video.markers.saveFailed'));
  } finally {
    busy.value = false;
  }
}

async function reset() {
  error.value = '';
  notice.value = '';
  busy.value = true;
  try {
    const res = await api.delete(`/media/video/${props.item.id}/markers`);
    const markers = res.data.markers || [];
    emit('changed', { markers, source: res.data.source || null });
    fill(markers);
    notice.value = markers.length ? t('player.video.markers.chaptersUsed') : t('player.video.markers.noChapters');
  } catch (err) {
    error.value = failure(err, t('player.video.markers.saveFailed'));
  } finally {
    busy.value = false;
  }
}
</script>
