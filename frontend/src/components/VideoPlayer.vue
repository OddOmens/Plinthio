<template>
  <div
    class="fixed inset-0 z-50 bg-black flex flex-col select-none"
    @mousemove="onPointerActivity"
    @touchstart="revealControls"
    @touchmove="revealControls"
  >
    <!-- Top bar, auto-hides during playback -->
    <header
      :class="[
        'absolute top-0 inset-x-0 z-20 transition-opacity duration-300 bg-gradient-to-b from-black/85 to-transparent pt-safe pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-8 flex items-start gap-3',
        controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      ]"
    >
      <button :aria-label="$t('player.video.backToShelf')"
        @click="closePlayer"
        class="w-11 h-11 rounded-xl bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition active:scale-95 flex-shrink-0 backdrop-blur-sm"
        :title="$t('player.video.backToShelf')"
      >
        <ArrowLeft class="w-5 h-5" />
      </button>

      <div class="min-w-0 flex-1 pt-1.5">
        <h2 class="text-base font-semibold text-white truncate drop-shadow">{{ item.title }}</h2>
        <p v-if="subtitleLine" class="text-sm text-white/70 truncate drop-shadow">{{ subtitleLine }}</p>
        <RatingBar :item="item" tone="dark" compact class="mt-1.5 drop-shadow" />
      </div>

      <button :aria-label="$t('player.video.castToTv')"
        v-if="castAvailable && !partyMode"
        @click="startCast"
        class="w-11 h-11 rounded-xl bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition active:scale-95 flex-shrink-0 backdrop-blur-sm"
        :title="$t('player.video.castToTv')"
      >
        <Cast class="w-5 h-5" />
      </button>

      <button aria-label="AirPlay"
        v-if="airplayAvailable && !partyMode"
        @click="startAirplay"
        class="w-11 h-11 rounded-xl bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition active:scale-95 flex-shrink-0 backdrop-blur-sm"
        title="AirPlay"
      >
        <MonitorSpeaker class="w-5 h-5" />
      </button>

      <slot name="header-actions" />

      <button :aria-label="$t('player.video.playbackSettings')"
        @click="settingsOpen = !settingsOpen"
        class="w-11 h-11 rounded-xl bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition active:scale-95 flex-shrink-0 backdrop-blur-sm"
        :title="$t('player.video.playbackSettings')"
      >
        <Settings class="w-5 h-5" />
      </button>
    </header>

    <!-- Quality / audio / subtitle picker -->
    <div
      v-if="settingsOpen"
      :class="[
        'absolute top-20 right-[max(1rem,env(safe-area-inset-right))] z-30 max-w-[calc(100vw-2rem)] rounded-xl bg-black/90 backdrop-blur border border-white/10 text-white p-3 space-y-3 max-h-[70dvh] overflow-y-auto',
        markerEditorOpen ? 'w-80' : 'w-64'
      ]"
    >
      <MarkerEditor
        v-if="markerEditorOpen"
        :item="item"
        :markers="markers"
        :source="markersSource"
        :current-time="videoTime"
        :duration="totalDuration"
        @back="markerEditorOpen = false"
        @seek="seekTo"
        @changed="onMarkersChanged"
      />
      <template v-else>
      <div v-if="!locked">
        <p class="text-[12px] font-semibold uppercase tracking-wider text-white/50 mb-1.5">{{ $t('player.video.skipBack') }}</p>
        <div class="flex flex-wrap gap-1">
          <button v-for="s in SKIP_CHOICES" :key="`b${s}`" type="button" @click="setSkip('back', s)" :class="skipChipClass(skipBack === s)">{{ skipLabel(s) }}</button>
        </div>
        <p class="text-[12px] font-semibold uppercase tracking-wider text-white/50 mt-2.5 mb-1.5">{{ $t('player.video.skipForward') }}</p>
        <div class="flex flex-wrap gap-1">
          <button v-for="s in SKIP_CHOICES" :key="`f${s}`" type="button" @click="setSkip('forward', s)" :class="skipChipClass(skipForward === s)">{{ skipLabel(s) }}</button>
        </div>
      </div>

      <div v-if="qualities.length > 1">
        <p class="text-[12px] font-semibold uppercase tracking-wider text-white/50 mb-1.5">{{ $t('player.video.quality') }}</p>
        <button
          @click="setQuality(-1)"
          :class="menuItemClass(selectedQuality === -1)"
        >
          {{ $t('player.video.auto') }}
        </button>
        <button
          v-for="(quality, index) in qualities"
          :key="quality.name"
          @click="setQuality(index)"
          :class="menuItemClass(selectedQuality === index)"
        >
          {{ quality.name }}
        </button>
      </div>

      <div v-if="audioTracks.length > 1">
        <p class="text-[12px] font-semibold uppercase tracking-wider text-white/50 mb-1.5">{{ $t('player.video.audio') }}</p>
        <button
          v-for="track in audioTracks"
          :key="track.index"
          @click="setAudioTrack(track.index)"
          :class="menuItemClass(selectedAudioTrack === track.index)"
        >
          {{ audioLabel(track) }}
        </button>
      </div>

      <div v-if="subtitles.length > 0 || burnInTracks.length > 0">
        <p class="text-[12px] font-semibold uppercase tracking-wider text-white/50 mb-1.5">{{ $t('player.video.subtitles') }}</p>
        <button @click="setSubtitle(null)" :class="menuItemClass(selectedSubtitle === null && selectedBurn === null)">
          {{ $t('common.off') }}
        </button>
        <button
          v-for="track in subtitles"
          :key="track.id"
          @click="setSubtitle(track.id)"
          :class="menuItemClass(selectedSubtitle === track.id)"
        >
          {{ subtitleLabel(track) }}
        </button>
        <button
          v-for="track in burnInTracks"
          :key="`burn-${track.index}`"
          @click="setBurnIn(track.index)"
          :class="menuItemClass(selectedBurn === track.index)"
          :title="$t('player.video.burnInHint')"
        >
          {{ subtitleLabel(track) }} · {{ $t('player.video.burnIn') }}
        </button>
      </div>

      <div>
        <p class="text-[12px] font-semibold uppercase tracking-wider text-white/50 mb-1.5">{{ $t('player.video.speed') }}</p>
        <div class="flex flex-wrap gap-1">
          <button v-for="rate in PLAYBACK_RATES" :key="rate" type="button" @click="setPlaybackRate(rate)" :class="skipChipClass(playbackRate === rate)">{{ $t('player.audio.rate', { rate: n(rate) }) }}</button>
        </div>
      </div>

      <p v-if="qualities.length <= 1 && audioTracks.length <= 1 && subtitles.length === 0 && burnInTracks.length === 0"
         class="text-xs text-white/50">
        {{ $t('player.video.noAlternateTracks') }}
      </p>

      <button
        v-if="canEditMarkers"
        type="button"
        @click="markerEditorOpen = true"
        class="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-sm transition"
      >
        <span>{{ $t('player.video.markers.title') }}</span>
        <ChevronRight class="w-4 h-4 text-white/50 flex-shrink-0" aria-hidden="true" />
      </button>
      </template>
    </div>

    <!-- Skip intro / credits -->
    <button
      v-if="activeMarker && !nextEpisode"
      @click="skipMarker"
      class="absolute bottom-24 right-4 z-30 px-4 py-2.5 rounded-xl bg-white/90 hover:bg-white text-black text-sm font-semibold shadow-lg transition active:scale-95"
    >
      {{ activeMarker.type === 'intro' ? $t('player.video.skipIntro') : $t('player.video.skipCredits') }}
    </button>

    <!-- Touch: skip buttons either side of the native play button. Hidden while the stream is
         preparing, when there's nothing to skip and they'd cover the status message. -->
    <template v-if="!useCustomScrubber && !locked && modeResolved && !errorMessage && !nextEpisode && !preparing">
      <button
        v-for="dir in ['back', 'forward']"
        :key="dir"
        type="button"
        @click.stop="skip(dir)"
        @contextmenu.prevent="settingsOpen = true"
        :aria-label="skipAria(dir)"
        :class="[
          'absolute top-1/2 -translate-y-1/2 z-20 w-16 h-16 rounded-full bg-black/45 backdrop-blur-sm text-white flex flex-col items-center justify-center transition-opacity duration-300 active:scale-95',
          dir === 'back' ? 'left-[12%]' : 'right-[12%]',
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        ]"
      >
        <RotateCcw v-if="dir === 'back'" class="w-6 h-6" />
        <RotateCw v-else class="w-6 h-6" />
        <span class="text-[11px] font-semibold leading-none mt-0.5">{{ skipLabel(dir === 'back' ? skipBack : skipForward) }}</span>
      </button>
    </template>

    <PauseScreen
      v-if="pauseScreenVisible"
      :mode="pauseMode"
      :item="item"
      :credits="pauseCredits"
      :current-time="videoTime"
      :duration="totalDuration"
      :season-rest="seasonRest"
    />

    <!-- Native controls on touch devices (fullscreen, PiP, AirPlay, captions; reliable on iOS).
         On a mouse the custom bar below replaces them: the only way to show a scrub preview. -->
    <video
      ref="videoEl"
      class="w-full h-full bg-black"
      :controls="!useCustomScrubber"
      :autoplay="!held"
      playsinline
      preload="metadata"
      @loadedmetadata="onLoadedMetadata"
      @timeupdate="onTimeUpdate"
      @play="onPlay"
      @pause="onPause"
      @ended="onEnded"
      @error="onError"
      @click="useCustomScrubber && togglePlay()"
    >
      <track
        v-if="activeSubtitleUrl"
        :key="activeSubtitleUrl"
        kind="subtitles"
        :src="activeSubtitleUrl"
        default
      />
    </video>

    <!-- Desktop control bar with scrub preview -->
    <div
      v-if="useCustomScrubber && !errorMessage"
      :class="[
        'absolute bottom-0 inset-x-0 z-20 transition-opacity duration-300 bg-gradient-to-t from-black/90 to-transparent pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-10 pb-[max(1rem,env(safe-area-inset-bottom))]',
        controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      ]"
    >
      <!-- Scrub preview thumbnail -->
      <div
        v-if="previewVisible && previewStyle"
        class="absolute bottom-20 rounded-lg overflow-hidden border border-white/20 shadow-2xl pointer-events-none"
        :style="{ left: `${previewLeft}px`, ...previewStyle }"
      />
      <p
        v-if="previewVisible"
        class="absolute bottom-16 text-[12px] font-mono text-white bg-black/80 px-1.5 py-0.5 rounded pointer-events-none"
        :style="{ left: `${previewLeft}px` }"
      >
        {{ formatClock(previewTime) }}
      </p>

      <div
        ref="scrubberEl"
        class="relative h-1.5 rounded-full bg-white/25 cursor-pointer group"
        @click="scrubTo"
        @mousemove="onScrubHover"
        @mouseleave="previewVisible = false"
      >
        <div
          class="absolute inset-y-0 left-0 rounded-full bg-primary"
          :style="{ width: `${progressPercent}%` }"
        />
        <div
          class="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-primary opacity-0 group-hover:opacity-100 transition-opacity"
          :style="{ left: `calc(${progressPercent}% - 6px)` }"
        />
      </div>

      <div class="flex items-center gap-3 mt-2.5 text-white">
        <button :aria-label="isPlaying ? $t('common.pause') : $t('common.play')" @click="togglePlay" class="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10 transition">
          <Pause v-if="isPlaying" class="w-5 h-5" />
          <Play v-else class="w-5 h-5 fill-current" />
        </button>
        <template v-if="!locked">
          <button
            v-for="dir in ['back', 'forward']"
            :key="dir"
            type="button"
            @click="skip(dir)"
            @contextmenu.prevent="settingsOpen = true"
            :aria-label="skipAria(dir)"
            :title="$t('player.video.skipHint', { action: skipAria(dir) })"
            class="h-9 px-1.5 flex items-center gap-1 rounded-lg hover:bg-white/10 transition"
          >
            <RotateCcw v-if="dir === 'back'" class="w-[18px] h-[18px]" />
            <RotateCw v-else class="w-[18px] h-[18px]" />
            <span class="text-[12px] font-semibold tabular-nums">{{ skipLabel(dir === 'back' ? skipBack : skipForward) }}</span>
          </button>
        </template>
        <span class="text-xs font-mono tabular-nums">
          {{ formatClock(videoTime) }} / {{ formatClock(totalDuration) }}
        </span>
        <div class="flex-1" />
        <button :aria-label="$t('player.video.toggleFullscreen')" @click="toggleFullscreen" class="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10 transition">
          <Maximize class="w-5 h-5" />
        </button>
      </div>
    </div>

    <!-- Preparing spinner while ffmpeg warms up -->
    <div
      v-if="preparing && !languagePrompt"
      class="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/70 pointer-events-none"
    >
      <Loader2 class="w-8 h-8 animate-spin text-white/80" />
      <p class="text-sm text-white/80">{{ preparingLabel }}</p>
    </div>

    <!-- Resume toast -->
    <Transition
      enter-active-class="transition duration-200"
      enter-from-class="opacity-0 translate-y-2"
      leave-active-class="transition duration-200"
      leave-to-class="opacity-0"
    >
      <div
        v-if="resumedFrom > 0 && showResumeToast"
        class="absolute bottom-24 left-1/2 -translate-x-1/2 z-20 bg-black/80 backdrop-blur-sm text-white text-sm px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-3 border border-white/10"
      >
        <span>{{ $t('player.video.resumedFrom', { time: formatClock(resumedFrom) }) }}</span>
        <button
          @click="restartFromBeginning"
          class="text-primary font-semibold hover:underline whitespace-nowrap"
        >
          {{ $t('player.video.startOver') }}
        </button>
      </div>
    </Transition>

    <!-- Up next (TV/anime). At the end it covers the player; while the credits play it sits in
         the corner so they keep playing behind it. -->
    <div
      v-if="nextEpisode"
      :class="upNextAtCredits
        ? 'absolute bottom-24 right-[max(1rem,env(safe-area-inset-right))] z-30 w-[min(22rem,calc(100vw-2rem))]'
        : 'absolute inset-0 z-30 flex items-center justify-center bg-black/85 backdrop-blur-sm px-6'"
    >
      <div class="w-full max-w-sm bg-card border border-border rounded-2xl p-5 shadow-2xl flex flex-col gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{{ $t('player.video.upNext') }}</p>
          <h3 class="text-base font-bold text-foreground mt-1 leading-snug">{{ nextEpisode.title }}</h3>
          <p v-if="nextEpisode.series" class="text-sm text-muted-foreground mt-0.5">{{ nextEpisode.series }}</p>
        </div>

        <div class="flex items-center gap-2">
          <button
            @click="playNextEpisode"
            class="flex-1 h-11 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold transition active:scale-95 flex items-center justify-center gap-2"
          >
            <Play class="w-4 h-4 fill-current" />
            {{ $t('player.video.playNow', { seconds: countdown }) }}
          </button>
          <button
            @click="cancelNextEpisode"
            class="h-11 px-4 rounded-xl border border-border text-sm font-medium text-foreground hover:bg-muted transition active:scale-95"
          >
            {{ $t('common.cancel') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Asked before an anime episode starts in a language that isn't the viewer's, with no
         subtitles about to show. The stream isn't loaded until they answer. -->
    <div
      v-if="languagePrompt && !errorMessage"
      role="dialog"
      aria-modal="true"
      :aria-label="$t('player.video.language.title', { language: languagePrompt.audioName })"
      class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center"
    >
      <div class="w-12 h-12 rounded-xl bg-white/10 text-white flex items-center justify-center">
        <Languages class="w-6 h-6" />
      </div>
      <div>
        <h3 class="text-base font-semibold text-white">{{ $t('player.video.language.title', { language: languagePrompt.audioName }) }}</h3>
        <p class="text-sm text-white/70 mt-1 max-w-md">
          {{ languagePrompt.subs ? $t('player.video.language.subsOff') : $t('player.video.language.noSubs', { language: languagePrompt.mineName }) }}
          {{ $t('player.video.language.remember') }}
        </p>
      </div>
      <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto max-w-xs sm:max-w-none">
        <button
          v-if="languagePrompt.subs"
          @click="answerLanguagePrompt('subtitles')"
          class="h-11 px-4 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold transition active:scale-95"
        >
          {{ languagePrompt.subsName ? $t('player.video.language.withSubtitlesIn', { language: languagePrompt.subsName }) : $t('player.video.language.withSubtitles') }}
        </button>
        <button
          v-if="languagePrompt.dub"
          @click="answerLanguagePrompt('dub')"
          :class="['h-11 px-4 rounded-xl text-sm font-semibold transition active:scale-95', languagePrompt.subs ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-primary text-primary-foreground hover:bg-primary/90']"
        >
          {{ $t('player.video.language.inLanguage', { language: languagePrompt.mineName }) }}
        </button>
        <button
          @click="answerLanguagePrompt('original')"
          class="h-11 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition active:scale-95"
        >
          {{ $t('player.video.language.anyway') }}
        </button>
      </div>
      <button @click="closePlayer" class="text-xs text-white/50 hover:text-white underline underline-offset-2">{{ $t('common.cancel') }}</button>
    </div>

    <!-- Playback error -->
    <div
      v-if="errorMessage"
      class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center"
    >
      <div class="w-12 h-12 rounded-xl bg-destructive/15 text-destructive flex items-center justify-center">
        <AlertCircle class="w-6 h-6" />
      </div>
      <div>
        <h3 class="text-base font-semibold text-white">{{ $t('player.video.cantPlay') }}</h3>
        <p class="text-sm text-white/70 mt-1 max-w-md">{{ errorMessage }}</p>
        <a
          v-if="errorCode"
          :href="`/docs#${errorCode}`"
          target="_blank"
          rel="noopener"
          class="inline-block mt-2 text-xs font-mono text-white/50 hover:text-white underline underline-offset-2"
        >
          {{ $t('player.video.errorHelp', { code: errorCode }) }}
        </a>
      </div>
      <div class="flex items-center gap-2">
        <button
          @click="retryPlayback"
          class="px-4 py-2 rounded-xl bg-white text-black hover:bg-white/90 text-sm font-medium transition"
        >
          {{ $t('player.video.retry') }}
        </button>
        <button
          @click="closePlayer"
          class="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition"
        >
          {{ $t('player.video.backToShelf') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { translateServerMessage } from '../i18n/serverErrors';
import { loadCastSdk } from '../utils/cast';
import { getMediaToken, setMediaToken } from '../utils/mediaToken';
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import Hls from 'hls.js';
import api from '../api/client';
import { useViewSession } from '../composables/useViewSession';
import RatingBar from './RatingBar.vue';
import MarkerEditor from './player/MarkerEditor.vue';
import PauseScreen from './PauseScreen.vue';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import { t, n, locale, languageName } from '../i18n';
import { languageCode, isLanguage } from '../utils/languages';
import { formatClock } from '../utils/time';
import { isVideo } from '../utils/mediaVocab';
import {
  ArrowLeft, AlertCircle, Loader2, Play, Pause, Maximize,
  Settings, Cast, MonitorSpeaker, RotateCcw, RotateCw, Languages, ChevronRight
} from '@lucide/vue';

const viewSession = useViewSession();

const props = defineProps({
  item: { type: Object, required: true },
  // In a watch party (views/PartyView.vue) the party decides position and play/pause: no
  // resume-from-where-you-left-off, no casting, and without control the buttons are locked.
  partyMode: { type: Boolean, default: false },
  canControl: { type: Boolean, default: true },
  // Held behind the opening sequence (views/TitleView.vue): the stream loads but doesn't
  // play until the clip ends, so the title starts the moment it does.
  held: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'play-next']);
// Locked: a party guest while the host keeps control — no seeking. Play/pause stay usable
// (a browser that blocks autoplay needs a tap to start), and the party page puts a guest
// back in step if they pause or seek anyway (see PartyView).
const locked = computed(() => props.partyMode && !props.canControl);

const nextEpisode = ref(null);
const countdown = ref(0);
let countdownTimer = null;
// Up next offered as the credits start (a corner card), not at the very end.
const upNextAtCredits = ref(false);
// Cancelled during these credits: not offered again until playback leaves them.
let creditsDismissed = false;

const videoEl = ref(null);
const controlsVisible = ref(true);
const resumedFrom = ref(0);
const showResumeToast = ref(false);
const errorMessage = ref('');
const errorCode = ref('');

// 'direct' plays the file as-is with range seeking. 'remux'/'transcode' go out as segmented
// HLS (backend services/hls.js), so seeking works normally.
const playbackMode = ref('direct');
const totalDuration = ref(0);
const preparing = ref(true);
const videoTime = ref(0);
// The <video> element stays unattached until the probe answers, so an HEVC file doesn't
// briefly start a direct stream (and trip the decode error) before we know it needs HLS.
const modeResolved = ref(false);

let hideTimer = null;
let saveTimer = null;
let lastSavedTime = 0;
let hls = null;

// Reactive so an expired media token can be swapped for a fresh one mid-session (see
// renewMediaToken): every URL below is recomputed from it.
const mediaToken = ref(getMediaToken() || '');
const isTranscoding = computed(() => playbackMode.value !== 'direct');

const settingsOpen = ref(false);
const qualities = ref([]);
const audioTracks = ref([]);
const subtitles = ref([]);
const selectedQuality = ref(-1); // -1 = let hls.js pick by bandwidth
const selectedAudioTrack = ref(0);
const selectedSubtitle = ref(null);
// Picture subtitles (Blu-ray PGS, DVD) can't be shown as text; the server draws the chosen one
// into a converted picture instead (?burn=), which means going through HLS.
const burnInTracks = ref([]);
const selectedBurn = ref(null);
// The sizes on offer as the title plays, and once a drawn-in subtitle makes it a conversion.
let baseQualities = [];
let transcodeQualities = [];
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const playbackRate = ref(1);

// Intro and credits ranges, for the skip buttons and Up next. `markersSource` says where they
// came from: 'manual', 'copied', 'chapters' or null (services/introMarkers.js).
const markers = ref([]);
const markersSource = ref(null);
const markerEditorOpen = ref(false);

const scrubberEl = ref(null);
const trickplay = ref(null);
const previewVisible = ref(false);
const previewLeft = ref(0);
const previewTime = ref(0);
const isPlaying = ref(false);

const useCustomScrubber = window.matchMedia?.('(pointer: fine)').matches ?? true;

const isClientHevcSupported = () => {
  return typeof MediaSource !== 'undefined' &&
    (MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"') ||
     MediaSource.isTypeSupported('video/mp4; codecs="hev1.1.6.L93.B0"'));
};

// A browser that can't play AV1 (e.g. Safari without a hardware decoder) sends the codecs it
// does play, so the server converts AV1 for it. Browsers that play AV1 send nothing.
const clientVideoCodecs = () => {
  if (document.createElement('video').canPlayType('video/mp4; codecs="av01.0.05M.08"')) return null;
  return ['h264', 'vp8', 'vp9', ...(isClientHevcSupported() ? ['hevc'] : [])].join(',');
};

// Set when the server has a converted copy of this title that this browser plays (see playback-info).
const useCompatCopy = ref(false);

const streamUrl = computed(() => {
  const base = `/api/media/video/${props.item.id}`;
  const hevc = isClientHevcSupported() ? '&clientHevc=1' : '';
  const codecs = clientVideoCodecs();
  const extra = `${codecs ? `&videoCodecs=${codecs}` : ''}${useCompatCopy.value ? '&copy=1' : ''}`;
  return isTranscoding.value
    ? `${base}/hls/master.m3u8?audio=${selectedAudioTrack.value}&token=${mediaToken.value}${hevc}${extra}${selectedBurn.value != null ? `&burn=${selectedBurn.value}` : ''}`
    : `${base}/stream?token=${mediaToken.value}${useCompatCopy.value ? '&copy=1' : ''}`;
});

const activeSubtitleUrl = computed(() => selectedSubtitle.value
  ? `/api/media/video/${props.item.id}/subtitles/${selectedSubtitle.value}.vtt?token=${mediaToken.value}`
  : null);

const progressPercent = computed(() => totalDuration.value > 0
  ? Math.min(100, (videoTime.value / totalDuration.value) * 100)
  : 0);

// The marker covering the current position, if any — drives the skip button.
const activeMarker = computed(() => markers.value.find(
  (m) => videoTime.value >= m.startSeconds && videoTime.value < m.endSeconds
) || null);

const castReady = ref(!!window.cast?.framework);
const castAvailable = computed(() => castReady.value);
const airplayAvailable = computed(() => typeof window.WebKitPlaybackTargetAvailabilityEvent !== 'undefined');
function onCastReady() { castReady.value = true; }

function menuItemClass(active) {
  return [
    'w-full text-left px-2.5 py-1.5 rounded-lg text-sm transition',
    active ? 'bg-primary text-primary-foreground font-semibold' : 'hover:bg-white/10'
  ];
}

// "jpn" → "Japanese", in the viewer's language; a tag the list doesn't know shows as it is.
function trackLanguage(track) {
  const code = languageCode(track.language);
  return code ? languageName(code) : track.language;
}

function audioLabel(track) {
  const parts = [trackLanguage(track) || t('player.video.track', { number: track.index + 1 })];
  if (track.title) parts.push(track.title);
  if (track.channels > 2) parts.push(t('player.video.channels', { count: track.channels }));
  return parts.join(' · ');
}

function subtitleLabel(track) {
  const parts = [trackLanguage(track) || t('player.video.track', { number: track.index + 1 })];
  if (track.title) parts.push(track.title);
  if (track.forced) parts.push(t('player.video.forced'));
  return parts.join(' · ');
}

// Quality is an hls.js level switch, so it applies without reloading or losing position.
// Safari's native HLS doesn't expose level selection to JS, hence the guard.
function setQuality(index) {
  selectedQuality.value = index;
  if (hls) hls.currentLevel = index;
  settingsOpen.value = false;
}

// The file played as it is always sounds its own default track, so choosing another one
// means going through the server, which sends the chosen track.
function chooseAudioTrack(index) {
  selectedAudioTrack.value = index;
  if (!isTranscoding.value) playbackMode.value = 'remux';
}

// Audio track selection changes which stream ffmpeg muxes, so it needs a new master
// playlist — position is restored afterwards so the switch isn't disruptive.
function setAudioTrack(index) {
  if (index === selectedAudioTrack.value) return;
  chooseAudioTrack(index);
  settingsOpen.value = false;

  const resumeAt = videoTime.value;
  preparing.value = true;
  attachStream();
  const video = videoEl.value;
  if (!video) return;
  video.addEventListener('loadedmetadata', () => {
    video.currentTime = resumeAt;
    video.play().catch(() => {});
  }, { once: true });
}

function setSubtitle(trackId) {
  selectedSubtitle.value = trackId;
  settingsOpen.value = false;
  if (selectedBurn.value != null) setBurnIn(null);
}

// Reloads the stream at the same spot with (or without) a subtitle drawn into the picture.
function setBurnIn(index) {
  settingsOpen.value = false;
  if (index === selectedBurn.value) return;
  selectedBurn.value = index;
  qualities.value = index != null ? transcodeQualities : baseQualities;
  selectedQuality.value = -1;
  if (index != null) {
    selectedSubtitle.value = null;
    if (!isTranscoding.value) playbackMode.value = 'remux';
  }
  const resumeAt = videoTime.value;
  preparing.value = true;
  attachStream();
  const video = videoEl.value;
  if (!video) return;
  video.addEventListener('loadedmetadata', () => {
    video.currentTime = resumeAt;
    video.playbackRate = playbackRate.value;
    video.play().catch(() => {});
  }, { once: true });
}

function setPlaybackRate(rate) {
  playbackRate.value = rate;
  if (videoEl.value) videoEl.value.playbackRate = rate;
}

// ── Subtitles by default, and the language question ─────────────────────────────────────
// Subtitles start on when the viewer (Settings → Appearance) or the server (Admin →
// Playback) says so, in the language chosen there; 'auto' is the viewer's own.
const myLanguage = computed(() => locale.value);
const subtitlePreference = computed(() => useCustomizationStore().effectiveSubtitles(useAuthStore().user));
const subtitleLanguage = computed(() => (subtitlePreference.value.language === 'auto' ? myLanguage.value : subtitlePreference.value.language));

// The full subtitles in a language (not a forced track, which only covers signs and songs).
// A track that doesn't say its language stands in when none says the right one: a lone
// subtitle file beside a video is usually in the household's language.
function subtitlesIn(code) {
  const full = subtitles.value.filter((track) => !track.forced);
  return full.find((track) => isLanguage(track, code)) || full.find((track) => !languageCode(track.language)) || null;
}

// The track that sounds when nothing is chosen: the first one through the server, the
// file's own default when it plays as it is.
function soundingTrack() {
  const tracks = audioTracks.value;
  if (isTranscoding.value) return tracks[selectedAudioTrack.value] || tracks[0] || null;
  return tracks.find((track) => track.isDefault) || tracks[0] || null;
}

// What was answered for a series is kept on the device, so the rest of it plays the same
// way without asking again.
const LANGUAGE_ANSWERS = 'plinthio_language_answers';
const seriesKey = () => `${props.item.library_id || ''}:${props.item.series || props.item.id}`;

function rememberedAnswer() {
  try {
    return JSON.parse(localStorage.getItem(LANGUAGE_ANSWERS) || '{}')[seriesKey()] || null;
  } catch {
    return null;
  }
}

function rememberAnswer(choice) {
  try {
    const all = JSON.parse(localStorage.getItem(LANGUAGE_ANSWERS) || '{}');
    delete all[seriesKey()];
    all[seriesKey()] = choice;
    // Newest last; the oldest series fall off.
    const kept = Object.fromEntries(Object.entries(all).slice(-200));
    localStorage.setItem(LANGUAGE_ANSWERS, JSON.stringify(kept));
  } catch {
    // Storage unavailable: it just asks again next episode.
  }
}

const languagePrompt = ref(null);

// For anime: is this about to play in a language the viewer doesn't have set, with no
// subtitles showing? Null when there's nothing to ask (including when the file doesn't say
// what language it's in). Not asked in a watch party, where everyone starts together.
function languageQuestion() {
  if (props.partyMode || props.item.media_type !== 'anime') return null;
  const audio = languageCode(soundingTrack()?.language);
  if (!audio || audio === myLanguage.value) return null;
  const showing = subtitles.value.find((track) => track.id === selectedSubtitle.value);
  if (showing && !showing.forced) return null;

  const subs = subtitlesIn(subtitleLanguage.value) || (subtitleLanguage.value !== myLanguage.value ? subtitlesIn(myLanguage.value) : null);
  const subsCode = subs && languageCode(subs.language);
  return {
    audioName: languageName(audio),
    mineName: languageName(myLanguage.value),
    dub: audioTracks.value.find((track) => isLanguage(track, myLanguage.value)) || null,
    subs,
    subsName: subsCode ? languageName(subsCode) : ''
  };
}

function applyLanguageChoice(choice, question) {
  if (choice === 'subtitles' && question.subs) selectedSubtitle.value = question.subs.id;
  if (choice === 'dub' && question.dub) chooseAudioTrack(question.dub.index);
}

function answerLanguagePrompt(choice) {
  applyLanguageChoice(choice, languagePrompt.value);
  rememberAnswer(choice);
  languagePrompt.value = null;
  beginPlayback();
}

// Called once the tracks are known, before the stream is attached. Returns true when the
// viewer has to answer first.
function chooseLanguages() {
  if (subtitlePreference.value.on && !props.partyMode) {
    const wanted = subtitlesIn(subtitleLanguage.value);
    if (wanted) selectedSubtitle.value = wanted.id;
  }
  const question = languageQuestion();
  if (!question) return false;
  const past = rememberedAnswer();
  const usable = past === 'original' || (past === 'subtitles' && question.subs) || (past === 'dub' && question.dub);
  if (usable) {
    applyLanguageChoice(past, question);
    return false;
  }
  languagePrompt.value = question;
  return true;
}

// ── Skip back / forward ─────────────────────────────────────────────────────────────────
// Each person picks their own jumps (Settings → Skip, or right-click a skip button); they
// follow them to every device. The arrow keys use the same amounts.
const authStore = useAuthStore();
// Editors set a title's intro and credits from the settings panel (not in a watch party).
const canEditMarkers = computed(() => authStore.isEditor && !props.partyMode);
watch(settingsOpen, (open) => { if (!open) markerEditorOpen.value = false; });
const SKIP_CHOICES = [5, 10, 15, 30, 60, 300];
const skipPrefs = ref({ back: 10, forward: 30, ...(authStore.user?.preferences?.videoSkip || {}) });
const skipBack = computed(() => skipPrefs.value.back);
const skipForward = computed(() => skipPrefs.value.forward);

function skipLabel(seconds) {
  return seconds >= 60
    ? t('player.units.minutesShort', { count: seconds / 60 })
    : t('player.units.secondsShort', { count: seconds });
}
function skipAria(dir) {
  const s = dir === 'back' ? skipBack.value : skipForward.value;
  if (s >= 60) {
    return dir === 'back'
      ? t('player.video.skipAria.backMinutes', { count: s / 60 })
      : t('player.video.skipAria.forwardMinutes', { count: s / 60 });
  }
  return dir === 'back'
    ? t('player.video.skipAria.backSeconds', { count: s })
    : t('player.video.skipAria.forwardSeconds', { count: s });
}
function skipChipClass(active) {
  return [
    'min-w-[2.75rem] px-2 py-1 rounded-md text-xs font-semibold transition',
    active ? 'bg-primary text-primary-foreground' : 'bg-white/10 hover:bg-white/20'
  ];
}
function skip(dir) {
  seekTo(virtualTime.value + (dir === 'back' ? -skipBack.value : skipForward.value));
  revealControls();
}
async function setSkip(dir, seconds) {
  skipPrefs.value = { ...skipPrefs.value, [dir]: seconds };
  try {
    const res = await api.patch('/users/preferences', { videoSkip: skipPrefs.value });
    if (authStore.user && res.data.preferences) {
      authStore.user = { ...authStore.user, preferences: res.data.preferences };
      authStore.persistUser();
    }
  } catch (err) {
    // Still applies for this session.
  }
}

// ── Pause screen ────────────────────────────────────────────────────────────────────────
// After a few idle seconds paused, PauseScreen fades in; any movement, touch or key hides it.
const customizationStore = useCustomizationStore();
const PAUSE_IDLE_MS = 2500;
const pauseMode = computed(() => customizationStore.effectivePauseScreen(authStore.user));
const pauseIdle = ref(false);
const pauseCredits = ref(null);
const seasonRest = ref(null);
let pauseTimer = null;
let pauseDataLoaded = false;

const pauseScreenVisible = computed(() => pauseIdle.value && pauseMode.value !== 'simple' &&
  !settingsOpen.value && !errorMessage.value && !nextEpisode.value && !preparing.value);

function armPauseScreen() {
  clearTimeout(pauseTimer);
  pauseIdle.value = false;
  if (pauseMode.value === 'simple' || !videoEl.value?.paused) return;
  pauseTimer = setTimeout(() => {
    if (!videoEl.value?.paused) return;
    pauseIdle.value = true;
    controlsVisible.value = false;
    loadPauseData();
  }, PAUSE_IDLE_MS);
}

async function loadPauseData() {
  if (pauseDataLoaded) return;
  pauseDataLoaded = true;
  const isEpisode = ['show', 'anime'].includes(props.item.media_type);
  if (pauseMode.value !== 'bedtime' && isVideo(props.item.media_type)) {
    try {
      pauseCredits.value = (await api.get(`/items/${props.item.id}/credits`)).data.credits || null;
    } catch (err) { /* the file's own details are enough */ }
  }
  if (pauseMode.value === 'bedtime' && isEpisode && props.item.series && props.item.volume != null) {
    try {
      const res = await api.get('/items', { params: { series: props.item.series } });
      const season = Math.floor(props.item.volume);
      const rest = (res.data.items || []).filter((i) => i.volume != null && i.volume > props.item.volume && Math.floor(i.volume) === season);
      seasonRest.value = { count: rest.length, seconds: rest.reduce((sum, i) => sum + (i.duration || 0), 0) };
    } catch (err) { /* just the clock, then */ }
  }
}

function onPlay() {
  isPlaying.value = true;
  clearTimeout(pauseTimer);
  pauseIdle.value = false;
}
function onPause() {
  isPlaying.value = false;
  saveProgress();
  armPauseScreen();
}

// Chrome sends a mousemove with no movement when what's under a still pointer changes (the
// pause screen appearing, say); only a real move counts.
function onPointerActivity(e) {
  if (e && e.movementX === 0 && e.movementY === 0) return;
  revealControls();
}

function skipMarker() {
  const marker = activeMarker.value;
  if (marker) seekTo(marker.endSeconds);
}

function togglePlay() {
  const video = videoEl.value;
  if (!video) return;
  video.paused ? video.play().catch(() => {}) : video.pause();
}

function toggleFullscreen() {
  const container = videoEl.value?.parentElement;
  if (!document.fullscreenElement) container?.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.();
}

function scrubTo(event) {
  if (locked.value) return;
  const rect = scrubberEl.value?.getBoundingClientRect();
  if (!rect || !totalDuration.value) return;
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  seekTo(ratio * totalDuration.value);
}

// Positions the preview thumbnail by cropping the right tile out of the right sprite sheet,
// using CSS background offsets rather than slicing images client-side.
function onScrubHover(event) {
  const rect = scrubberEl.value?.getBoundingClientRect();
  if (!rect || !totalDuration.value) return;

  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  previewTime.value = ratio * totalDuration.value;
  previewLeft.value = Math.max(0, Math.min(rect.width - 160, event.clientX - rect.left - 80));
  previewVisible.value = !!trickplay.value;
}

const previewStyle = computed(() => {
  const index = trickplay.value;
  if (!index) return null;

  const tile = Math.min(index.tileCount - 1, Math.floor(previewTime.value / index.interval));
  const sheet = Math.floor(tile / (index.columns * index.rows));
  const withinSheet = tile % (index.columns * index.rows);
  const column = withinSheet % index.columns;
  const row = Math.floor(withinSheet / index.columns);

  return {
    width: `${index.tileWidth}px`,
    height: `${index.tileHeight}px`,
    backgroundImage: `url(/api/media/video/${props.item.id}/trickplay/sheet_${sheet}.jpg?token=${mediaToken.value})`,
    backgroundPosition: `-${column * index.tileWidth}px -${row * index.tileHeight}px`
  };
});

async function loadTrickplay() {
  try {
    const res = await api.get(`/media/video/${props.item.id}/trickplay/index.json`);
    // 204 means this file has no sheets; previews simply stay off.
    if (res.status === 200) trickplay.value = res.data;
  } catch (err) {
    // Previews are a nicety — never block playback on them.
  }
}

async function loadMarkers() {
  try {
    const res = await api.get(`/media/video/${props.item.id}/markers`);
    markers.value = res.data.markers || [];
    markersSource.value = res.data.source || null;
  } catch (err) {
    markers.value = [];
    markersSource.value = null;
  }
}

function onMarkersChanged({ markers: next, source }) {
  markers.value = next;
  markersSource.value = source;
}

// The Cast receiver fetches the stream itself, so it needs an absolute URL carrying the
// token — it has no access to this browser's session. A direct-play file is handed over as
// its own container; anything else goes over as HLS, which Chromecast plays natively.
async function startCast() {
  if (!window.cast?.framework) return;

  const context = cast.framework.CastContext.getInstance();
  try {
    await context.requestSession();
    const session = context.getCurrentSession();
    if (!session) return;

    const absoluteUrl = new URL(streamUrl.value, window.location.origin).href;
    const contentType = isTranscoding.value ? 'application/vnd.apple.mpegurl' : 'video/mp4';

    const mediaInfo = new chrome.cast.media.MediaInfo(absoluteUrl, contentType);
    mediaInfo.metadata = new chrome.cast.media.GenericMediaMetadata();
    mediaInfo.metadata.title = props.item.title;

    const request = new chrome.cast.media.LoadRequest(mediaInfo);
    request.currentTime = videoTime.value;

    await session.loadMedia(request);
    videoEl.value?.pause();
  } catch (err) {
    console.warn('Cast failed:', err);
  }
}

function startAirplay() {
  videoEl.value?.webkitShowPlaybackTargetPicker?.();
}

const virtualTime = computed(() => videoTime.value);

const preparingLabel = computed(() => {
  if (playbackMode.value === 'transcode') return t('player.video.preparing.transcode');
  if (playbackMode.value === 'remux') return t('player.video.preparing.remux');
  return t('player.video.preparing.direct');
});

// Attaches the resolved stream to the <video> element: hls.js for the remux/transcode path
// on browsers without native HLS (everything but Safari), native <video>.src everywhere else
// (direct-play files, and Safari's built-in HLS support).
function attachStream() {
  const video = videoEl.value;
  if (!video) return;
  teardownHls();

  if (isTranscoding.value && Hls.isSupported()) {
    hls = new Hls({
      // Generous buffer for LAN — plenty of bandwidth to fill it, and a bigger buffer
      // means scrubbing forward never hits a gap even mid-encode.
      maxBufferLength: 60,
      maxMaxBufferLength: 120
      // No Authorization header: the server only accepts a media token in the URL, and writes
      // ?token= into every variant and segment URL.
    });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data.fatal) return;
      console.error('[video] hls.js fatal error:', data.type, data.details, data.response);
      handleHlsFatal(data);
    });
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      hls.currentLevel = selectedQuality.value;
    });
    hls.loadSource(streamUrl.value);
    hls.attachMedia(video);
  } else {
    // Either direct-play, or an HLS stream on a browser (Safari/iOS) that plays it natively.
    video.src = streamUrl.value;
  }
}

