<template>
  <div class="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true" :aria-label="title">
    <div
      v-click-outside="() => emit('close')"
      :class="['bg-card border border-border rounded-xl shadow-2xl w-full overflow-hidden flex flex-col my-auto max-h-[calc(100dvh-2rem)]', wide ? 'max-w-2xl' : 'max-w-md']"
    >
      <div class="px-5 py-4 border-b border-border flex items-center justify-between gap-2">
        <div class="min-w-0">
          <h3 class="text-sm font-semibold text-foreground truncate">{{ title }}</h3>
          <p v-if="subtitle" class="text-xs text-muted-foreground truncate mt-0.5">{{ subtitle }}</p>
        </div>
        <button type="button" :aria-label="$t('common.close')" @click="emit('close')"
          class="p-2.5 -m-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition">
          <X class="w-4 h-4" />
        </button>
      </div>
      <div class="p-5 flex flex-col gap-4 overflow-y-auto">
        <slot />
      </div>
      <div v-if="$slots.footer" class="px-5 py-3 border-t border-border flex flex-wrap items-center justify-end gap-2">
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { X } from '@lucide/vue';

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  wide: { type: Boolean, default: false }
});
const emit = defineEmits(['close']);
</script>
