// Look-and-feel options shared by Admin and Settings → Appearance. `swatch`, `diagram` and
// `icon` are how OptionTiles draws each. Labels are getters so they follow the language.
import {
  StretchHorizontal, RectangleHorizontal, MonitorSmartphone, Sun, Moon, Grid3x3, LayoutGrid, Grid2x2,
  RectangleVertical, GalleryVerticalEnd, LayoutList
} from '@lucide/vue';
import { t, LANGUAGES } from '../i18n';

const accent = (id, swatch) => ({ id, swatch, get label() { return t(`appearance.accents.${id}`); } });
const option = (group, id, extra = {}) => ({
  id,
  ...extra,
  get label() { return t(`appearance.${group}.${id}.label`); },
  get desc() { return t(`appearance.${group}.${id}.desc`); }
});

// Ordered around the colour wheel, greys first.
export const ACCENT_OPTIONS = [
  accent('zinc', 'bg-zinc-500'),
  accent('slate', 'bg-slate-500'),
  accent('red', 'bg-red-500'),
  accent('orange', 'bg-orange-500'),
  accent('amber', 'bg-amber-500'),
  accent('lime', 'bg-lime-500'),
  accent('emerald', 'bg-emerald-500'),
  accent('teal', 'bg-teal-500'),
  accent('sky', 'bg-sky-500'),
  accent('blue', 'bg-blue-500'),
  accent('indigo', 'bg-indigo-500'),
  accent('violet', 'bg-violet-500'),
  accent('purple', 'bg-purple-500'),
  accent('fuchsia', 'bg-fuchsia-500'),
  accent('pink', 'bg-pink-500'),
  accent('rose', 'bg-rose-500')
];

export const LAYOUT_OPTIONS = [
  option('layouts', 'topnav', { diagram: 'topnav' }),
  option('layouts', 'sidebar', { diagram: 'sidebar' })
];

export const PAGE_WIDTH_OPTIONS = [
  option('pageWidths', 'full', { icon: StretchHorizontal }),
  option('pageWidths', 'contained', { icon: RectangleHorizontal })
];

export const PAUSE_SCREEN_OPTIONS = [
  option('pauseScreens', 'simple'),
  option('pauseScreens', 'details'),
  option('pauseScreens', 'cinematic'),
  option('pauseScreens', 'bedtime')
];

// How much of each title a library card shows; 'detailed' is the card the shelf always had.
// The server knows the same ids (backend config/appearance.js CARD_STYLES).
export const CARD_STYLE_OPTIONS = [
  option('cardStyles', 'poster', { icon: RectangleVertical }),
  option('cardStyles', 'title', { icon: GalleryVerticalEnd }),
  option('cardStyles', 'detailed', { icon: LayoutGrid }),
  option('cardStyles', 'list', { icon: LayoutList })
];
export const CARD_STYLES = CARD_STYLE_OPTIONS.map((o) => o.id);
export const DEFAULT_CARD_STYLE = 'detailed';

// The ids each look setting can take, so a value saved by a newer app falls back cleanly.
export const APPEARANCE_IDS = {
  accentTheme: ACCENT_OPTIONS.map((o) => o.id),
  layoutMode: LAYOUT_OPTIONS.map((o) => o.id),
  pageWidth: PAGE_WIDTH_OPTIONS.map((o) => o.id),
  pauseScreen: PAUSE_SCREEN_OPTIONS.map((o) => o.id),
  cardStyle: CARD_STYLES
};

export function optionLabel(options, id) {
  return options.find((o) => o.id === id)?.label || id;
}

// The settings people can choose for themselves unless the admin locks them, as both
// Appearance pages show them. `field` is the preference and server default, `key` the
// userCustomization switch, `preview` the preview screen that shows it.
const personalCard = (field, key, id, extra) => ({
  field,
  key,
  id,
  preview: 'shelf',
  ...extra,
  get title() { return t(`appearance.cards.${id}.title`); },
  get desc() { return t(`appearance.cards.${id}.desc`); }
});
export const PERSONAL_CARDS = {
  accentTheme: personalCard('accentTheme', 'accentColor', 'accent', { options: ACCENT_OPTIONS, fallback: 'zinc', swatches: true, size: 'swatch' }),
  layoutMode: personalCard('layoutMode', 'layoutMode', 'layout', { options: LAYOUT_OPTIONS, fallback: 'topnav' }),
  pageWidth: personalCard('pageWidth', 'pageWidth', 'pageWidth', { options: PAGE_WIDTH_OPTIONS, fallback: 'full' }),
  pauseScreen: personalCard('pauseScreen', 'pauseScreen', 'pauseScreen', { options: PAUSE_SCREEN_OPTIONS, fallback: 'details', preview: 'pause' }),
  // Saved as preferences.shelfCardStyle; the server's default is cardStyle.
  cardStyle: personalCard('cardStyle', 'cardStyle', 'cardStyle', { options: CARD_STYLE_OPTIONS, fallback: DEFAULT_CARD_STYLE, pref: 'shelfCardStyle' })
};