function teardownHls() {
  if (hls) {
    hls.destroy();
    hls = null;
  }
  if (props.item?.id) {
    api.post(`/media/video/${props.item.id}/hls/stop`).catch(() => {});
  }
}

// Episodes carry a series name and a season/episode-encoded volume; movies just have a year.
const subtitleLine = computed(() => {
  const parts = [];
  if (props.item.series && props.item.series !== props.item.title) parts.push(props.item.series);
  if (props.item.release_date) parts.push(props.item.release_date);
  return parts.join(' · ');
});

function revealControls() {
  controlsVisible.value = true;
  if (pauseIdle.value || videoEl.value?.paused) armPauseScreen();
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (videoEl.value && !videoEl.value.paused) controlsVisible.value = false;
  }, 3000);
}

function onLoadedMetadata() {
  const video = videoEl.value;
  if (!video) return;
  preparing.value = false;
  // A new source starts at normal speed; keep the one chosen.
  video.playbackRate = playbackRate.value;

  // A growing HLS event-playlist can under-report its own duration while ffmpeg is still
  // encoding, so the server-provided probe/scan duration is the reliable total.
  if (!isTranscoding.value) {
    totalDuration.value = video.duration || props.item.duration || 0;
  }

  // Resume where they left off, but not if they were basically at the end — otherwise
  // reopening a finished item drops you on the closing credits with nothing left to watch.
  // A party starts wherever the party is, not where you personally left off.
  const saved = props.partyMode ? 0 : (props.item.current_time || 0);
  const nearEnd = totalDuration.value > 0 && saved > 0 && saved / totalDuration.value >= 0.98;

  if (saved > 10 && !nearEnd) {
    video.currentTime = saved;
    resumedFrom.value = saved;
    showResumeToast.value = true;
    setTimeout(() => { showResumeToast.value = false; }, 6000);
  }
}

