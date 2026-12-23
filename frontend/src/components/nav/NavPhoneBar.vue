<template>
  <!-- The phone part of either header: search, then the media type pills. The pill row fades
       at an edge where more pills are hidden, so it's clear it scrolls; the chosen one is
       scrolled into view. -->
  <div :class="searchClass" class="px-4 pt-0.5 pb-2">
    <div class="relative w-full flex items-center">
      <Search class="w-4 h-4 absolute left-3.5 text-muted-foreground pointer-events-none" />
      <input
        type="text"
        :value="searchQuery"
        @input="$emit('update:searchQuery', $event.target.value)"
        @keydown.enter="$emit('submit-search', $event.target.value)"
        :placeholder="$t('nav.searchEverything')"
        :aria-label="$t('nav.searchEverything')"
        class="w-full h-9.5 bg-muted/60 dark:bg-muted/30 border border-border/80 rounded-xl pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 focus:bg-background transition shadow-xs"
      />
      <button :aria-label="$t('nav.clearSearch')"
        v-if="searchQuery"
        @click="$emit('update:searchQuery', '')"
        type="button"
        class="absolute right-2.5 w-6 h-6 rounded-full bg-muted-foreground/20 hover:bg-muted-foreground/30 flex items-center justify-center text-muted-foreground hover:text-foreground transition"
        :title="$t('nav.clearSearch')"
      >
        <X class="w-3.5 h-3.5" />
      </button>
    </div>
  </div>

  <div
    v-if="tabs.length || places.length"
    ref="pillsEl"
    @scroll.passive="updatePillEdges"
    :class="pillsClass"
    class="px-4 pb-2.5 sm:pb-2 flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar"
    :style="pillsMask"
  >
    <button
      v-for="tab in tabs"
      :key="tab.value"
      type="button"
      :data-active="activeType === tab.value || undefined"
      :aria-pressed="String(activeType === tab.value)"
      @click="$emit('filter-type', tab.value)"
      :class="[pillClass, activeType === tab.value ? activePill : idlePill]"
    >
      <component :is="tab.icon" class="w-3.5 h-3.5" />
      <span>{{ tab.label }}</span>
    </button>
    <span v-if="tabs.length && places.length" class="w-px h-5 bg-border mx-0.5 flex-shrink-0" aria-hidden="true" />
    <router-link
      v-for="place in places"
      :key="place.id"
      :to="place.to"
      :data-active="isPlaceActive(place) || undefined"
      :aria-current="isPlaceActive(place) ? 'page' : undefined"
      :class="[pillClass, isPlaceActive(place) ? activePill : idlePill]"
    >
      <component :is="place.icon" class="w-3.5 h-3.5" />
      <span>{{ place.label }}</span>
    </router-link>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { Search, X } from '@lucide/vue';
import { useNavItems } from '../../composables/useNavItems';

const props = defineProps({
  activeType: { type: String, default: 'all' },
  searchQuery: { type: String, default: '' },
  tabs: { type: Array, default: () => [] },
  places: { type: Array, default: () => [] },
  // Breakpoint classes: each header decides from what width its own controls take over.
  searchClass: { type: String, default: '' },
  pillsClass: { type: String, default: '' }
});

defineEmits(['filter-type', 'update:searchQuery', 'submit-search']);

const { isPlaceActive } = useNavItems();

const pillClass = 'h-8.5 sm:h-9 px-3 sm:px-3.5 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap transition-all flex items-center gap-1.5 sm:gap-2 flex-shrink-0 active:scale-95';
const activePill = 'bg-foreground text-background font-semibold shadow-sm';
const idlePill = 'bg-muted/70 text-muted-foreground hover:text-foreground hover:bg-muted border border-border/50';

const pillsEl = ref(null);
const pillsAtStart = ref(true);
const pillsAtEnd = ref(true);

function updatePillEdges() {
  const el = pillsEl.value;
  if (!el) return;
  pillsAtStart.value = el.scrollLeft <= 2;
  pillsAtEnd.value = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
}

const pillsMask = computed(() => {
  if (pillsAtStart.value && pillsAtEnd.value) return {};
  const left = pillsAtStart.value ? 'black 0' : 'transparent 0, black 28px';
  const right = pillsAtEnd.value ? 'black 100%' : 'black calc(100% - 36px), transparent 100%';
  const mask = `linear-gradient(to right, ${left}, ${right})`;
  return { maskImage: mask, WebkitMaskImage: mask };
});

function revealActivePill(smooth) {
  const el = pillsEl.value;
  const pill = el?.querySelector('[data-active]');
  if (!el || !pill) return updatePillEdges();
  const pillLeft = pill.offsetLeft;
  const pillRight = pillLeft + pill.offsetWidth;
  if (pillLeft < el.scrollLeft + 16 || pillRight > el.scrollLeft + el.clientWidth - 16) {
    el.scrollTo({ left: pillLeft - (el.clientWidth - pill.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
  }
  updatePillEdges();
}

watch(() => props.activeType, () => nextTick(() => revealActivePill(true)));
// Live TV's pill appears once the server has said there are channels, after mount.
watch(() => props.places.length + props.tabs.length, () => nextTick(() => revealActivePill(false)));
onMounted(() => {
  nextTick(() => revealActivePill(false));
  window.addEventListener('resize', updatePillEdges, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener('resize', updatePillEdges));
</script>
