// The places the app's navigation offers, in one model for the top bar, the side bar and the
// navigation settings preview: media type tabs, Lists, Live TV, and the personal pages.
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import {
  Layers, Headphones, Podcast, Tv, Film, Sparkles, ListOrdered, RadioTower,
  Download, Inbox, BarChart3, Wand2, BookOpen, FolderHeart, LibraryBig, User
} from '@lucide/vue';
import { useAuthStore } from '../stores/auth';
import { ALL_MEDIA_TYPES, MEDIA_TYPE_ICONS, mediaTypeIcon } from '../constants/media';
import { useLiveNav } from '../components/live/useLiveNav';
import { t } from '../i18n';

const MEDIA_TAB_ICONS = { all: Layers, ...MEDIA_TYPE_ICONS };
// The order the tabs appear in, everywhere.
const MEDIA_TAB_ORDER = ['all', ...ALL_MEDIA_TYPES];

// Labels are getters so they follow the current language.
function mediaTab(value) {
  return {
    id: value,
    value,
    kind: 'media',
    icon: MEDIA_TAB_ICONS[value],
    get label() { return value === 'all' ? t('common.all') : t(`common.mediaTypes.${value}`); }
  };
}

const ALL_MEDIA_TABS = MEDIA_TAB_ORDER.map(mediaTab);

const LISTS_TAB = {
  id: 'lists', kind: 'place', to: '/lists', icon: ListOrdered,
  get label() { return t('nav.lists'); }
};
const LIVE_TAB = {
  id: 'live', kind: 'place', to: '/live', icon: RadioTower,
  get label() { return t('nav.liveTv'); }
};

const page = (id, to, icon, labelKey) => ({ id, to, icon, get label() { return t(labelKey); } });
export const PERSONAL_PAGES = [
  page('downloads', '/downloads', Download, 'nav.menu.downloads'),
  page('requests', '/requests', Inbox, 'nav.menu.requests'),
  page('stats', '/stats', BarChart3, 'recap.settings.title'),
  page('recap', '/recap', Sparkles, 'recap.entry')
];
// Following podcast feeds; only editors can change anything there.
const PODCASTS_PAGE = page('podcasts', '/podcasts', Podcast, 'features.podcasts.title');

export const SECTION_ICONS = {
  browse: Layers,
  libraries: LibraryBig,
  lists: ListOrdered,
  collections: FolderHeart,
  you: User
};
export const sectionLabel = (id) => t(`navigation.sections.${id}`);

export const LIST_CATEGORY_ICONS = { movies: Film, shows: Tv, anime: Sparkles, read: BookOpen, listen: Headphones };
export const SMART_LIST_ICON = Wand2;

export function libraryIcon(mediaType) {
  return mediaTypeIcon(mediaType, LibraryBig);
}

/** Every top bar tab id with its icon and label, for the settings. */
export const TOPBAR_TAB_ITEMS = [...ALL_MEDIA_TABS, LISTS_TAB, LIVE_TAB];

export function useNavItems() {
  const authStore = useAuthStore();
  const route = useRoute();
  const { showLiveTv, onLive } = useLiveNav();

  // "All" plus each type the person has switched on.
  const mediaTabs = computed(() => {
    const enabled = authStore.user?.preferences?.enabledMediaTypes || ALL_MEDIA_TYPES;
    return ALL_MEDIA_TABS.filter((tab) => tab.value === 'all' || enabled.includes(tab.value));
  });

  // Lists always; Live TV once there are channels this account can watch.
  const placeTabs = computed(() => (showLiveTv.value ? [LISTS_TAB, LIVE_TAB] : [LISTS_TAB]));

  const personalPages = computed(() => (authStore.isEditor ? [...PERSONAL_PAGES, PODCASTS_PAGE] : PERSONAL_PAGES));

  const onLists = computed(() => route.path.startsWith('/lists'));
  function isPlaceActive(tab) {
    if (tab.id === 'lists') return onLists.value;
    if (tab.id === 'live') return onLive.value;
    return route.path === tab.to;
  }

  return { mediaTabs, placeTabs, personalPages, isPlaceActive };
}