function onTimeUpdate() {
  const video = videoEl.value;
  if (!video) return;
  videoTime.value = video.currentTime;
  // Throttle: timeupdate fires ~4x/second, we only persist every 5s of playback.
  if (Math.abs(virtualTime.value - lastSavedTime) >= 5) {
    saveProgress();
  }
}

// HLS is segmented, so seeking in either mode is a normal currentTime jump.
function seekTo(seconds) {
  if (locked.value) return;
  const target = Math.max(0, Math.min(seconds, totalDuration.value || seconds));
  if (videoEl.value) videoEl.value.currentTime = target;
  saveProgress();
}

function restartFromBeginning() {
  showResumeToast.value = false;
  seekTo(0);
}

async function saveProgress(isFinished = false) {
  const duration = totalDuration.value;
  if (!duration) return;

  lastSavedTime = virtualTime.value;
  try {
    await api.post(`/progress/${props.item.id}`, {
      currentTime: virtualTime.value,
      duration,
      ...(isFinished || reachedCredits ? { isFinished: 1 } : {})
    });
  } catch (err) {
    console.warn('Failed to save video progress:', err.message);
  }
}

async function onEnded() {
  await saveProgress(true);
  // Already offered as the credits started: that card stays, its count carrying on.
  if (nextEpisode.value && upNextAtCredits.value) return;
  await offerNextEpisode();
}

