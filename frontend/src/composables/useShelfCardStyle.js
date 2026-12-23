import { computed, watch } from 'vue';
import { useAuthStore } from '../stores/auth';

// How much of each title a shelf card shows. 'detailed' is the original card.
export const CARD_STYLES = ['poster', 'title', 'detailed', 'list'];
export const DEFAULT_CARD_STYLE = 'detailed';

// Saved on the account; this device copy only covers the moment before the account's
// preferences are known, so a reload doesn't flash the default style.
const STORAGE_KEY = 'plinthio_card_style';

// The one place the style is decided. An admin default would go between the two.
export function effectiveCardStyle(user) {
  const chosen = user?.preferences?.shelfCardStyle;
  return CARD_STYLES.includes(chosen) ? chosen : DEFAULT_CARD_STYLE;
}

function storedStyle() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return CARD_STYLES.includes(value) ? value : null;
  } catch {
    return null;
  }
}

function mirror(style) {
  try {
    if (style === DEFAULT_CARD_STYLE) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, style);
  } catch {
    // Private mode: the account copy still applies once loaded.
  }
}

// Every style keeps rows of equal height, which the shelf's windowed grid relies on.
const GRID_CLASSES = {
  poster: 'poster-grid auto-rows-fr gap-2 sm:gap-3',
  title: 'poster-grid auto-rows-fr gap-3 sm:gap-4',
  detailed: 'poster-grid auto-rows-fr gap-3 sm:gap-4',
  list: 'grid grid-cols-1 auto-rows-fr gap-2'
};

export function cardGridClass(style) {
  return GRID_CLASSES[style] || GRID_CLASSES[DEFAULT_CARD_STYLE];
}

// Continue rows are about progress, so they never drop to a bare list row; the pinned
// lists scroll sideways at a fixed card width, where a list row can't fit.
export function continueRowStyle(style) {
  return style === 'list' ? 'detailed' : style;
}
export function scrollerStyle(style) {
  return style === 'list' ? 'title' : style;
}

// patchPreferences wants a save runner; the shelf has no save status to show.
async function quietRun(save) {
  try {
    return { ok: true, data: await save() };
  } catch (error) {
    return { ok: false, error };
  }
}

export function useShelfCardStyle() {
  const authStore = useAuthStore();
  const cardStyle = computed(() => (authStore.user?.preferences
    ? effectiveCardStyle(authStore.user)
    : storedStyle() || effectiveCardStyle(null)));

  watch(cardStyle, mirror, { immediate: true });

  function setCardStyle(style) {
    if (!CARD_STYLES.includes(style) || style === cardStyle.value) return;
    authStore.patchPreferences({ shelfCardStyle: style }, quietRun);
  }

  return { cardStyle, setCardStyle };
}
