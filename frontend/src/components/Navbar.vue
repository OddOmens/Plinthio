<template>
  <header class="sticky top-0 z-40 bg-background/80 backdrop-blur-md border-b border-border safe-top transition-colors">
    <div class="page-width mx-auto px-3 sm:px-5 lg:px-8 h-[58px] sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4">
      <router-link to="/" class="flex items-center gap-2.5 sm:gap-3 flex-shrink-0 group">
        <AppLogo class="w-8 h-8 sm:w-9 sm:h-9 flex-shrink-0" />
        <span class="text-base sm:text-lg font-semibold tracking-tight text-foreground truncate max-w-[140px] sm:max-w-none">
          {{ customizationStore.serverName || 'Plinthio' }}
        </span>
      </router-link>

      <!-- Narrower desktops can't fit every name (longer still in some languages): there each
           tab but the current one shows its icon, with the name as its tooltip. Tabs that
           still don't fit go under More. -->
      <nav
        ref="tabsEl"
        :aria-label="$t('navigation.topbarLabel')"
        class="hidden lg:flex items-center gap-0.5 lg:gap-1 bg-muted/50 p-1 rounded-xl border border-border flex-shrink min-w-0 overflow-hidden"
      >
        <template v-for="(entry, index) in desktopEntries" :key="entry.id">
          <!-- Libraries and Live TV are places of their own, not media types, so they sit after a divider. -->
          <span v-if="index === dividerAt && index < fitCount" class="w-px h-5 bg-border mx-1 flex-shrink-0" aria-hidden="true" />
          <button
            v-if="entry.kind === 'media'"
            v-show="index < fitCount"
            type="button"
            data-tab
            @click="$emit('filter-type', entry.value)"
            :title="entry.label"
            :aria-label="entry.label"
            :aria-pressed="String(activeType === entry.value)"
            :class="[tabClass, activeType === entry.value ? activeTab : idleTab]"
          >
            <component :is="entry.icon" class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span :class="activeType === entry.value ? '' : 'hidden min-[1440px]:inline'">{{ entry.label }}</span>
          </button>
          <router-link
            v-else
            v-show="index < fitCount"
            data-tab
            :to="entry.to"
            :title="entry.label"
            :aria-label="entry.label"
            :aria-current="isPlaceActive(entry) ? 'page' : undefined"
            :class="[tabClass, isPlaceActive(entry) ? activeTab : idleTab]"
          >
            <component :is="entry.icon" class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span :class="isPlaceActive(entry) ? '' : 'hidden min-[1440px]:inline'">{{ entry.label }}</span>
          </router-link>
        </template>

        <div v-if="overflow.length" class="relative flex-shrink-0" v-click-outside="closeMore">
          <button
            ref="moreBtn"
            type="button"
            :aria-label="$t('navigation.more')"
            :title="$t('navigation.more')"
            :aria-expanded="String(moreOpen)"
            :aria-controls="moreOpen ? moreMenuId : undefined"
            @click="moreOpen = !moreOpen"
            @keydown.escape="closeMore"
            :class="[tabClass, overflowActive ? activeTab : idleTab]"
          >
            <MoreHorizontal class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
          </button>
          <div
            v-if="moreOpen"
            :id="moreMenuId"
            class="fixed z-50 mt-2 w-52 rounded-xl border border-border bg-card shadow-lg shadow-black/5 py-1.5"
            :style="moreMenuStyle"
            @keydown.escape="closeMoreAndFocus"
          >
            <template v-for="entry in overflow" :key="entry.id">
              <button
                v-if="entry.kind === 'media'"
                type="button"
                @click="$emit('filter-type', entry.value); closeMore()"
                :aria-pressed="String(activeType === entry.value)"
                :class="[menuItem, activeType === entry.value ? 'text-foreground font-semibold bg-muted/60' : 'text-foreground']"
              >
                <component :is="entry.icon" class="w-4 h-4 text-muted-foreground" />
                {{ entry.label }}
              </button>
              <router-link
                v-else
                :to="entry.to"
                @click="closeMore"
                :aria-current="isPlaceActive(entry) ? 'page' : undefined"
                :class="[menuItem, isPlaceActive(entry) ? 'text-foreground font-semibold bg-muted/60' : 'text-foreground']"
              >
                <component :is="entry.icon" class="w-4 h-4 text-muted-foreground" />
                {{ entry.label }}
              </router-link>
            </template>
          </div>
        </div>
      </nav>

      <div class="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
        <div class="relative hidden sm:block w-52 md:w-64 lg:w-56 xl:w-64">
          <Search class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            :value="searchQuery"
            @input="$emit('update:searchQuery', $event.target.value)"
            @keydown.enter="$emit('submit-search', $event.target.value)"
            :placeholder="$t('nav.searchLibrary')"
            :aria-label="$t('nav.searchLibrary')"
            :class="searchQuery ? 'pr-8' : 'pr-3'"
            class="w-full h-9 bg-muted/50 border border-border rounded-xl pl-8.5 text-xs lg:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 focus:bg-background transition"
          />
          <button :aria-label="$t('nav.clearSearch')"
            v-if="searchQuery"
            type="button"
            @click="$emit('update:searchQuery', '')"
            class="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </div>

        <UserMenu placement="bottom-end" :show-label="false" />
      </div>
    </div>

    <NavPhoneBar
      :active-type="activeType"
      :search-query="searchQuery"
      :tabs="mediaEntries"
      :places="placeEntries"
      search-class="sm:hidden"
      pills-class="lg:hidden"
      @filter-type="$emit('filter-type', $event)"
      @update:search-query="$emit('update:searchQuery', $event)"
      @submit-search="$emit('submit-search', $event)"
    />
  </header>