// ── Credits ──────────────────────────────────────────────────────────────────────────────
// Reaching the credits counts as watching it (later saves keep saying so, so the 98% rule
// can't take it back), and the next episode is offered in the corner while they play.
let reachedCredits = false;
const inCredits = computed(() => activeMarker.value?.type === 'credits');

watch(inCredits, (now) => {
  if (now) {
    if (locked.value || props.held) return;
    if (!reachedCredits) {
      reachedCredits = true;
      saveProgress(true);
    }
    if (!creditsDismissed && !nextEpisode.value) offerNextEpisode({ atCredits: true });
    return;
  }
  // Seeking back before the credits takes the card away (and offers it again next time);
  // playing on past their end keeps it.
  const credits = markers.value.find((m) => m.type === 'credits');
  if (credits && videoTime.value < credits.startSeconds) {
    creditsDismissed = false;
    if (nextEpisode.value && upNextAtCredits.value) cancelNextEpisode();
  }
});

// Episodes carry a season/episode-encoded `volume`, so "next" is simply the next volume up
// within the same series. Movies have no series and are skipped.
async function offerNextEpisode({ atCredits = false } = {}) {
  if (!['show', 'anime'].includes(props.item.media_type) || !props.item.series) return;
  if (locked.value) return; // the host moves the party on

  try {
    const res = await api.get('/items', { params: { series: props.item.series } });
    const siblings = (res.data.items || [])
      .filter((i) => i.volume != null)
      .sort((a, b) => a.volume - b.volume);

    const current = props.item.volume;
    const next = siblings.find((i) => i.volume > current);
    // No next one, or the player was closed while asking (its <video> is gone).
    if (!next || !videoEl.value) return;
    // Left the credits, or cancelled, while asking.
    if (atCredits && (!inCredits.value || creditsDismissed)) return;

    nextEpisode.value = next;
    upNextAtCredits.value = atCredits;
    countdown.value = 10;
    // Ending again while Up next is showing (seek back, play to the end) restarts the count
    // rather than running a second one alongside it.
    stopCountdown();
    countdownTimer = setInterval(() => {
      // Paused during the credits: the count waits too.
      const video = videoEl.value;
      if (upNextAtCredits.value && video?.paused && !video.ended) return;
      countdown.value--;
      if (countdown.value <= 0) playNextEpisode();
    }, 1000);
  } catch (err) {
    console.warn('Could not look up the next episode:', err.message);
  }
}

