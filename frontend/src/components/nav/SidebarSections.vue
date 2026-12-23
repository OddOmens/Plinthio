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
      <h2 class="m-0">
        <button
          :id="`${uid}-${section.id}`"
          type="button"
          :aria-expanded="String(!isCollapsed(section.id))"
          :aria-controls="`${uid}-${section.id}-rows`"
          @click="toggle(section.id)"
          class="w-full h-7 px-2 rounded-md flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition"
        >
          <span class="truncate">{{ sectionLabel(section.id) }}</span>
          <ChevronDown class="w-3.5 h-3.5 flex-shrink-0 transition-transform" :class="isCollapsed(section.id) ? '-rotate-90' : ''" aria-hidden="true" />
        </button>
      </h2>

      <div v-show="!isCollapsed(section.id)" :id="`${uid}-${section.id}-rows`" class="mt-1">
        <!-- Personal pages: a compact row of icon buttons. -->
        <div v-if="section.id === 'you'" class="flex flex-wrap items-center gap-1 px-1">
          <router-link
            v-for="page in personalPages"
            :key="page.id"
            :to="page.to"
            :title="page.label"
            :aria-label="page.label"
            :aria-current="route.path === page.to ? 'page' : undefined"
            @click="$emit('navigate')"
            :class="[
              drawer ? 'w-11 h-11' : 'w-9 h-9',
              'rounded-lg flex items-center justify-center transition',
              route.path === page.to ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
            ]"
          >
            <component :is="page.icon" :class="drawer ? 'w-5 h-5' : 'w-[18px] h-[18px]'" />
          </router-link>
        </div>

        <ul v-else class="flex flex-col gap-0.5 list-none m-0 p-0">
          <li v-for="row in section.rows" :key="row.key">
            <component
              :is="row.to ? 'router-link' : 'button'"
              v-bind="row.to ? { to: row.to } : { type: 'button' }"
              :aria-current="row.active ? (row.to ? 'page' : 'true') : undefined"
              @click="select(row)"
              :class="[
                drawer ? 'h-11 text-base' : 'h-9 text-sm',
                'w-full px-2.5 rounded-lg flex items-center gap-2.5 text-left transition',
                row.active ? 'bg-primary/10 text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60 font-medium'
              ]"
            >
              <component :is="row.icon" :class="drawer ? 'w-5 h-5' : 'w-4 h-4'" class="flex-shrink-0" />
              <span class="truncate flex-1 min-w-0">{{ row.label }}</span>
              <span
                v-if="row.count !== undefined"
                class="text-xs tabular-nums flex-shrink-0"
                :class="row.active ? 'text-primary/80' : 'text-muted-foreground/80'"
              >
                <template v-if="row.count === null"><span aria-hidden="true">…</span><span class="sr-only">{{ $t('navigation.counting') }}</span></template>
                <template v-else>{{ n(row.count) }}</template>
              </span>
            </component>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue';
import { useRoute } from 'vue-router';
import { ChevronDown } from '@lucide/vue';
import { useAuthStore } from '../../stores/auth';
import { useNavStore } from '../../stores/nav';
import { useCustomizationStore } from '../../stores/customization';
import {
  useNavItems, sectionLabel, libraryIcon, LIST_CATEGORY_ICONS, SMART_LIST_ICON, SECTION_ICONS
} from '../../composables/useNavItems';
import { navigationPatch } from '../../utils/navConfig';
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
const { mediaTabs, placeTabs, personalPages, isPlaceActive } = useNavItems();

const onShelf = computed(() => route.path === '/');
const shelfScoped = computed(() => onShelf.value && (route.query.library || route.query.collection));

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
  const places = placeTabs.value.map((tab) => ({
    key: `place:${tab.id}`,
    to: tab.to,
    icon: tab.icon,
    label: tab.label,
    count: tab.id === 'live' ? customizationStore.liveChannelCount : undefined,
    active: isPlaceActive(tab)
  }));
  return [...media, ...places];
}

function libraryRows() {
  return navStore.libraries.map((lib) => ({
    key: `library:${lib.id}`,
    to: { path: '/', query: { library: lib.id } },
    icon: libraryIcon(lib.mediaType),
    label: lib.name,
    count: lib.count,
    active: onShelf.value && route.query.library === lib.id
  }));
}

function listRows(types) {
  return navStore.lists.filter((list) => types.includes(list.type)).map((list) => {
    const isCollection = list.type === 'collection';
    return {
      key: `list:${list.id}`,
      to: isCollection
        ? { path: '/', query: { collection: list.id } }
        : { path: '/lists', query: { category: list.category || 'read', list: list.id } },
      icon: isCollection ? SECTION_ICONS.collections : list.type === 'smart' ? SMART_LIST_ICON : (LIST_CATEGORY_ICONS[list.category] || SECTION_ICONS.lists),
      label: list.name,
      count: list.count,
      active: isCollection
        ? onShelf.value && route.query.collection === list.id
        : route.path === '/lists' && route.query.list === list.id
    };
  });
}

// Sections with nothing in them stay out, the same as hidden ones.
const sections = computed(() => {
  const nav = navStore.navigation;
  const hidden = new Set(nav.hidden);
  return nav.order
    .filter((id) => !hidden.has(id))
    .map((id) => {
      if (id === 'browse') return { id, rows: browseRows() };
      if (id === 'libraries') return { id, rows: libraryRows() };
      if (id === 'lists') return { id, rows: listRows(['readlist', 'smart']) };
      if (id === 'collections') return { id, rows: listRows(['collection']) };
      return { id, rows: personalPages.value };
    })
    .filter((section) => section.rows.length);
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