</template>

<script setup>
import { computed, ref, watch, nextTick, useId, onMounted, onBeforeUnmount } from 'vue';
import { Search, X, MoreHorizontal } from '@lucide/vue';
import AppLogo from './AppLogo.vue';
import UserMenu from './UserMenu.vue';
import NavPhoneBar from './nav/NavPhoneBar.vue';
import { useCustomizationStore } from '../stores/customization';
import { useNavStore } from '../stores/nav';
import { useNavItems } from '../composables/useNavItems';
import { vClickOutside } from '../utils/clickOutside';

const props = defineProps({
  activeType: { type: String, default: 'all' },
  searchQuery: { type: String, default: '' }
});

defineEmits(['filter-type', 'update:searchQuery', 'submit-search']);

const customizationStore = useCustomizationStore();
const navStore = useNavStore();
const { mediaTabs, placeTabs, isPlaceActive } = useNavItems();
navStore.load();

// Tabs the person (or their admin) took off the top bar.
const hiddenTabs = computed(() => new Set(navStore.navigation.topbar.hidden));
const mediaEntries = computed(() => mediaTabs.value.filter((tab) => !hiddenTabs.value.has(tab.value)));
const placeEntries = computed(() => placeTabs.value.filter((tab) => !hiddenTabs.value.has(tab.id)));
const desktopEntries = computed(() => [...mediaEntries.value, ...placeEntries.value]);
const dividerAt = computed(() => (mediaEntries.value.length && placeEntries.value.length ? mediaEntries.value.length : -1));

const tabClass = 'h-8 lg:h-8.5 px-2.5 lg:px-3 rounded-lg text-xs lg:text-sm font-medium transition-all flex items-center gap-1.5 lg:gap-2 flex-shrink-0 whitespace-nowrap';
const activeTab = 'bg-background text-foreground shadow-sm font-semibold';
const idleTab = 'text-muted-foreground hover:text-foreground';
const menuItem = 'w-full h-10 px-3.5 text-sm font-medium hover:bg-muted/70 transition flex items-center gap-3 text-left';

// How many tabs fit; the rest go under More. Measured with every tab showing, then cut back.
const tabsEl = ref(null);
const moreBtn = ref(null);
const fitCount = ref(Infinity);
const MORE_WIDTH = 44;

async function measure() {
  fitCount.value = Infinity;
  await nextTick();
  const el = tabsEl.value;
  if (!el || el.offsetParent === null) return;
  if (el.scrollWidth <= el.clientWidth + 1) return;
  const room = el.clientWidth - MORE_WIDTH - 8;
  const tabs = [...el.querySelectorAll('[data-tab]')];
  let used = 0;
  let fit = 0;
  for (const tab of tabs) {
    used += tab.offsetWidth + 4;
    if (used > room) break;
    fit++;
  }
  fitCount.value = Math.max(1, fit);
}

const overflow = computed(() => (Number.isFinite(fitCount.value) ? desktopEntries.value.slice(fitCount.value) : []));
const overflowActive = computed(() => overflow.value.some((e) => (e.kind === 'media' ? props.activeType === e.value : isPlaceActive(e))));

const moreOpen = ref(false);
const moreMenuStyle = ref({});
const moreMenuId = useId();
function closeMore() { moreOpen.value = false; }
// Escape from inside the list removes the item that had focus; hand it back to More.
function closeMoreAndFocus() {
  moreOpen.value = false;
  nextTick(() => moreBtn.value?.focus());
}
watch(moreOpen, (open) => {
  if (!open) return;
  const rect = moreBtn.value?.getBoundingClientRect();
  if (rect) moreMenuStyle.value = { top: `${rect.bottom}px`, left: `${Math.max(8, rect.right - 208)}px` };
});

watch(() => [desktopEntries.value.map((e) => e.id).join(), props.activeType, customizationStore.serverName], () => measure());
let resizeFrame = 0;
function onResize() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => { closeMore(); measure(); });
}
onMounted(() => {
  measure();
  window.addEventListener('resize', onResize, { passive: true });
});
onBeforeUnmount(() => {
  cancelAnimationFrame(resizeFrame);
  window.removeEventListener('resize', onResize);
});
</script>