function stopCountdown() {
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = null;
}

function playNextEpisode() {
  const next = nextEpisode.value;
  stopCountdown();
  nextEpisode.value = null;
  upNextAtCredits.value = false;
  if (next) emit('play-next', next);
}

function cancelNextEpisode() {
  stopCountdown();
  if (upNextAtCredits.value && inCredits.value) creditsDismissed = true;
  nextEpisode.value = null;
  upNextAtCredits.value = false;
}

// ── Playback failures ────────────────────────────────────────────────────────────────────
// <video> and hls.js only report that something failed, so the failed URL is re-requested to
// show the server's own message and P### code. Client-side failures use P350–P352.

const CLIENT_ERRORS = {
  P350: () => t('player.video.errors.P350'),
  P351: () => t('player.video.errors.P351'),
  P352: () => t('player.video.errors.P352')
};

let tokenRenewed = false;
let mediaRecoveryTried = false;

function showError(code, message) {
  preparing.value = false;
  errorCode.value = code || '';
  errorMessage.value = message || CLIENT_ERRORS[code]?.() || t('player.video.errors.failed');
}

// Asks the server why `url` failed. Returns { status, code, message }, or null when the
// server couldn't be reached at all.
async function diagnose(url) {
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
    if (res.ok) return { status: res.status };
    let body = {};
    try { body = await res.json(); } catch (e) { /* not JSON */ }
    return { status: res.status, code: body.code, message: translateServerMessage(body.error, body.code) };
  } catch (e) {
    return null;
  }
}

