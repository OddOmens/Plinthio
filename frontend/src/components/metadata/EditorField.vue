<template>
  <div class="min-w-0" :class="wide ? 'sm:col-span-2' : ''">
    <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-1.5 min-h-6">
      <label :for="id" class="text-xs font-medium text-foreground flex items-center gap-1.5 min-w-0 max-w-full">
        <span class="break-words min-w-0">{{ label }}</span>
        <span v-if="dirty" class="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" aria-hidden="true" :title="$t('editor.changed')" />
      </label>
      <button
        v-if="lock"
        type="button"
        class="h-6 px-1.5 -mr-1.5 ml-auto rounded-md flex items-center gap-1 text-[11px] font-medium whitespace-nowrap transition flex-shrink-0"
        :class="lock.locked ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-500/10' : 'text-muted-foreground/70 hover:text-foreground hover:bg-muted'"
        :aria-pressed="String(!!lock.locked && !lock.some)"
        :aria-label="lock.locked ? $t('editor.lock.unlock', { field: label }) : $t('editor.lock.lock', { field: label })"
        :title="lockHint"
        :disabled="disabled"
        @click="$emit('toggle-lock')"
      >
        <Lock v-if="lock.locked" class="w-3 h-3" />
        <LockOpen v-else class="w-3 h-3" />
        <span v-if="lockTag">{{ lockTag }}</span>
      </button>
    </div>
    <slot :id="id" :invalid="!!error" />
    <p v-if="error" class="text-[12px] text-destructive mt-1" role="alert">{{ error }}</p>
    <p v-else-if="hint" class="field-hint">{{ hint }}</p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue';
import { Lock, LockOpen } from '@lucide/vue';
import { t } from '../../i18n';

// A labelled field with its lock: a locked field is one scans and automatic matches leave
// alone. `lock` comes from useMetadataEditor's lockState().
const props = defineProps({
  label: { type: String, required: true },
  lock: { type: Object, default: null },
  dirty: { type: Boolean, default: false },
  error: { type: String, default: '' },
  hint: { type: String, default: '' },
  wide: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false }
});
defineEmits(['toggle-lock']);

const id = useId();

const lockTag = computed(() => {
  const lock = props.lock;
  if (!lock) return '';
  if (lock.some) return t('editor.lock.tagSome');
  if (lock.pending) return t('editor.lock.tagPending');
  if (lock.toggled) return lock.locked ? t('editor.lock.tagPending') : t('editor.lock.tagUnlocking');
  return lock.locked ? t('editor.lock.tagLocked') : '';
});

const lockHint = computed(() => {
  const lock = props.lock;
  if (!lock) return '';
  if (lock.some) return t('editor.lock.some');
  if (lock.pending) return t('editor.lock.pending');
  return lock.locked ? t('editor.lock.locked') : t('editor.lock.unlocked');
});
</script>
