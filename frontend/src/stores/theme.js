import { defineStore } from 'pinia';

// Look-and-feel choices kept on the device rather than the account: a phone, a computer and
// a TV each want their own, and they apply before sign-in too.

// Text size scales the root font size, and with it everything sized in rem: text, spacing
// and controls together, like the browser's own zoom. The build emits pixel text sizes in
// rem (postcss.config.js) so they follow too.
// Steps of one pixel of body text each way (16px root: 15, 16, 17, 18), so each size is a
// nudge rather than a jump; browser zoom is there for anyone who needs more.
export const TEXT_SIZES = { small: 93.75, default: 100, large: 106.25, xlarge: 112.5 };
// 'system' follows the device's light or dark setting as it changes.
export const THEME_MODES = ['system', 'light', 'dark'];
// How many posters sit in a row (assets/main.css: --poster-cols).
export const POSTER_SIZES = ['compact', 'default', 'large'];
// The lettering. The last two are downloaded only when chosen.
export const FONTS = ['default', 'serif', 'legible', 'dyslexic'];

const FONT_FILES = {
  legible: () => import('@fontsource-variable/atkinson-hyperlegible-next/wght.css'),
  dyslexic: () => Promise.all([import('@fontsource/opendyslexic/400.css'), import('@fontsource/opendyslexic/700.css')])
};

// The tint of the page, cards and menus, the same six as the iOS app, each with a light and a
// dark version (assets/main.css [data-surface]). Midnight is the original look.
export const SURFACES = ['midnight', 'graphite', 'black', 'ocean', 'dusk', 'mocha'];

const KEYS = {
  mode: 'plinthio_theme',
  surface: 'plinthio_surface',
  textSize: 'plinthio_text_size',
  posterSize: 'plinthio_poster_size',
  font: 'plinthio_font',
  reduceMotion: 'plinthio_reduce_motion'
};

// Storage can be switched off or full (private browsing); the look then just isn't remembered.
function read(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}

function stored(key, allowed, fallback) {
  const value = read(key);
  return allowed.includes(value) ? value : fallback;
}

// Kept as its default by removing the entry, so a later change of default reaches the device.
function store(key, value, fallback) {
  try {
    if (value === fallback) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (e) { /* storage unavailable */ }
}

// "H S% L%" (the format of the colour tokens) as #rrggbb.
function hslToHex(triple) {
  const [h, s, l] = triple.trim().split(/\s+/).map((part) => parseFloat(part));
  if ([h, s, l].some(Number.isNaN)) return null;
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    const value = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

// The browser's own bar (and an installed app's title bar) takes the page's background.
function syncThemeColor() {
  const color = hslToHex(getComputedStyle(document.documentElement).getPropertyValue('--background'));
  if (!color) return;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', color));
}

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
const systemReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

let watchingDevice = false;

export const useThemeStore = defineStore('theme', {
  state: () => {
    // Dark unless the device was set otherwise: the look Plinthio has always opened with.
    const mode = stored(KEYS.mode, THEME_MODES, 'dark');
    return {
      mode,
      isDark: mode === 'system' ? systemDark() : mode === 'dark',
      surface: stored(KEYS.surface, SURFACES, 'midnight'),
      textSize: stored(KEYS.textSize, Object.keys(TEXT_SIZES), 'default'),
      posterSize: stored(KEYS.posterSize, POSTER_SIZES, 'default'),
      font: stored(KEYS.font, FONTS, 'default'),
      // Off follows the device's own "reduce motion" setting; on reduces it here regardless.
      reduceMotion: read(KEYS.reduceMotion) === '1'
    };
  },

  actions: {
    initTheme() {
      this.applySurface();
      this.applyTheme();
      this.applyTextSize();
      this.applyPosterSize();
      this.applyFont();
      this.applyMotion();
      if (watchingDevice || !window.matchMedia) return;
      watchingDevice = true;
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => this.applyTheme());
      window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => this.applyMotion());
    },

    setMode(mode) {
      this.mode = THEME_MODES.includes(mode) ? mode : 'dark';
      store(KEYS.mode, this.mode, 'dark');
      this.applyTheme();
    },

    applyTheme() {
      this.isDark = this.mode === 'system' ? systemDark() : this.mode === 'dark';
      document.documentElement.classList.toggle('dark', this.isDark);
      syncThemeColor();
    },

    setSurface(surface) {
      this.surface = SURFACES.includes(surface) ? surface : 'midnight';
      store(KEYS.surface, this.surface, 'midnight');
      this.applySurface();
    },

    applySurface() {
      const root = document.documentElement;
      if (this.surface === 'midnight') root.removeAttribute('data-surface');
      else root.setAttribute('data-surface', this.surface);
      syncThemeColor();
    },

    setTextSize(size) {
      this.textSize = size in TEXT_SIZES ? size : 'default';
      store(KEYS.textSize, this.textSize, 'default');
      this.applyTextSize();
    },

    applyTextSize() {
      // The default leaves the browser's own base size (and the reader's setting for it) alone.
      document.documentElement.style.fontSize = this.textSize === 'default' ? '' : `${TEXT_SIZES[this.textSize]}%`;
    },

    setPosterSize(size) {
      this.posterSize = POSTER_SIZES.includes(size) ? size : 'default';
      store(KEYS.posterSize, this.posterSize, 'default');
      this.applyPosterSize();
    },

    applyPosterSize() {
      const root = document.documentElement;
      if (this.posterSize === 'default') root.removeAttribute('data-posters');
      else root.setAttribute('data-posters', this.posterSize);
    },

    setFont(font) {
      this.font = FONTS.includes(font) ? font : 'default';
      store(KEYS.font, this.font, 'default');
      this.applyFont();
    },

    applyFont() {
      const root = document.documentElement;
      if (this.font === 'default') root.removeAttribute('data-font');
      else root.setAttribute('data-font', this.font);
      // Until its files arrive (or if they can't), the text stays in the usual lettering.
      FONT_FILES[this.font]?.().catch(() => {});
    },

    setReduceMotion(on) {
      this.reduceMotion = !!on;
      store(KEYS.reduceMotion, this.reduceMotion ? '1' : '0', '0');
      this.applyMotion();
    },

    applyMotion() {
      document.documentElement.classList.toggle('reduce-motion', this.reduceMotion || systemReducedMotion());
    }
  }
});