// Media tokens last a day, but the player reads the one in storage when it opens, and an
// installed PWA can sit in the background for longer than that. A 401 gets one fresh token
// and a reload at the same position before it's treated as an error.
async function renewMediaToken() {
  if (tokenRenewed) return false;
  tokenRenewed = true;
  try {
    const res = await api.post('/auth/media-token');
    if (!res.data?.mediaToken) return false;
    setMediaToken(res.data.mediaToken);
    mediaToken.value = res.data.mediaToken;
    return true;
  } catch (e) {
    return false;
  }
}

function reloadAt(position) {
  preparing.value = true;
  errorMessage.value = '';
  errorCode.value = '';
  attachStream();
  const video = videoEl.value;
  if (!video || !position) return;
  video.addEventListener('loadedmetadata', () => {
    video.currentTime = position;
    video.play().catch(() => {});
  }, { once: true });
}

async function explainFailure(url, fallbackCode) {
  const found = await diagnose(url);
  if (!found) return showError('P351');
  if (found.status === 401 && await renewMediaToken()) return reloadAt(videoTime.value);
  if (found.status === 401) return showError('P352');
  if (found.code) return showError(found.code, found.message);
  showError(fallbackCode);
}

async function handleHlsFatal(data) {
  if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
    // hls.js's standard recovery for a decoder hiccup; only give up if it happens again.
    if (!mediaRecoveryTried && hls) {
      mediaRecoveryTried = true;
      hls.recoverMediaError();
      return;
    }
    return showError('P350');
  }

  const failedUrl = data.url || data.context?.url || streamUrl.value;
  if (data.response?.code === 401 && await renewMediaToken()) return reloadAt(videoTime.value);
  await explainFailure(failedUrl, 'P304');
}

