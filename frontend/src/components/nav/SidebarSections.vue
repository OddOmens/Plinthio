<template>
  <!-- The side bar's sections, in the layout the person (or their admin) chose. Shared by the
       desktop side bar and the phone drawer, which only differ in row size. -->
  <div class="flex flex-col gap-3">
    <section
      v-for="section in sections"
      :key="section.id"
      :aria-labelledby="`${uid}-${section.id}`"
      class="flex flex-col"
    >
      <div class="flex items-center gap-1">
        <h2 class="m-0 flex-1 min-w-0">
          <button
            :id="`${uid}-${section.id}`"
            type="button"
            :aria-expanded="String(!isCollapsed(section.id))"
            :aria-controls="`${uid}-${section.id}-rows`"
            @click="toggle(section.id)"
            class="w-full min-h-7 px-2 rounded-md flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition"
          >
            <span class="text-left">{{ sectionLabel(section.id) }}</span>
            <ChevronDown class="w-3.5 h-3.5 flex-shrink-0 transition-transform" :class="isCollapsed(section.id) ? '-rotate-90' : ''" aria-hidden="true" />
          </button>
        </h2>
        <button
          v-if="section.id === 'libraries'"
          type="button"
          :aria-label="$t('navigation.libraries.new')"
          :title="$t('navigation.libraries.new')"
          @click="creating = true"
          :class="drawer ? 'w-10 h-10' : 'w-7 h-7'"
          class="flex-shrink-0 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition"
        >
          <Plus :class="drawer ? 'w-5 h-5' : 'w-4 h-4'" aria-hidden="true" />
        </button>
      </div>

      <div v-show="!isCollapsed(section.id)" :id="`${uid}-${section.id}-rows`" class="mt-1">
        <SidebarLibraries
          v-if="section.id === 'libraries'"
          v-model:creating="creating"
          :drawer="drawer"
          @navigate="$emit('navigate')"
        />

        <ul v-else class="flex flex-col gap-0.5 list-none m-0 p-0">
          <li v-for="row in section.rows" :key="row.key">
            <component
              :is="row.to ? 'router-link' : 'button'"
              v-bind="row.to ? { to: row.to } : { type: 'button' }"
              :aria-current="row.active ? (row.to ? 'page' : 'true') : undefined"
              @click="select(row)"
              :class="[
                drawer ? 'min-h-11 text-base' : 'min-h-9 text-sm',
                'w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left transition',
                row.active ? 'bg-primary/10 text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60 font-medium'
              ]"
            >
              <component :is="row.icon" :class="drawer ? 'w-5 h-5' : 'w-4 h-4'" class="flex-shrink-0" />
              <span class="flex-1 min-w-0 leading-snug">{{ row.label }}</span>
              <span
                v-if="row.count !== undefined"
                class="text-xs tabular-nums flex-shrink-0"
                :class="row.active ? 'text-primary/80' : 'text-muted-foreground/80'"
              >{{ n(row.count) }}</span>
            </component>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, computed, useId } from 'vue';
import { useRoute } from 'vue-router';
import { ChevronDown, Plus } from '@lucide/vue';
import { useAuthStore } from '../../stores/auth';
import { useNavStore } from '../../stores/nav';
import { useCustomizationStore } from '../../stores/customization';
import { useNavItems, sectionLabel } from '../../composables/useNavItems';
import { navigationPatch } from '../../utils/navConfig';
import SidebarLibraries from '../libraries/SidebarLibraries.vue';
import { n } from '../../i18n';

const props = defineProps({
  activeType: { type: String, default: '' },
  // Bigger rows for the phone drawer.
  drawer: { type: Boolean, default: false }
});
const emit = defineEmits(['filter-type', 'navigate']);

const uid = useId();
const route = useRoute();
const authStore = useAuthStore();
const navStore = useNavStore();
const customizationStore = useCustomizationStore();
const { mediaTabs, placeTabs, isPlaceActive } = useNavItems();

const creating = ref(false);

const shelfScoped = computed(() => route.path === '/' && (route.query.library || route.query.collection));

const mediaCount = (type) => {
  if (!navStore.loaded) return undefined;
  if (type === 'all') return Object.values(navStore.mediaTypes).reduce((sum, c) => sum + c, 0);
  return navStore.mediaTypes[type] || 0;
};

function browseRows() {
  // Types with nothing on this server for this person stay out, unless one is open.
  const media = mediaTabs.value
    .map((tab) => ({
      key: `media:${tab.value}`,
      type: tab.value,
      icon: tab.icon,
      label: tab.label,
      count: mediaCount(tab.value),
      active: props.activeType === tab.value && !shelfScoped.value
    }))
    .filter((row) => row.type === 'all' || row.count !== 0 || props.activeType === row.type);
  // The libraries have a section of their own here, unless it's hidden; then Browse keeps the link.
  const nav = navStore.navigation;
  const ownSection = nav.order.includes('libraries') && !nav.hidden.includes('libraries');
  const places = placeTabs.value.filter((tab) => tab.id !== 'lists' || !ownSection).map((tab) => ({
    key: `place:${tab.id}`,
    to: tab.to,
    icon: tab.icon,
    label: tab.label,
    count: tab.id === 'live' ? customizationStore.liveChannelCount : undefined,
    active: isPlaceActive(tab)
  }));
  return [...media, ...places];
}

// My libraries always shows, even empty, so there's somewhere to make the first one.
const sections = computed(() => {
  const nav = navStore.navigation;
  const hidden = new Set(nav.hidden);
  return nav.order
    .filter((id) => !hidden.has(id))
    .map((id) => (id === 'browse' ? { id, rows: browseRows() } : { id }));
});

function select(row) {
  if (row.type) emit('filter-type', row.type);
  emit('navigate');
}

const isCollapsed = (id) => navStore.navigation.collapsed.includes(id);

// Folding is saved quietly: it's undone if the save fails, and there's nothing to report.
const quietRun = (save) => save().then((data) => ({ ok: true, data }), () => ({ ok: false }));
function toggle(id) {
  const collapsed = new Set(navStore.navigation.collapsed);
  if (collapsed.has(id)) collapsed.delete(id);
  else collapsed.add(id);
  authStore.patchPreferences(
    { navigation: navigationPatch(authStore.user?.preferences?.navigation, { collapsed: [...collapsed] }) },
    quietRun
  );
}
</script>
