import { defineStore } from 'pinia';
import api from '../api/client';
import { APPEARANCE_IDS } from '../constants/appearance';

// The server's look, as GET /api/customization gives it when a setting was never changed.
const SERVER_DEFAULTS = {
  serverName: 'Plinthio',
  customCss: '',
  accentTheme: 'zinc',
  loginMessage: '',
  layoutMode: 'topnav',
  // full | contained
  pageWidth: 'full',
  // simple | details | cinematic | bedtime
  pauseScreen: 'details',
  // poster | title | detailed | list: how much a library card shows.
  cardStyle: 'detailed',
  // 'auto' (browser) or a language code.
  defaultLanguage: 'auto'
};

const known = (field, id) => !!id && APPEARANCE_IDS[field].includes(id);

// A person's own choice of `field` (saved as preferences[pref]) when the admin lets people
// choose it (userCustomization `key`), else the server's. An id this app doesn't know, saved
// by a newer app or server, counts as no choice.
function personal(state, user, field, key, pref = field) {
  const rules = state.userCustomization;
  const own = user?.preferences?.[pref];
  if (known(field, own) && rules?.enabled !== false && rules?.[key] !== false) return own;
  return known(field, state[field]) ? state[field] : SERVER_DEFAULTS[field];
}

// The admin's custom CSS, or CSS being tried out in Admin → Appearance. textContent, so it is
// never parsed as HTML.
export function applyCustomCss(css) {
  let tag = document.getElementById('plinthio-custom-css');
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'plinthio-custom-css';
    document.head.appendChild(tag);
  }
  tag.textContent = css || '';
}

// GET and PATCH /api/customization answer with the same whole config.
function applyServerConfig(store, data) {
  for (const [key, fallback] of Object.entries(SERVER_DEFAULTS)) store[key] = data[key] || fallback;
  if (data.userCustomization) store.userCustomization = { ...store.userCustomization, ...data.userCustomization };
  if (data.ratings) store.ratings = { ...store.ratings, ...data.ratings };
  if (data.subtitles) store.subtitles = { ...store.subtitles, ...data.subtitles };
  if (typeof data.showMissingFilms === 'boolean') store.showMissingFilms = data.showMissingFilms;
  if (typeof data.partyModeEnabled === 'boolean') store.partyModeEnabled = data.partyModeEnabled;
  if (typeof data.liveTvEnabled === 'boolean') store.setLiveTvEnabled(data.liveTvEnabled);
  store.applyIntro(data);
  store.applyToDom();
  store.configLoaded = true;
}