async function onError() {
  const video = videoEl.value;
  const code = video?.error?.code;
  // Errors from an hls.js-driven element are handled by handleHlsFatal instead.
  if (hls) return;

  if (!isTranscoding.value) {
    const found = await diagnose(streamUrl.value);
    if (!found) return showError('P351');
    if (found.status === 401 && await renewMediaToken()) return reloadAt(videoTime.value);
    if (found.status === 401) return showError('P352');
    if (found.code) return showError(found.code, found.message);

    // The server served the file fine, so the browser can't decode it. If the probe said
    // "direct" but the browser still refuses, fall back to HLS transcoding once rather than
    // surfacing a dead end.
    if (code === 4) {
      console.warn('Direct playback rejected by browser — falling back to HLS transcode.');
      playbackMode.value = 'transcode';
      reloadAt(videoTime.value);
      return;
    }
    return showError(code === 2 ? 'P351' : 'P350');
  }

  // Safari's native HLS.
  await explainFailure(streamUrl.value, code === 4 ? 'P350' : 'P304');
}

function retryPlayback() {
  tokenRenewed = false;
  mediaRecoveryTried = false;
  reloadAt(videoTime.value);
}

async function start() {
  let waitForAnswer = false;
  try {
    // Tell the server whether this browser decodes HEVC, so HEVC files can direct-play.
    const clientHevc = (
      typeof MediaSource !== 'undefined' &&
      (MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"') ||
       MediaSource.isTypeSupported('video/mp4; codecs="hev1.1.6.L93.B0"'))
    ) ? '1' : '0';

    const videoCodecs = clientVideoCodecs();
    const res = await api.get(`/media/video/${props.item.id}/playback-info`, {
      params: { clientHevc, ...(videoCodecs ? { videoCodecs } : {}) }
    });
    const info = res.data || {};
    useCompatCopy.value = info.compatCopy === true;
    totalDuration.value = info.itemDuration || info.duration || props.item.duration || 0;
    if (info.mode && info.mode !== 'direct') playbackMode.value = info.mode;

    qualities.value = info.qualities || [];
    audioTracks.value = info.audioTracks || [];
    subtitles.value = info.subtitles || [];
    burnInTracks.value = info.burnInSubtitles || [];
    baseQualities = qualities.value;
    transcodeQualities = info.transcodeQualities || qualities.value;

    // Default to a forced track if the file marks one (typically foreign-language signs).
    const forced = subtitles.value.find((track) => track.forced);
    if (forced) selectedSubtitle.value = forced.id;
    waitForAnswer = chooseLanguages();
  } catch (err) {
    // Probe unavailable — just try a direct stream; onError still falls back to HLS.
    console.warn('Playback info unavailable, attempting direct stream:', err.message);
  } finally {
    modeResolved.value = true;
    // With a language question up, the stream starts when it's answered.
    if (!waitForAnswer) beginPlayback();
  }
}

