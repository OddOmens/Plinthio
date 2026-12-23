<template>
  <!-- One group's cards in the grouped shelf views (Creator, Disk Folders, Custom Folders):
       a series card per series, a title card per standalone title — never loose volumes. -->
  <div :class="cardGridClass(variant)">
    <template v-for="entry in entries" :key="entry.key">
      <SeriesCard
        v-if="entry.kind === 'series'"
        class="h-full"
        :series="entry"
        :removable="inCustomFolder"
        :variant="variant"
        :show-type="showType"
        @select="$emit('open-series', entry)"
        @remove="$emit('remove-from-folder', entry.volumes)"
        @hidden="$emit('refresh')"
      />
      <BookCard
        v-else
        class="h-full"
        :item="entry.item"
        :inCustomFolder="inCustomFolder"
        :variant="variant"
        :show-type="showType"
        @select="$emit('select', entry.item)"
        @refresh="$emit('refresh')"
        @add-to-folder="$emit('add-to-folder', $event)"
        @remove-from-folder="$emit('remove-from-folder', [entry.item])"
        @open-bookmarks="$emit('open-bookmarks', $event)"
        @edit-metadata="$emit('edit-metadata', $event)"
      />
    </template>
  </div>
</template>

<script setup>
import SeriesCard from './SeriesCard.vue';
import BookCard from './BookCard.vue';
import { cardGridClass } from '../composables/useShelfCardStyle';

defineProps({
  entries: { type: Array, required: true },
  inCustomFolder: { type: Boolean, default: false },
  variant: { type: String, default: 'detailed' },
  showType: { type: Boolean, default: true }
});

// remove-from-folder always carries an array of items: a whole series' titles, or one title.
defineEmits(['open-series', 'select', 'refresh', 'add-to-folder', 'remove-from-folder', 'open-bookmarks', 'edit-metadata']);
</script>