// 'auto' follows the browser; the names are each language's own, so anyone can find theirs.
export function languageOptions() {
  return [
    { id: 'auto', label: t('appearance.language.auto') },
    ...LANGUAGES.map((lang) => ({ id: lang.code, label: lang.name }))
  ];
}

// Smallest to largest. `sample` is the tile's own "Aa", drawn at that size.
const textSize = (id, sample) => ({ id, sample, get label() { return t(`appearance.textSizes.${id}`); } });
export const TEXT_SIZE_OPTIONS = [
  textSize('small', 'text-xs'),
  textSize('default', 'text-sm'),
  textSize('large', 'text-base'),
  textSize('xlarge', 'text-lg')
];

// Light or dark; 'system' follows the device.
const simple = (group, id, extra = {}) => ({ id, ...extra, get label() { return t(`appearance.${group}.${id}`); } });
export const THEME_MODE_OPTIONS = [
  simple('themeModes', 'system', { icon: MonitorSmartphone }),
  simple('themeModes', 'light', { icon: Sun }),
  simple('themeModes', 'dark', { icon: Moon })
];

// The surface themes (stores/theme.js SURFACES). Each is named for the mode showing, like on
// iOS (Ocean when dark, Sky when light). `colors` draw its tile: background, card, raised fill
// and secondary text, the same values as assets/main.css.
const SURFACE_COLORS = {
  midnight: { dark: ['#09090b', '#0d0d0f', '#27272a', '#a1a1aa'], light: ['#ffffff', '#ffffff', '#f4f4f5', '#71717a'] },
  graphite: { dark: ['#151517', '#1f1f22', '#2b2b30', '#a8a8b0'], light: ['#e6e6ea', '#f3f3f6', '#dadadf', '#62626c'] },
  black: { dark: ['#000000', '#0b0b0d', '#161619', '#9a9aa3'], light: ['#ffffff', '#f6f6f8', '#ececf0', '#6b6b76'] },
  ocean: { dark: ['#060a14', '#0d1424', '#18233d', '#8fa1c2'], light: ['#edf2fa', '#fafcff', '#dde6f4', '#566a8c'] },
  dusk: { dark: ['#0b0912', '#151221', '#211d35', '#a39dc4'], light: ['#f3f0fa', '#fcfbff', '#e6e0f4', '#6a6290'] },
  mocha: { dark: ['#0e0b09', '#191411', '#271f19', '#b0a296'], light: ['#f6f1ea', '#fffdf9', '#ebe3d8', '#7b6d5f'] }
};
export const SURFACE_OPTIONS = Object.entries(SURFACE_COLORS).map(([id, colors]) => ({
  id,
  colors,
  labelFor: (dark) => t(`appearance.surfaces.${id}.${dark ? 'dark' : 'light'}`),
  descFor: (dark) => t(`appearance.surfaces.${id}.${dark ? 'darkDesc' : 'lightDesc'}`)
}));
// As OptionTiles takes them, named for the mode showing; `surface` marks the half in use.
export function surfaceOptions(dark) {
  return SURFACE_OPTIONS.map((opt) => ({
    id: opt.id,
    label: opt.labelFor(dark),
    desc: opt.descFor(dark),
    surface: { ...opt.colors, showing: dark ? 'dark' : 'light' }
  }));
}

// Most posters in a row to fewest.
export const POSTER_SIZE_OPTIONS = [
  simple('posterSizes', 'compact', { icon: Grid3x3 }),
  simple('posterSizes', 'default', { icon: LayoutGrid }),
  simple('posterSizes', 'large', { icon: Grid2x2 })
];

// `fontFamily` draws each tile's "Aa" in its own lettering where the device already has it;
// the two that ship with the app show in it once chosen.
export const FONT_OPTIONS = [
  option('fonts', 'default', { sample: 'text-base' }),
  option('fonts', 'serif', { sample: 'text-base', fontFamily: 'ui-serif, Georgia, serif' }),
  option('fonts', 'legible', { sample: 'text-base', fontFamily: '"Atkinson Hyperlegible Next Variable", sans-serif' }),
  option('fonts', 'dyslexic', { sample: 'text-base', fontFamily: '"OpenDyslexic", sans-serif' })
];
