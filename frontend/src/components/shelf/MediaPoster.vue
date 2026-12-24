<template>
  <!-- Size, shape and border come from the caller; the default slot holds the badges. -->
  <div class="relative overflow-hidden bg-muted/40">
    <div v-if="!loaded" class="absolute inset-0 bg-muted/60 animate-pulse" />
    <!-- Decorative: the card shows the title beside the cover. -->
    <img
      :src="failed || !src ? fallback : src"
      alt=""
      loading="lazy"
      decoding="async"
      class="w-full h-full object-cover transition-opacity duration-300"
      :class="loaded ? 'opacity-100' : 'opacity-0'"
      @load="loaded = true"
      @error="onError"
    />
    <slot />
    <div v-if="progress > 0" class="absolute bottom-0 inset-x-0 h-1.5 bg-background/70">
      <div
        class="h-full transition-all duration-300"
        :class="done ? 'bg-emerald-500' : 'bg-primary'"
        :style="{ width: `${Math.min(progress, 100)}%` }"
      />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { placeholderCover } from '../../utils/placeholder';

const props = defineProps({
  src: { type: String, default: '' },
  // Shown on the stand-in cover when there's no art or it fails to load.
  name: { type: String, default: '' },
  progress: { type: Number, default: 0 },
  done: { type: Boolean, default: false }
});

const loaded = ref(false);
const failed = ref(false);
const fallback = computed(() => placeholderCover(props.name?.charAt(0)));

watch(() => props.src, () => {
  loaded.value = false;
  failed.value = false;
});

// A missing or broken cover gets the stand-in rather than the browser's broken-image icon;
// if even that fails, stop the shimmer.
function onError() {
  if (failed.value) loaded.value = true;
  else failed.value = true;
}
</script>
