// The look-and-feel choices the server stores as defaults (routes/customization.js) and people
// can pick for themselves. The web app (frontend/src/constants/appearance.js, assets/main.css)
// and the TV and phone apps know the same ids, so an id here is never renamed or removed.

// Accent colours, greys first and then around the colour wheel.
export const ACCENT_THEMES = ['zinc', 'slate', 'red', 'orange', 'amber', 'lime', 'emerald', 'teal', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose'];
export const DEFAULT_ACCENT_THEME = 'zinc';

export const LAYOUT_MODES = ['topnav', 'sidebar'];
export const DEFAULT_LAYOUT_MODE = 'topnav';

export const PAGE_WIDTHS = ['full', 'contained'];
export const DEFAULT_PAGE_WIDTH = 'full';

// What the video player shows while paused (frontend components/VideoPlayer.vue).
export const PAUSE_SCREENS = ['simple', 'details', 'cinematic', 'bedtime'];
export const DEFAULT_PAUSE_SCREEN = 'details';

// How much of each title a library shelf card shows (frontend composables/useShelfCardStyle.js).
export const CARD_STYLES = ['poster', 'title', 'detailed', 'list'];
export const DEFAULT_CARD_STYLE = 'detailed';
