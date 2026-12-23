import { computed, watch } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import { CARD_STYLES, DEFAULT_CARD_STYLE } from '../constants/appearance';

export { CARD_STYLES, DEFAULT_CARD_STYLE };

// Saved on the account; this device copy only covers the moment before the account and the
// server's default are known, so a reload doesn't flash another style.
const STORAGE_KEY = 'plinthio_card_style';

// The person's own style when the admin lets people choose, else the admin's default, else
// the detailed card.
export function effectiveCardStyle(user) {
  return useCustomizationStore().effectiveCardStyle(user);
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
  const customizationStore = useCustomizationStore();
  // A style of their own is known with the account; the admin's default once the server's
  // config has arrived (it may not, offline).
  const known = computed(() => {
    const prefs = authStore.user?.preferences;
    return !!prefs && (customizationStore.configLoaded || CARD_STYLES.includes(prefs.shelfCardStyle));
  });
  const cardStyle = computed(() => (known.value
    ? customizationStore.effectiveCardStyle(authStore.user)
    : storedStyle() || customizationStore.effectiveCardStyle(authStore.user)));
  // The admin has set one style for everyone.
  const locked = computed(() => !customizationStore.isCustomizationAllowed('cardStyle'));

  watch(cardStyle, (style) => { if (known.value) mirror(style); }, { immediate: true });

  function setCardStyle(style) {
    if (locked.value || !CARD_STYLES.includes(style) || style === cardStyle.value) return;
    authStore.patchPreferences({ shelfCardStyle: style }, quietRun);
  }

  return { cardStyle, setCardStyle, locked };
}
