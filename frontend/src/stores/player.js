import { getMediaToken } from '../utils/mediaToken';
import { defineStore } from 'pinia';
import api from '../api/client';
import { useViewSession } from '../composables/useViewSession';
import { coverUrl as buildCoverUrl } from '../utils/cover';
import { t } from '../i18n';
import { useMusicStore } from './music';

let audio = null;
let saveInterval = null;
let sleepTicker = null;
// Pending resume seek; until it runs the element reports 0, not the real position.
let onMetadata = null;
// Last stretch of a timed sleep fades the volume down instead of cutting off mid-sentence.
const SLEEP_FADE_SECONDS = 10;
export const PLAYBACK_SPEEDS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 3.5, 4.0];
const viewSession = useViewSession();

export const usePlayerStore = defineStore('player', {
  state: () => ({
    currentItem: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    playbackRate: 1.0,
    volume: 1.0,
    // Minutes, 'chapter' (stop at chapter end), or null.
    sleepTimerMinutes: null,
    sleepEndsAt: null,
    sleepRemaining: 0,
    sleepChapterEnd: null,
    chapters: [],
    // Up Next (server-side, shared with the iOS app): what plays when this one ends.
    upNext: []
  }),

  getters: {
    currentChapterIndex(state) {
      const now = state.currentTime;
      for (let i = state.chapters.length - 1; i >= 0; i--) {
        if (now >= state.chapters[i].start - 0.5) return i;
      }
      return state.chapters.length ? 0 : -1;
    },
    currentChapter() {
      return this.currentChapterIndex >= 0 ? this.chapters[this.currentChapterIndex] : null;
    }
  },

  actions: {
    initAudio() {
      if (audio) return audio;
      audio = new Audio();

      audio.addEventListener('timeupdate', () => {
        this.currentTime = audio.currentTime;
        if (this.sleepChapterEnd !== null && audio.currentTime >= this.sleepChapterEnd - 0.25) {
          audio.pause();
          this.clearSleepTimer();
        }
      });

      audio.addEventListener('durationchange', () => {
        this.duration = audio.duration || 0;
      });

      audio.addEventListener('ended', async () => {
        this.isPlaying = false;
        const ended = this.currentItem?.id;
        await this.saveProgress(true);
        viewSession.close();
        // On to the next title in Up Next, if there is one.
        await this.playNextFromQueue(ended);
      });

      audio.addEventListener('play', () => {
        this.isPlaying = true;
        // One player at a time: music pauses, and the lock screen's buttons come back here.
        const music = useMusicStore();
        if (music.isPlaying) music.togglePlay();
        this.setupMediaSessionHandlers();
        this.startProgressAutoSave();
        this.updateMediaSession();
      });

      audio.addEventListener('pause', () => {
        this.isPlaying = false;
        this.stopProgressAutoSave();
        this.saveProgress();
      });

      this.setupMediaSessionHandlers();
      return audio;
    },

    playItem(item, startTime = null) {
      this.initAudio();
      const isNewItem = this.currentItem?.id !== item.id;
      this.currentItem = item;
      // What's playing isn't "up next" any more.
      if (this.upNext.some((q) => q.id === item.id)) this.removeFromQueue(item.id).catch(() => {});

      const token = getMediaToken();
      const streamUrl = `/api/media/stream/${item.id}?token=${token}`;

      const resumeTime = startTime !== null ? startTime : (item.current_time || 0);

      if (audio.src !== window.location.origin + streamUrl) {
        if (isNewItem) {
          // Not awaited: tracking must not delay playback.
          viewSession.open(item.id);
          this.chapters = [];
          this.clearSleepTimer();
          this.loadChapters(item.id);
          this.restoreBookSpeed(item.id);
        }
        audio.src = streamUrl;
        audio.playbackRate = this.playbackRate;

        // Drop a previous file's pending seek, or the new book starts at the old position.
        if (onMetadata) audio.removeEventListener('loadedmetadata', onMetadata);
        onMetadata = () => {
          onMetadata = null;
          if (resumeTime > 0) {
            audio.currentTime = resumeTime;
            this.currentTime = resumeTime;
          }
        };
        audio.addEventListener('loadedmetadata', onMetadata, { once: true });
      } else if (resumeTime > 0) {
        audio.currentTime = resumeTime;
        this.currentTime = resumeTime;
      }

      audio.play().catch(err => {
        console.warn('Auto-playback blocked or error:', err);
      });
      this.updateMediaSession();
    },

    async loadQueue() {
      try {
        const res = await api.get('/queue');
        this.upNext = res.data.items || [];
      } catch (err) {
        // Keep what we had.
      }
      return this.upNext;
    },

    // `next`: play it after the current title rather than at the end.
    async addToQueue(item, { next = false } = {}) {
      const res = await api.post('/queue', { itemId: item.id, next });
      this.upNext = res.data.items || [];
    },

    async removeFromQueue(itemId) {
      const res = await api.delete(`/queue/${itemId}`);
      this.upNext = res.data.items || [];
    },

    async reorderQueue(itemIds) {
      const res = await api.put('/queue', { itemIds });
      this.upNext = res.data.items || [];
    },

    async clearQueue() {
      await api.delete('/queue');
      this.upNext = [];
    },

    // Takes the first title off Up Next and plays it from where it was left.
    async playNextFromQueue(after = null) {
      try {
        const res = await api.post('/queue/pop', after ? { after } : {});
        const next = res.data.item;
        await this.loadQueue();
        if (!next) return false;
        this.playItem(next, next.is_finished ? 0 : null);
        return true;
      } catch (err) {
        console.warn('Could not play the next title:', err.message);
        return false;
      }
    },

    togglePlay() {
      if (!audio || !this.currentItem) return;
      if (this.isPlaying) {
        audio.pause();
      } else {
        audio.play().catch(console.warn);
      }
    },

    seek(seconds) {
      if (!audio) return;
      audio.currentTime = Math.max(0, Math.min(seconds, this.duration));
      this.currentTime = audio.currentTime;
      this.saveProgress();
    },

    skip(seconds) {
      if (!audio) return;
      this.seek(audio.currentTime + seconds);
    },

    setPlaybackRate(rate) {
      this.playbackRate = rate;
      if (audio) audio.playbackRate = rate;
      // Saved with progress, so speed is remembered per book across devices.
      this.saveProgress();
    },

    // Without a stored speed for this book, the current speed carries over.
    async restoreBookSpeed(itemId) {
      try {
        const res = await api.get(`/progress/${itemId}`);
        const rate = res.data.progress?.playback_rate;
        if (rate && this.currentItem?.id === itemId) {
          this.playbackRate = rate;
          if (audio) audio.playbackRate = rate;
        }
      } catch (err) {
        // Keep the current speed.
      }
    },

    async loadChapters(itemId) {
      try {
        const res = await api.get(`/items/${itemId}/chapters`);
        if (this.currentItem?.id === itemId) this.chapters = res.data.chapters || [];
      } catch (err) {
        if (this.currentItem?.id === itemId) this.chapters = [];
      }
    },

    seekChapter(index) {
      const chapter = this.chapters[index];
      if (chapter) this.seek(chapter.start);
    },

    // Restarts the current chapter unless within its first few seconds.
    previousChapter() {
      const idx = this.currentChapterIndex;
      if (idx < 0) return this.skip(-30);
      const chapter = this.chapters[idx];
      if (this.currentTime - chapter.start > 3 || idx === 0) return this.seek(chapter.start);
      this.seekChapter(idx - 1);
    },

    nextChapter() {
      const idx = this.currentChapterIndex;
      if (idx < 0) return this.skip(30);
      if (idx < this.chapters.length - 1) this.seekChapter(idx + 1);
    },

    // Stops playback and dismisses the player.
    stop() {
      if (audio) {
        audio.pause();
        if (onMetadata) audio.removeEventListener('loadedmetadata', onMetadata);
        onMetadata = null;
        audio.removeAttribute('src');
        audio.load();
      }
      this.clearSleepTimer();
      this.stopProgressAutoSave();
      viewSession.close();
      this.isPlaying = false;
      this.currentItem = null;
      this.chapters = [];
    },

    setVolume(val) {
      this.volume = Math.max(0, Math.min(1, val));
      if (audio) audio.volume = this.volume;
    },

    clearSleepTimer() {
      if (sleepTicker) {
        clearInterval(sleepTicker);
        sleepTicker = null;
      }
      if (audio) audio.volume = this.volume;
      this.sleepTimerMinutes = null;
      this.sleepEndsAt = null;
      this.sleepRemaining = 0;
      this.sleepChapterEnd = null;
    },

    // `minutes` is a number, 'chapter', or null to cancel.
    setSleepTimer(minutes) {
      this.clearSleepTimer();
      if (!minutes) return;

      if (minutes === 'chapter') {
        const chapter = this.currentChapter;
        if (!chapter) return;
        this.sleepTimerMinutes = 'chapter';
        this.sleepChapterEnd = chapter.end;
        return;
      }

      this.sleepTimerMinutes = minutes;
      this.sleepEndsAt = Date.now() + minutes * 60 * 1000;
      const tick = () => {
        const remaining = Math.max(0, (this.sleepEndsAt - Date.now()) / 1000);
        this.sleepRemaining = Math.ceil(remaining);
        if (audio && remaining <= SLEEP_FADE_SECONDS) {
          audio.volume = this.volume * (remaining / SLEEP_FADE_SECONDS);
        }
        if (remaining <= 0) {
          if (audio) audio.pause();
          this.clearSleepTimer();
        }
      };
      tick();
      sleepTicker = setInterval(tick, 1000);
    },

    async saveProgress(isFinished = false) {
      // Not before the resume seek: that would save this book's position as 0.
      if (!this.currentItem || onMetadata) return;
      try {
        await api.post(`/progress/${this.currentItem.id}`, {
          currentTime: this.currentTime,
          duration: this.duration || this.currentItem.duration,
          playbackRate: this.playbackRate,
          isFinished: isFinished ? 1 : 0
        });
      } catch (err) {
        console.warn('Failed to save playback progress:', err.message);
      }
    },

    startProgressAutoSave() {
      if (saveInterval) clearInterval(saveInterval);
      saveInterval = setInterval(() => {
        this.saveProgress();
      }, 5000);
    },

    stopProgressAutoSave() {
      if (saveInterval) {
        clearInterval(saveInterval);
        saveInterval = null;
      }
    },

    updateMediaSession() {
      if (!('mediaSession' in navigator) || !this.currentItem) return;

      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.currentItem.title || t('player.untitledAudiobook'),
        artist: this.currentItem.author || t('player.unknownAuthor'),
        album: this.currentItem.series || 'Plinthio',
        artwork: [
          { src: buildCoverUrl(this.currentItem, { width: 360, raw: true }), sizes: '512x512', type: 'image/jpeg' }
        ]
      });
    },

    setupMediaSessionHandlers() {
      if (!('mediaSession' in navigator)) return;

      navigator.mediaSession.setActionHandler('play', () => this.togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => this.togglePlay());
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        this.skip(-(details.seekOffset || 15));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        this.skip(details.seekOffset || 15);
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) this.seek(details.seekTime);
      });
      // Lock-screen / headphone track buttons move between chapters.
      try {
        navigator.mediaSession.setActionHandler('previoustrack', () => this.previousChapter());
        navigator.mediaSession.setActionHandler('nexttrack', () => this.nextChapter());
      } catch (e) {
        // Older browsers reject unknown actions.
      }
    }
  }
});
