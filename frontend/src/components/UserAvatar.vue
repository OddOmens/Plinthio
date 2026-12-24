<template>
  <!-- The account's picture, or the first letters of its name when it has none or the picture
       won't load. Size comes from the parent's class. -->
  <img
    v-if="user?.avatar && !failed"
    :src="user.avatar"
    alt=""
    class="rounded-full object-cover ring-1 ring-border flex-shrink-0"
    @error="failed = true"
  />
  <span
    v-else
    aria-hidden="true"
    class="rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-bold uppercase ring-1 ring-border/40 select-none flex-shrink-0"
  >{{ initials }}</span>
</template>

<script setup>
import { ref, computed, watch } from 'vue';

const props = defineProps({
  user: { type: Object, default: null }
});

const failed = ref(false);
watch(() => props.user?.avatar, () => { failed.value = false; });

const initials = computed(() => (props.user?.username || '?').slice(0, 2));
</script>
