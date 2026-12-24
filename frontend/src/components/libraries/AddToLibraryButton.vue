<template>
  <!-- Keeps a title the server doesn't have (a film missing from a collection, say) in one of
       your libraries, so you can keep track of it without owning it. -->
  <button
    type="button"
    @click.prevent.stop="open = true"
    class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold transition"
    :class="compact ? 'h-7 px-2' : 'h-8 px-3'"
    :title="heldIn.length ? $t('lists.addButton.inNamed', { list: heldIn.join(', ') }) : $t('lists.addButton.title')"
  >
    <BookmarkCheck v-if="heldIn.length" class="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
    <BookmarkPlus v-else class="w-3.5 h-3.5" aria-hidden="true" />
    {{ heldIn.length ? $t('lists.inList') : $t('lists.addButton.list') }}
  </button>
  <AddToLibraryDialog v-if="open" :external="payload" @close="open = false" @changed="heldIn = $event" />
</template>

<script setup>
import { ref } from 'vue';
import { BookmarkPlus, BookmarkCheck } from '@lucide/vue';
import AddToLibraryDialog from './AddToLibraryDialog.vue';

// `payload`: what POST /collections/:id/external takes (see utils/externalTitle.js).
defineProps({
  payload: { type: Object, required: true },
  compact: { type: Boolean, default: false }
});

const open = ref(false);
const heldIn = ref([]);
</script>
