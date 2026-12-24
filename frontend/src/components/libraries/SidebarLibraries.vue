<template>
  <!-- The person's own libraries: lists, smart lists and folders together, each with its count
       and a menu to rename it, put it on Home or delete it. -->
  <div>
    <ul v-if="rows.length" class="flex flex-col gap-0.5 list-none m-0 p-0">
      <li
        v-for="row in rows"
        :key="row.id"
        class="group flex items-center gap-0.5 rounded-lg transition"
        :class="row.active ? 'bg-primary/10' : 'hover:bg-muted/60 focus-within:bg-muted/60'"
      >
        <router-link
          :to="row.to"
          :aria-current="row.active ? 'page' : undefined"
          @click="$emit('navigate')"
          :class="[
            drawer ? 'min-h-11 text-base' : 'min-h-9 text-sm',
            'flex-1 min-w-0 py-1.5 pl-2.5 pr-1 rounded-lg flex items-center gap-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
            row.active ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-foreground font-medium'
          ]"
        >
          <component :is="row.icon" :class="drawer ? 'w-5 h-5' : 'w-4 h-4'" class="flex-shrink-0" aria-hidden="true" />
          <span class="flex-1 min-w-0 leading-snug [overflow-wrap:anywhere]">
            {{ row.name }}<span v-if="row.smart" class="sr-only">, {{ $t('navigation.libraries.smart') }}</span>
          </span>
          <span
            class="text-xs tabular-nums flex-shrink-0"
            :class="row.active ? 'text-primary/80' : 'text-muted-foreground/80'"
          >
            <template v-if="row.count === null"><span aria-hidden="true">…</span><span class="sr-only">{{ $t('navigation.counting') }}</span></template>
            <template v-else>{{ n(row.count) }}</template>
          </span>
        </router-link>
        <LibraryMenu
          :library="row.library"
          :drawer="drawer"
          @rename="renaming = row.library"
          @toggle-home="toggleHome(row.library)"
          @delete="remove(row.library)"
        />
      </li>
      <!-- The Libraries page, which a desktop side bar layout has no top bar tab for. -->
      <li>
        <router-link
          to="/lists"
          :aria-current="onIndex ? 'page' : undefined"
          @click="$emit('navigate')"
          :class="[
            drawer ? 'min-h-11 text-base' : 'min-h-9 text-sm',
            'py-1.5 px-2.5 rounded-lg flex items-center gap-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
            onIndex ? 'bg-primary/10 text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60 font-medium'
          ]"
        >
          <LayoutGrid :class="drawer ? 'w-5 h-5' : 'w-4 h-4'" class="flex-shrink-0" aria-hidden="true" />
          <span class="flex-1 min-w-0 leading-snug">{{ $t('navigation.libraries.all') }}</span>
        </router-link>
      </li>
    </ul>

    <div v-else-if="navStore.loaded || navStore.error" class="px-2.5 py-2 flex flex-col items-start gap-2">
      <p class="text-sm font-medium text-foreground">{{ $t('navigation.libraries.empty') }}</p>
      <p class="text-xs text-muted-foreground leading-relaxed">{{ $t('navigation.libraries.emptyHint') }}</p>
      <button
        type="button"
        @click="$emit('update:creating', true)"
        class="h-8 px-3 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 whitespace-nowrap transition"
      >
        <Plus class="w-3.5 h-3.5" aria-hidden="true" /> {{ $t('navigation.libraries.new') }}
      </button>
    </div>

    <NewLibraryDialog
      v-if="creating"
      @close="$emit('update:creating', false)"
      @created="opened"
      @smart="startSmart"
    />
    <RenameLibraryDialog v-if="renaming" :library="renaming" @close="renaming = null" />
    <Teleport to="body">
      <div v-if="smartCategory" @keydown.escape.stop="smartCategory = null">
        <SmartListEditor :category="smartCategory" @close="smartCategory = null" @saved="opened" />
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Plus, LayoutGrid } from '@lucide/vue';
import api from '../../api/client';
import { useNavStore } from '../../stores/nav';
import { useDialogStore } from '../../stores/dialog';
import { libraryIcon } from '../../composables/useNavItems';
import { LIST_CATEGORIES } from '../../constants/media';
import { libraryLink, isLibraryOpen } from './libraryLinks';
import SmartListEditor from '../features/SmartListEditor.vue';
import LibraryMenu from './LibraryMenu.vue';
import NewLibraryDialog from './NewLibraryDialog.vue';
import RenameLibraryDialog from './RenameLibraryDialog.vue';
import { n, t } from '../../i18n';

const props = defineProps({
  creating: { type: Boolean, default: false },
  drawer: { type: Boolean, default: false },
  // The media type being browsed, which a new smart library starts from.
  activeType: { type: String, default: '' }
});
const emit = defineEmits(['update:creating', 'navigate']);

const route = useRoute();
const router = useRouter();
const navStore = useNavStore();
const dialog = useDialogStore();

const renaming = ref(null);
const smartCategory = ref(null);

const rows = computed(() => navStore.lists.map((library) => ({
  id: library.id,
  library,
  name: library.name,
  smart: library.type === 'smart',
  icon: libraryIcon(library),
  count: library.count,
  to: libraryLink(library),
  active: isLibraryOpen(route, library)
})));

const onIndex = computed(() => route.path === '/lists' && !route.query.list);

function opened(library) {
  navStore.refresh();
  if (library?.id) router.push(libraryLink(library));
}

// A smart library's category only says which tab of the Libraries page shows it (its rules
// pick the titles), so it starts from what's being browsed.
function startSmart() {
  emit('update:creating', false);
  const fromPage = route.path === '/lists' && route.query.category;
  const fromType = LIST_CATEGORIES.find((c) => c.mediaTypes.includes(props.activeType))?.id;
  smartCategory.value = LIST_CATEGORIES.find((c) => c.id === fromPage)?.id || fromType || 'movies';
}

const failed = (err, key) => dialog.alert({ type: 'error', message: err.response?.data?.error || t(key) });

async function toggleHome(library) {
  try {
    await api.put(`/collections/${library.id}`, { pinnedHome: !library.pinnedHome });
    await navStore.changed();
  } catch (err) {
    failed(err, 'navigation.libraries.errors.home');
  }
}

async function remove(library) {
  const ok = await dialog.confirm({
    title: t('navigation.libraries.deleteTitle', { name: library.name }),
    message: t('navigation.libraries.deleteMessage'),
    confirmText: t('navigation.libraries.delete'),
    danger: true
  });
  if (!ok) return;
  try {
    await api.delete(`/collections/${library.id}`);
  } catch (err) {
    failed(err, 'navigation.libraries.errors.delete');
    return;
  }
  // Not left looking at a library that's gone.
  if (isLibraryOpen(route, library)) {
    if (route.path === '/') {
      const { collection, ...query } = route.query;
      router.replace({ path: '/', query });
    } else {
      router.replace({ path: '/lists', query: route.query.category ? { category: route.query.category } : {} });
    }
  }
  navStore.changed();
}
</script>
