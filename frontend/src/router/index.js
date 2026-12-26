import { createRouter, createWebHistory } from 'vue-router';
import HomeView from '../views/HomeView.vue';
import LoginView from '../views/LoginView.vue';

// Shelf and login ship in the main bundle; everything else loads on first visit.
const AdminView = () => import('../views/AdminView.vue');
const SettingsView = () => import('../views/SettingsView.vue');
const DocsView = () => import('../views/DocsView.vue');
const SetupView = () => import('../views/SetupView.vue');
const TitleView = () => import('../views/TitleView.vue');
const ListsView = () => import('../views/ListsView.vue');
const RequestsView = () => import('../views/RequestsView.vue');
const FeaturedView = () => import('../views/FeaturedView.vue');
const DownloadsView = () => import('../views/DownloadsView.vue');
const PartyView = () => import('../views/PartyView.vue');
const LiveView = () => import('../views/LiveView.vue');
const LivePlayerView = () => import('../views/LivePlayerView.vue');
const LinkDeviceView = () => import('../views/LinkDeviceView.vue');
const RecapView = () => import('../views/RecapView.vue');
const StatsView = () => import('../views/StatsView.vue');
import { useAuthStore } from '../stores/auth';

const routes = [
  {
    path: '/',
    name: 'home',
    component: HomeView,
    meta: { requiresAuth: true }
  },
  // A series page, or a title's own page when it isn't part of a series.
  {
    path: '/series/:seriesName',
    name: 'series',
    component: TitleView,
    meta: { requiresAuth: true }
  },
  {
    path: '/title/:id',
    name: 'title',
    component: TitleView,
    meta: { requiresAuth: true }
  },
  {
    // Watch-party invite link.
    path: '/party/:code',
    name: 'Party',
    component: PartyView,
    meta: { requiresAuth: true }
  },
  // Legacy manga-only URLs (bookmarks, history).
  { path: '/manga/series/:seriesName', redirect: (to) => ({ path: `/series/${encodeURIComponent(to.params.seriesName)}`, query: to.query }) },
  { path: '/manga/:id', redirect: (to) => ({ path: `/title/${to.params.id}`, query: to.query }) },
  {
    path: '/login',
    name: 'login',
    component: LoginView
  },
  {
    path: '/setup',
    name: 'setup',
    component: SetupView
  },
  {
    path: '/docs',
    name: 'docs',
    component: DocsView
  },
  {
    path: '/lists',
    name: 'lists',
    component: ListsView,
    meta: { requiresAuth: true }
  },
  {
    // The page is called Libraries; /lists stays the real path because the apps link to it.
    path: '/libraries',
    redirect: (to) => ({ path: '/lists', query: to.query })
  },
  {
    // Legacy Read Lists URL.
    path: '/read-lists',
    redirect: { path: '/lists', query: { category: 'read' } }
  },
  {
    // Plinthio's own collections: all of them, or one by id (/collections/christmas).
    path: '/collections/:id?',
    name: 'featured',
    component: FeaturedView,
    meta: { requiresAuth: true }
  },
  {
    path: '/requests',
    name: 'requests',
    component: RequestsView,
    meta: { requiresAuth: true }
  },
  {
    // Following podcasts and their episodes (editors manage, everyone can browse).
    path: '/podcasts',
    name: 'podcasts',
    component: () => import('../views/PodcastsView.vue'),
    meta: { requiresAuth: true }
  },
  {
    // Music: Home, Albums, Artists, Songs, Genres (?tab=), then album and artist pages.
    path: '/music',
    name: 'music',
    component: () => import('../views/MusicView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/music/album/:id',
    name: 'music-album',
    component: () => import('../views/MusicAlbumView.vue'),
    meta: { requiresAuth: true }
  },
  {
    // :id is an artist id, or "by-name" with ?name=
    path: '/music/artist/:id',
    name: 'music-artist',
    component: () => import('../views/MusicArtistView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/downloads',
    name: 'downloads',
    component: DownloadsView,
    meta: { requiresAuth: true }
  },
  {
    // Channel list and guide (?view=guide).
    path: '/live',
    name: 'live',
    component: LiveView,
    meta: { requiresAuth: true }
  },
  {
    path: '/live/:id',
    name: 'live-channel',
    component: LivePlayerView,
    meta: { requiresAuth: true }
  },
  {
    // Signing a TV in with the code it shows (?code= fills it in).
    path: '/link',
    name: 'link-device',
    component: LinkDeviceView,
    meta: { requiresAuth: true }
  },
  {
    // Recap: the year as full-screen cards. ?year=2026 or ?period=all.
    path: '/recap',
    name: 'recap',
    component: RecapView,
    meta: { requiresAuth: true }
  },
  {
    path: '/stats',
    name: 'stats',
    component: StatsView,
    meta: { requiresAuth: true }
  },
  {
    path: '/settings',
    name: 'settings',
    component: SettingsView,
    meta: { requiresAuth: true }
  },
  {
    path: '/admin',
    name: 'admin',
    component: AdminView,
    meta: { requiresAuth: true, requiresAdmin: true }
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }
];

// Back and Forward return to where the page was left. A page that fills in after it opens
// (the shelf loads its titles) is given a moment to grow tall enough to scroll there.
function whenTallEnough(position, timeout = 1500) {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      const room = document.documentElement.scrollHeight - window.innerHeight;
      if (room >= (position.top || 0) || performance.now() - started > timeout) resolve(position);
      else requestAnimationFrame(check);
    };
    check();
  });
}

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return whenTallEnough(savedPosition);
    // A query change on the same page (the shelf's filters, a title's season) keeps the place;
    // a #link is scrolled to by its page once the target has loaded (DocsView).
    if (to.path === from.path || to.hash) return false;
    return { top: 0 };
  }
});

router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore();

  // Setup only ever goes from "not set up" to "set up", so it's checked once per session.
  if (!authStore.setupChecked) {
    await authStore.checkSetupStatus();
  }

  if (to.path !== '/setup' && to.path !== '/docs' && !authStore.isSetup) {
    return next('/setup');
  }

  if (to.path === '/setup' && authStore.isSetup) {
    return next('/login');
  }

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    // Come back here after signing in — a watch-party invite link, say.
    next(to.fullPath === '/' ? '/login' : { path: '/login', query: { redirect: to.fullPath } });
  } else if (to.meta.requiresAdmin && !authStore.isAdmin) {
    next('/');
  } else {
    next();
  }
});

export default router;
