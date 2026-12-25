<template>
  <aside class="hidden md:flex md:flex-col w-64 flex-shrink-0 h-screen sticky top-0 border-r border-border bg-background/95 backdrop-blur-md transition-colors">
    <router-link to="/" class="flex items-center gap-3 px-4 h-[68px] border-b border-border flex-shrink-0 group">
      <AppLogo class="w-9 h-9 flex-shrink-0" />
      <span class="text-lg font-semibold tracking-tight text-foreground truncate">
        {{ customizationStore.serverName || 'Plinthio' }}
      </span>
    </router-link>

    <div class="p-3 border-b border-border">
      <div class="relative">
        <Search class="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          :value="searchQuery"
          @input="$emit('update:searchQuery', $event.target.value)"
          @keydown.enter="$emit('submit-search', $event.target.value)"
          :placeholder="$t('nav.searchLibrary')"
          :aria-label="$t('nav.searchLibrary')"
          :class="searchQuery ? 'pr-9' : 'pr-3'"
          class="w-full h-10 bg-muted/50 border border-border rounded-xl pl-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 focus:bg-background transition"
        />
        <button :aria-label="$t('nav.clearSearch')"
          v-if="searchQuery"
          type="button"
          @click="$emit('update:searchQuery', '')"
          class="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition"
        >
          <X class="w-4 h-4" />
        </button>
      </div>
    </div>

    <nav :aria-label="$t('navigation.sidebarLabel')" class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
      <SidebarSections :active-type="activeType" @filter-type="$emit('filter-type', $event)" />
    </nav>

    <div class="p-3 border-t border-border flex-shrink-0">
      <UserMenu placement="top-start" :show-label="true" label-class="inline" />
    </div>
  </aside>

  <!-- Phones and tablets: one header, with the sections in a drawer. -->
  <header class="md:hidden sticky top-0 z-40 bg-background/80 backdrop-blur-md border-b border-border safe-top transition-colors">
    <div class="px-4 h-[56px] sm:h-[60px] flex items-center justify-between gap-3">
      <button
        ref="openBtn"
        type="button"
        :aria-label="$t('nav.openMenu')"
        :title="$t('nav.openMenu')"
        aria-haspopup="dialog"
        :aria-expanded="String(mobileOpen)"
        @click="mobileOpen = true"
        class="w-10 h-10 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/70 active:scale-95 transition flex-shrink-0"
      >
        <Menu class="w-5 h-5 sm:w-6 sm:h-6" />
      </button>

      <router-link to="/" class="flex items-center gap-2.5 flex-1 min-w-0 justify-center group">
        <AppLogo class="w-8 h-8 flex-shrink-0" />
        <span class="text-base font-semibold tracking-tight text-foreground truncate">
          {{ customizationStore.serverName || 'Plinthio' }}
        </span>
      </router-link>

      <UserMenu placement="bottom-end" :show-label="false" />
    </div>

    <NavPhoneBar
      :active-type="activeType"
      :search-query="searchQuery"
      :tabs="mediaTabs"
      :places="placeTabs"
      @filter-type="$emit('filter-type', $event)"
      @update:search-query="$emit('update:searchQuery', $event)"
      @submit-search="$emit('submit-search', $event)"
    />
  </header>

  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="opacity-0"
    enter-to-class="opacity-100"
    leave-active-class="transition duration-150 ease-in"
    leave-from-class="opacity-100"
    leave-to-class="opacity-0"
  >
    <div
      v-if="mobileOpen"
      class="md:hidden fixed inset-0 z-50 bg-black/50"
      aria-hidden="true"
      @click="closeDrawer"
    />
  </Transition>

  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="-translate-x-full"
    enter-to-class="translate-x-0"
    leave-active-class="transition duration-150 ease-in"
    leave-from-class="translate-x-0"
    leave-to-class="-translate-x-full"
  >
    <div
      v-if="mobileOpen"
      ref="drawerEl"
      role="dialog"
      aria-modal="true"
      :aria-label="$t('navigation.menu')"
      class="md:hidden fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-background border-r border-border flex flex-col safe-top safe-bottom"
      @keydown.escape="closeDrawer"
      @keydown.tab="trapTab"
    >
      <div class="flex items-center justify-between px-4 h-[56px] sm:h-[60px] border-b border-border flex-shrink-0">
        <router-link to="/" @click="closeDrawer" class="flex items-center gap-2.5 min-w-0 group">
          <AppLogo class="w-8 h-8 flex-shrink-0" />
          <span class="text-base font-semibold tracking-tight text-foreground truncate">
            {{ customizationStore.serverName || 'Plinthio' }}
          </span>
        </router-link>
        <button
          ref="closeBtn"
          type="button"
          :aria-label="$t('nav.closeMenu')"
          @click="closeDrawer"
          class="w-10 h-10 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/70 active:scale-95 transition"
        >
          <X class="w-5 h-5" />
        </button>
      </div>

      <nav :aria-label="$t('navigation.sidebarLabel')" class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
        <SidebarSections
          drawer
          :active-type="activeType"
          @filter-type="$emit('filter-type', $event)"
          @navigate="closeDrawer"
        />
      </nav>
    </div>
  </Transition>
</template>

<script setup>
import { ref, watch, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import { Search, X, Menu } from '@lucide/vue';
import AppLogo from './AppLogo.vue';
import UserMenu from './UserMenu.vue';
import NavPhoneBar from './nav/NavPhoneBar.vue';
import SidebarSections from './nav/SidebarSections.vue';
import { useCustomizationStore } from '../stores/customization';
import { useNavStore } from '../stores/nav';
import { useNavItems } from '../composables/useNavItems';

defineProps({
  activeType: { type: String, default: 'all' },
  searchQuery: { type: String, default: '' }
});

defineEmits(['filter-type', 'update:searchQuery', 'submit-search']);

const customizationStore = useCustomizationStore();
const navStore = useNavStore();
const route = useRoute();
const { mediaTabs, placeTabs } = useNavItems();
navStore.load();

const mobileOpen = ref(false);
const openBtn = ref(null);
const closeBtn = ref(null);
const drawerEl = ref(null);

function closeDrawer() {
  if (!mobileOpen.value) return;
  mobileOpen.value = false;
  nextTick(() => openBtn.value?.focus());
}

// The page behind the backdrop is covered, so Tab cycles inside the drawer.
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function trapTab(event) {
  const root = drawerEl.value;
  if (!root) return;
  const items = [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!root.contains(active) || active === root) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

watch(mobileOpen, (open) => { if (open) nextTick(() => closeBtn.value?.focus()); });
watch(() => route.fullPath, () => { mobileOpen.value = false; });
</script>

<style scoped>
.safe-top {
  padding-top: max(0rem, env(safe-area-inset-top));
}
</style>