export const useCustomizationStore = defineStore('customization', {
  state: () => ({
    ...SERVER_DEFAULTS,
    // Which personalizations users may change.
    userCustomization: {
      enabled: true,
      accentColor: true,
      layoutMode: true,
      pageWidth: true,
      pauseScreen: true,
      cardStyle: true
    },
    // An accent being tried in the setup wizard or onboarding, shown in place of the saved one
    // (App.vue) until it's saved or they close.
    accentPreview: null,
    ratings: { showPersonal: true, showCommunity: true, showExternal: true },
    // Collections also list films the library doesn't have.
    showMissingFilms: true,
    partyModeEnabled: false,
    // liveChannelCount: channels this account may watch; the nav hides Live TV at 0.
    liveTvEnabled: false,
    liveChannelCount: 0,
    liveStatusFor: null,
    // Whether subtitles start switched on, and in which language ('auto': the viewer's own).
    subtitles: { on: false, language: 'auto' },
    // Opening sequence before movies/episodes. introVersion changes per upload to bust caches.
    introEnabled: false,
    introMovies: true,
    introShows: true,
    introCustom: false,
    introVersion: null,
    introDuration: null,
    // Set once the server's config has arrived; until then the defaults above stand in.
    configLoaded: false,
    loading: false
  }),

  getters: {
    showLiveTv: (state) => state.liveTvEnabled && state.liveChannelCount > 0,
    ratingsEnabled: (state) => state.ratings.showPersonal || state.ratings.showCommunity || state.ratings.showExternal,
    isCustomizationAllowed: (state) => (feature) => {
      if (!state.userCustomization || state.userCustomization.enabled === false) return false;
      return state.userCustomization[feature] !== false;
    },
    effectiveAccentTheme: (state) => (user) => personal(state, user, 'accentTheme', 'accentColor'),
    effectiveLayoutMode: (state) => (user) => personal(state, user, 'layoutMode', 'layoutMode'),
    isSidebarLayout: (state) => (user) => personal(state, user, 'layoutMode', 'layoutMode') === 'sidebar',
    effectivePageWidth: (state) => (user) => personal(state, user, 'pageWidth', 'pageWidth'),
    effectivePauseScreen: (state) => (user) => personal(state, user, 'pauseScreen', 'pauseScreen'),
    effectiveCardStyle: (state) => (user) => personal(state, user, 'cardStyle', 'cardStyle', 'shelfCardStyle'),
    // A person's own choice (Settings → Appearance) wins; otherwise the server's default.
    effectiveSubtitles: (state) => (user) => {
      const own = user?.preferences?.subtitles;
      const server = state.subtitles || { on: false, language: 'auto' };
      if (own?.mode !== 'on' && own?.mode !== 'off') return { on: !!server.on, language: server.language || 'auto' };
      return { on: own.mode === 'on', language: own.language || 'auto' };
    }
  },

  actions: {
    async fetchCustomization() {
      try {
        const res = await api.get('/customization');
        if (res.data) applyServerConfig(this, res.data);
        return res.data;
      } catch (err) {
        console.warn('Failed to fetch server customizations:', err);
      }
    },

    async updateCustomization(payload) {
      this.loading = true;
      try {
        const res = await api.patch('/customization', payload);
        if (res.data) applyServerConfig(this, res.data);
        return res.data;
      } finally {
        this.loading = false;
      }
    },

    setLiveTvEnabled(enabled) {
      if (enabled === this.liveTvEnabled) return;
      this.liveTvEnabled = enabled;
      this.liveStatusFor = null;
      if (!enabled) this.liveChannelCount = 0;
    },

    // Once per app load and account; `userId` keys the answer so another sign-in asks again.
    async loadLiveStatus(userId, { force = false } = {}) {
      if (!this.liveTvEnabled || !userId) return;
      if (!force && this.liveStatusFor === userId) return;
      this.liveStatusFor = userId;
      try {
        const res = await api.get('/live/status');
        this.liveChannelCount = res.data?.enabled === false ? 0 : Number(res.data?.channelCount) || 0;
      } catch (err) {
        this.liveChannelCount = 0;
      }
    },

    applyIntro(data) {
      if (!data || !('introVersion' in data)) return;
      this.introEnabled = !!data.introEnabled;
      this.introMovies = data.introMovies !== false;
      this.introShows = data.introShows !== false;
      this.introCustom = !!data.introCustom;
      this.introVersion = data.introVersion || null;
      this.introDuration = data.introDuration || null;
    },

    // Never for extras or when resuming; callers also skip it for autoplay and watch parties.
    playsIntroBefore(item) {
      if (!this.introEnabled || !this.introVersion || !item || item.extra_type) return false;
      // Same resume test as VideoPlayer onLoadedMetadata.
      const saved = item.current_time || 0;
      const nearEnd = item.duration > 0 && saved / item.duration >= 0.98;
      if (saved > 10 && !nearEnd) return false;
      if (item.media_type === 'movie') return this.introMovies;
      if (item.media_type === 'show' || item.media_type === 'anime') return this.introShows;
      return false;
    },

    // The accent is App.vue's to set, since it depends on who is signed in.
    applyToDom() {
      if (this.serverName && this.serverName.trim()) {
        document.title = `${this.serverName} | Media Server`;
      }
      applyCustomCss(this.customCss);
    }
  }
});
