import { defineStore } from 'pinia';
import api from '../api/client';
import { getMediaToken } from '../utils/mediaToken';
import { coverUrl } from '../utils/cover';
import { usePlayerStore } from './player';
import { t } from '../i18n';

// Music has its own player: a queue of songs, shuffle and repeat, and play counting
// (POST /music/plays) instead of the audiobook player's saved position. Starting one pauses
// the other.
let audio = null;
let reportTimer = null;
// The play being counted: the server needs a start, progress and stop under one id.
let play = null;
const REPORT_EVERY_MS = 15000;
const QUEUE_KEY = 'plinthio-music-queue';

const playId = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : `${Date.now()}${Math.random().toString(36).slice(2)}`);

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function songCover(song, width = 300) {
  if (!song) return '';
  const id = song.coverId || (song.hasCover !== false ? song.id : null);
  return id ? coverUrl({ id, updated_at: song.addedAt }, { width }) : '';
}

export const useMusicStore = defineStore('music', {
  state: () => ({
    queue: [],
    // The order before shuffling, so turning it off puts the songs back.
    original: [],
    index: -1,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 1,
    shuffle: false,
    // 'off' | 'all' | 'one'
    repeat: 'off',
    showQueue: false
  }),

  getters: {
    current: (state) => (state.index >= 0 ? state.queue[state.index] : null),
    upNext: (state) => state.queue.slice(state.index + 1),
    hasNext: (state) => state.index < state.queue.length - 1 || state.repeat === 'all'
  },

  actions: {
    initAudio() {
      if (audio) return audio;
      audio = new Audio();
      audio.preload = 'auto';
      audio.addEventListener('timeupdate', () => { this.currentTime = audio.currentTime; });
      audio.addEventListener('durationchange', () => { this.duration = audio.duration || 0; });
      audio.addEventListener('play', () => {
        this.isPlaying = true;
        this.startReporting();
      });
      audio.addEventListener('pause', () => {
        this.isPlaying = false;
        this.report('progress');
        this.stopReporting();
      });
      audio.addEventListener('ended', () => this.onEnded());
      audio.addEventListener('error', () => {
        // A song that won't load is skipped rather than stopping the queue.
        if (this.current && this.index < this.queue.length - 1) setTimeout(() => this.next(), 800);
      });
      this.setupMediaSession();
      return audio;
    },

    // Plays `songs` from `start`; `shuffle` turns shuffle on for this queue.
    playSongs(songs, start = 0, { shuffle = false } = {}) {
      const list = (songs || []).filter((s) => s?.id);
      if (!list.length) return;
      this.original = list;
      this.shuffle = shuffle;
      if (shuffle) {
        const first = list[start] && start > 0 ? list[start] : null;
        const rest = shuffled(first ? list.filter((s) => s !== first) : list);
        this.queue = first ? [first, ...rest] : rest;
        this.index = 0;
      } else {
        this.queue = list;
        this.index = Math.min(Math.max(start, 0), list.length - 1);
      }
      this.load(true);
    },

    // Songs like a seed (a song, al…, ar… or genre:Name), shuffled by the server.
    async playMix(seed) {
      const res = await api.get('/music/mix', { params: { seed } });
      this.playSongs(res.data.items || res.data.tracks || []);
    },

    playNext(songs) {
      const list = (Array.isArray(songs) ? songs : [songs]).filter((s) => s?.id);
      if (!this.current) return this.playSongs(list);
      this.queue.splice(this.index + 1, 0, ...list);
      this.original.push(...list);
      this.saveQueue();
    },

    addToQueue(songs) {
      const list = (Array.isArray(songs) ? songs : [songs]).filter((s) => s?.id);
      if (!this.current) return this.playSongs(list);
      this.queue.push(...list);
      this.original.push(...list);
      this.saveQueue();
    },

    removeAt(i) {
      if (i === this.index) return;
      this.queue.splice(i, 1);
      if (i < this.index) this.index -= 1;
      this.saveQueue();
    },

    moveInQueue(from, to) {
      if (from === to || from < 0 || to < 0 || from >= this.queue.length || to >= this.queue.length) return;
      const [song] = this.queue.splice(from, 1);
      this.queue.splice(to, 0, song);
      if (this.index === from) this.index = to;
      else if (from < this.index && to >= this.index) this.index -= 1;
      else if (from > this.index && to <= this.index) this.index += 1;
      this.saveQueue();
    },

    jumpTo(i) {
      if (i < 0 || i >= this.queue.length) return;
      this.finishPlay();
      this.index = i;
      this.load(true);
    },

    load(autoplay) {
      const song = this.current;
      if (!song) return;
      this.initAudio();
      // One player at a time.
      const books = usePlayerStore();
      if (books.isPlaying) books.togglePlay();
      play = { id: playId(), itemId: song.id, started: false };
      audio.src = `/api/media/music/${song.id}/stream?token=${encodeURIComponent(getMediaToken() || '')}`;
      audio.volume = this.volume;
      this.currentTime = 0;
      this.duration = song.duration || 0;
      if (autoplay) audio.play().catch(() => {});
      this.updateMediaSession();
      this.saveQueue();
    },

    togglePlay() {
      if (!audio || !this.current) return;
      if (audio.paused) {
        usePlayerStore().isPlaying && usePlayerStore().togglePlay();
        audio.play().catch(() => {});
      } else {
        audio.pause();
      }
    },

    seek(seconds) {
      if (!audio) return;
      audio.currentTime = Math.max(0, Math.min(seconds, this.duration || seconds));
      this.currentTime = audio.currentTime;
    },

    next() {
      if (!this.queue.length) return;
      this.finishPlay();
      if (this.index < this.queue.length - 1) {
        this.index += 1;
      } else if (this.repeat === 'all') {
        this.index = 0;
      } else {
        audio?.pause();
        return;
      }
      this.load(true);
    },

    // Back to the start of the song unless it has only just begun.
    previous() {
      if (!audio) return;
      if (audio.currentTime > 3 || this.index === 0) {
        this.seek(0);
        return;
      }
      this.finishPlay();
      this.index -= 1;
      this.load(true);
    },

    onEnded() {
      this.finishPlay();
      if (this.repeat === 'one') {
        play = { id: playId(), itemId: this.current.id, started: false };
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }
      if (this.index < this.queue.length - 1 || this.repeat === 'all') this.next();
      else this.isPlaying = false;
    },

    toggleShuffle() {
      const song = this.current;
      if (!this.shuffle) {
        this.original = [...this.queue];
        const rest = shuffled(this.queue.filter((_, i) => i !== this.index));
        this.queue = song ? [song, ...rest] : rest;
        this.index = song ? 0 : -1;
        this.shuffle = true;
      } else {
        const order = this.original.length ? this.original : this.queue;
        this.queue = [...order];
        this.index = song ? Math.max(0, this.queue.findIndex((s) => s.id === song.id)) : -1;
        this.shuffle = false;
      }
      this.saveQueue();
    },

    cycleRepeat() {
      this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
      this.saveQueue();
    },

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (audio) audio.volume = this.volume;
    },

    stop() {
      this.finishPlay();
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      this.queue = [];
      this.original = [];
      this.index = -1;
      this.isPlaying = false;
      this.showQueue = false;
      localStorage.removeItem(QUEUE_KEY);
    },

    // ─── Play counting ───────────────────────────────────────────────────────────────
    async report(event) {
      if (!play || !audio) return;
      if (event !== 'start' && !play.started) return;
      if (event === 'start') play.started = true;
      try {
        await api.post('/music/plays', { itemId: play.itemId, playId: play.id, event, position: audio.currentTime || 0 });
      } catch {
        // Counting is best effort; playback carries on.
      }
    },

    startReporting() {
      if (play && !play.started) this.report('start');
      this.stopReporting();
      reportTimer = setInterval(() => this.report('progress'), REPORT_EVERY_MS);
    },

    stopReporting() {
      if (reportTimer) clearInterval(reportTimer);
      reportTimer = null;
    },

    finishPlay() {
      if (play?.started) this.report('stop');
      this.stopReporting();
      play = null;
    },

    // ─── Remembering the queue across reloads ────────────────────────────────────────
    saveQueue() {
      try {
        localStorage.setItem(QUEUE_KEY, JSON.stringify({
          queue: this.queue.slice(0, 500), original: this.original.slice(0, 500), index: this.index,
          shuffle: this.shuffle, repeat: this.repeat
        }));
      } catch {
        // Storage full or blocked.
      }
    },

    restoreQueue() {
      if (this.queue.length) return;
      try {
        const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || 'null');
        if (!saved?.queue?.length) return;
        this.queue = saved.queue;
        this.original = saved.original || saved.queue;
        this.index = Math.min(saved.index ?? 0, saved.queue.length - 1);
        this.shuffle = !!saved.shuffle;
        this.repeat = saved.repeat || 'off';
        this.load(false);
      } catch {
        localStorage.removeItem(QUEUE_KEY);
      }
    },

    // ─── Lock screen and media keys ──────────────────────────────────────────────────
    updateMediaSession() {
      if (!('mediaSession' in navigator) || !this.current) return;
      const song = this.current;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title || t('music.unknownSong'),
        artist: song.artist || song.albumArtist || t('music.unknownArtist'),
        album: song.album || '',
        artwork: [{ src: songCover(song, 512), sizes: '512x512', type: 'image/jpeg' }]
      });
    },

    setupMediaSession() {
      if (!('mediaSession' in navigator)) return;
      const set = (action, fn) => {
        try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* unsupported */ }
      };
      // The audiobook player sets these too; whichever played last owns them.
      const claim = () => {
        set('play', () => this.togglePlay());
        set('pause', () => this.togglePlay());
        set('previoustrack', () => this.previous());
        set('nexttrack', () => this.next());
        set('seekto', (d) => d.seekTime !== undefined && this.seek(d.seekTime));
        set('seekbackward', null);
        set('seekforward', null);
      };
      audio.addEventListener('play', claim);
      claim();
    }
  }
});