function beginPlayback() {
  requestAnimationFrame(() => {
    attachStream();
    if (!props.held) videoEl.value?.play?.().catch(() => {});
  });
}

function onKeyDown(e) {
  const video = videoEl.value;
  if (!video || props.held) return;
  // Typing a time in the settings panel: Space and the arrows belong to the box.
  if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (e.key === 'Escape') { closePlayer(); return; }
  // Nothing is loaded yet while the language question is up.
  if (languagePrompt.value) return;
  if (locked.value && ['ArrowRight', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); revealControls(); return; }
  if (e.key === ' ') { e.preventDefault(); video.paused ? video.play() : video.pause(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); seekTo(virtualTime.value + skipForward.value); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); seekTo(virtualTime.value - skipBack.value); }
  revealControls();
}

function closePlayer() {
  saveProgress();
  emit('close');
}

function onBeforeUnload() {
  if (props.item?.id && mediaToken.value) {
    navigator.sendBeacon?.(`/api/media/video/${props.item.id}/hls/stop?token=${encodeURIComponent(mediaToken.value)}`);
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('beforeunload', onBeforeUnload);
  revealControls();
  start();
  loadMarkers();
  if (useCustomScrubber) loadTrickplay();
  window.addEventListener('plinthio-cast-ready', onCastReady);
  loadCastSdk().then((ok) => { if (ok) castReady.value = true; });
  // Backstop for the timeupdate throttle — covers a tab left paused mid-file.
  saveTimer = setInterval(() => saveProgress(), 15000);
  viewSession.open(props.item.id);
});

watch(() => props.held, (held) => {
  if (held) return;
  revealControls();
  videoEl.value?.play?.().catch(() => {});
});

// The party page drives the <video> element directly.
defineExpose({ videoEl, totalDuration });

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('beforeunload', onBeforeUnload);
  window.removeEventListener('plinthio-cast-ready', onCastReady);
  if (hideTimer) clearTimeout(hideTimer);
  if (saveTimer) clearInterval(saveTimer);
  clearTimeout(pauseTimer);
  stopCountdown();
  teardownHls();
  viewSession.close();
});
</script>

<style scoped>
.pt-safe { padding-top: max(0.5rem, env(safe-area-inset-top)); }
.pb-safe { padding-bottom: max(0.75rem, env(safe-area-inset-bottom)); }
</style>
