// What the side bar shows (GET /api/nav): the person's own libraries (lists, smart lists and
// folders) and the media type counts, the admin's media folders, and the navigation layout the
// admin allows. Loaded once per sign-in. Anything that changes a library calls changed(), so
// every page showing libraries can follow; a media folder change calls refresh().
import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import api from '../api/client';
import { useAuthStore } from './auth';
import { DEFAULT_NAVIGATION, effectiveNavigation } from '../utils/navConfig';

// Smart lists are counted in the background on the server; another look picks the counts up.
const PENDING_RETRY_MS = 2000;
const PENDING_RETRIES = 3;

export const useNavStore = defineStore('nav', () => {
  const authStore = useAuthStore();

  const libraries = ref([]);
  const lists = ref([]);
  const mediaTypes = ref({});
  const defaults = ref(DEFAULT_NAVIGATION);
  const userCanChange = ref(true);
  const loaded = ref(false);
  const error = ref(false);
  // Goes up whenever a library is made, renamed, pinned, filled or deleted, for pages showing
  // libraries (Home, the Libraries page) to reload.
  const changes = ref(0);
  let loadedFor = null;
  let inFlight = null;
  let request = 0;
  let retryTimer = null;
  let retries = 0;
  // Set by the first load(), so an account that signs in afterwards gets its own.
  let wanted = false;

  async function fetchNav({ fresh = false, retry = false } = {}) {
    const userId = authStore.user?.id;
    if (!authStore.isAuthenticated || !userId) return;
    const id = ++request;
    clearTimeout(retryTimer);
    try {
      const res = await api.get('/nav', { params: fresh ? { fresh: 1 } : {} });
      // A slower, older answer (or one for the account before a switch) is dropped.
      if (id !== request || authStore.user?.id !== userId) return;
      const data = res.data || {};
      libraries.value = data.libraries || [];
      lists.value = data.lists || [];
      mediaTypes.value = data.mediaTypes || {};
      defaults.value = data.defaults || DEFAULT_NAVIGATION;
      userCanChange.value = data.userCanChange !== false;
      loaded.value = true;
      error.value = false;
      loadedFor = userId;
      retries = retry ? retries + 1 : 0;
      if (data.pendingCounts && retries < PENDING_RETRIES) {
        retryTimer = setTimeout(() => fetchNav({ retry: true }), PENDING_RETRY_MS);
      }
    } catch (err) {
      if (id === request) error.value = true;
    }
  }

  /** Loads once per signed-in account; later calls share the first. */
  function load() {
    wanted = true;
    const userId = authStore.user?.id;
    if (!userId || loadedFor === userId) return Promise.resolve();
    if (!inFlight) {
      const pending = fetchNav().finally(() => { if (inFlight === pending) inFlight = null; });
      inFlight = pending;
    }
    return inFlight;
  }

  /** Fresh counts, past the server's short cache: after a library or media folder changes. */
  function refresh() {
    if (!authStore.user?.id) return Promise.resolve();
    return fetchNav({ fresh: true });
  }

  /** After any change to a library: the side bar recounts and pages showing libraries reload. */
  function changed() {
    changes.value++;
    return refresh();
  }

  function reset() {
    request++;
    inFlight = null;
    clearTimeout(retryTimer);
    libraries.value = [];
    lists.value = [];
    mediaTypes.value = {};
    defaults.value = DEFAULT_NAVIGATION;
    userCanChange.value = true;
    loaded.value = false;
    error.value = false;
    loadedFor = null;
  }

  // Follows the person's own preference as it changes, before the server has answered.
  const navigation = computed(() => effectiveNavigation(authStore.user?.preferences?.navigation, defaults.value, userCanChange.value));

  watch(() => authStore.user?.id || null, (id, before) => {
    if (id === before) return;
    reset();
    if (id && wanted) load();
  });

  // Hiding a media folder or kids content changes the counts.
  let prefsTimer = null;
  watch(
    () => JSON.stringify([authStore.user?.preferences?.hiddenLibraries || null, authStore.user?.preferences?.hideKids === true]),
    () => {
      if (!loaded.value) return;
      clearTimeout(prefsTimer);
      // After the preference has saved, so the server counts with it.
      prefsTimer = setTimeout(refresh, 800);
    }
  );

  return {
    libraries, lists, mediaTypes, defaults, userCanChange, loaded, error, navigation, changes,
    load, refresh, changed, reset
  };
});
