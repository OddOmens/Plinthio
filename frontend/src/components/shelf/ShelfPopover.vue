<template>
  <!-- A panel under its button on a computer, a sheet from the bottom on a phone (a panel
       there would run off the screen). The outside-click check skips phones, whose sheet is
       teleported out of this box and closes from its own backdrop. -->
  <div class="relative" v-click-outside="() => { if (!isPhone) close(); }" @keydown.esc="onEscape">
    <button
      ref="buttonEl"
      type="button"
      :class="buttonClass"
      :aria-label="buttonLabel || undefined"
      :title="buttonLabel || undefined"
      aria-haspopup="dialog"
      :aria-expanded="String(open)"
      @click="open = !open"
    >
      <slot name="button" />
    </button>

    <Teleport to="body" :disabled="!isPhone">
      <Transition :name="isPhone ? 'sheet' : ''" :duration="isPhone ? 260 : 0">
        <div
          v-if="open"
          :class="isPhone ? 'fixed inset-0 z-[60] bg-black/50 flex items-end' : 'contents'"
          @click.self="close"
          @keydown.esc="onEscape"
        >
          <div
            ref="panelEl"
            role="dialog"
            :aria-label="label"
            tabindex="-1"
            :class="isPhone
              ? 'sheet-panel w-full max-h-[85vh] overflow-y-auto rounded-t-2xl border-t border-border bg-card shadow-2xl px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm text-foreground focus:outline-none'
              : ['absolute top-full mt-2 z-40 bg-popover border border-border rounded-xl shadow-2xl p-3 text-xs text-foreground focus:outline-none', align === 'left' ? 'left-0' : 'right-0', panelClass]"
          >
            <template v-if="isPhone">
              <div class="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
              <p class="pb-2 mb-3 text-sm font-semibold border-b border-border/60">{{ label }}</p>
            </template>
            <slot :close="close" />
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, watch, nextTick } from 'vue';
import { useIsPhone } from '../../composables/useIsPhone';
import { vClickOutside } from '../../utils/clickOutside';

defineProps({
  label: { type: String, required: true },
  // For an icon-only button, its accessible name.
  buttonLabel: { type: String, default: '' },
  buttonClass: { type: [String, Array, Object], default: '' },
  align: { type: String, default: 'right' },
  panelClass: { type: String, default: 'w-72' }
});

const isPhone = useIsPhone();
const open = ref(false);
const buttonEl = ref(null);
const panelEl = ref(null);

// Focus moves into the panel so the keyboard lands on its first control. On a phone the
// sheet itself takes it, so nothing pops up a picker unasked.
watch(open, (isOpen) => {
  if (!isOpen) return;
  nextTick(() => {
    const panel = panelEl.value;
    if (!panel) return;
    const first = isPhone.value ? null : panel.querySelector('select, input, button');
    (first || panel).focus();
  });
});

function close() {
  open.value = false;
}

function onEscape() {
  if (!open.value) return;
  close();
  buttonEl.value?.focus();
}
</script>
