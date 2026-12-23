<template>
  <MetadataEditor
    v-if="isOpen && (item || applyToIds.length)"
    :key="openKey"
    :item="item"
    :apply-to-ids="applyToIds"
    @close="$emit('close')"
    @applied="$emit('applied', $event)"
  />
</template>

<script setup>
import { computed } from 'vue';
import MetadataEditor from './metadata/MetadataEditor.vue';

// The metadata editor as hosts open it: `isOpen`, the title (`item`), and for a series or a
// bulk edit every title it changes (`applyToIds`). The editor mounts on each opening, so it
// always starts from freshly loaded values, even when a host mounts this already open.
// Emits `close`, and `applied` after each save with { mode, item?, ids, series? }; the
// editor stays open showing "Saved" until it's closed.
const props = defineProps({
  isOpen: { type: Boolean, default: false },
  item: { type: Object, default: null },
  applyToIds: { type: Array, default: () => [] }
});
defineEmits(['close', 'applied']);
// The editor renders into <body>, so there's no element here for stray listeners to land on.
defineOptions({ inheritAttrs: false });

const openKey = computed(() => `${props.item?.id || ''}|${props.item?.series || ''}|${props.applyToIds.join(',')}`);
</script>
