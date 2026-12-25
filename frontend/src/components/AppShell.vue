<template>
  <div class="min-h-screen bg-background text-foreground transition-colors" :class="showNav && isSidebar ? 'flex flex-col md:flex-row' : 'flex flex-col'">
    <!-- display: contents, so the side bar and header stay flex items of the shell. -->
    <div v-if="showNav" ref="navEl" class="contents">
      <component
        :is="isSidebar ? Sidebar : Navbar"
        :active-type="activeType"
        :search-query="query"
        @filter-type="filterType"
        @update:search-query="typed"
        @submit-search="submitSearch"
      />
    </div>
    <div :class="contentClass">
      <slot />
    </div>
  </div>
</template>

<script>
// Set when typing in one page's search box takes the person to the shelf, so the box on the
// shelf's header picks up the focus and they can keep typing.
let focusSearchUntil = 0;
</script>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import Navbar from './Navbar.vue';
import Sidebar from './Sidebar.vue';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';

// The app's navigation around a page: the side bar or the top bar, per the layout setting.
// On most pages the media tabs and search lead to the shelf. A page that runs the shelf
// itself (Home) passes activeType and searchQuery and listens for filter-type and
// update:searchQuery, and then gets every change instead.
const props = defineProps({
  activeType: { type: String, default: '' },
  searchQuery: { type: String, default: undefined },
  contentClass: { type: String, default: 'flex-1 flex flex-col min-w-0' },
  // Declared so the shell can tell whether the page handles these itself.
  onFilterType: { type: Function, default: null },
  'onUpdate:searchQuery': { type: Function, default: null }
});

const SEARCH_DELAY_MS = 900;

const router = useRouter();
const authStore = useAuthStore();
const customizationStore = useCustomizationStore();

const isSidebar = computed(() => customizationStore.isSidebarLayout(authStore.user));
// Pages open without a sign-in (the docs) show no navigation to someone signed out.
const showNav = computed(() => authStore.isAuthenticated && !!authStore.user);

const controlled = computed(() => props.searchQuery !== undefined && !!props['onUpdate:searchQuery']);
const localQuery = ref('');
const query = computed(() => (controlled.value ? props.searchQuery : localQuery.value));

function filterType(type) {
  // Music has its own pages (albums, artists, a queue) rather than a shelf filter.
  if (type === 'music') return router.push('/music');
  if (props.onFilterType) return props.onFilterType(type);
  // The shelf reads a missing ?type as the person's start page, so All is spelled out too.
  router.push(type ? { path: '/', query: { type } } : { path: '/' });
}

let searchTimer = null;
function goSearch(value) {
  clearTimeout(searchTimer);
  const q = String(value || '').trim();
  if (!q) return;
  focusSearchUntil = Date.now() + 3000;
  router.push({ path: '/', query: { search: q } });
}

function typed(value) {
  if (controlled.value) return props['onUpdate:searchQuery'](value);
  localQuery.value = value;
  clearTimeout(searchTimer);
  if (value.trim()) searchTimer = setTimeout(() => goSearch(value), SEARCH_DELAY_MS);
}

function submitSearch(value) {
  if (controlled.value) return;
  goSearch(value);
}

const navEl = ref(null);
function focusSearch() {
  const inputs = [...(navEl.value?.querySelectorAll('input[type="text"]') || [])];
  const input = inputs.find((el) => el.offsetParent !== null);
  if (!input) return;
  input.focus();
  const end = input.value.length;
  input.setSelectionRange(end, end);
}

// The header that stays at the top at this width (the top bar, or the side bar's phone
// header), for a page that scrolls something to just below it. 0 beside the side bar.
function headerHeight() {
  const header = [...(navEl.value?.querySelectorAll('header') || [])].find((el) => el.getClientRects().length > 0);
  return header ? header.getBoundingClientRect().height : 0;
}

onMounted(() => {
  if (Date.now() > focusSearchUntil) return;
  focusSearchUntil = 0;
  nextTick(focusSearch);
});
onBeforeUnmount(() => clearTimeout(searchTimer));

defineExpose({ headerHeight });
</script>
