<template>
  <!-- A library row's ⋮ menu. The menu is drawn over the page, outside the side bar, so the
       side bar's scrolling can't clip it. The button shows on the row's hover or focus where
       there's a pointer, and always on touch screens. -->
  <button
    ref="triggerEl"
    type="button"
    :aria-label="$t('navigation.libraries.actionsFor', { name: library.name })"
    :title="$t('navigation.libraries.actionsFor', { name: library.name })"
    aria-haspopup="menu"
    :aria-expanded="String(open)"
    :aria-controls="open ? menuId : undefined"
    @click="open ? close() : show()"
    @keydown="onTriggerKey"
    :class="[
      drawer ? 'w-10 h-10' : 'w-7 h-7',
      open ? 'bg-muted text-foreground' : '',
      open || drawer ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100',
      'flex-shrink-0 mr-0.5 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 transition'
    ]"
  >
    <MoreVertical :class="drawer ? 'w-5 h-5' : 'w-4 h-4'" aria-hidden="true" />
  </button>

  <Teleport to="body">
    <div
      v-if="open"
      :id="menuId"
      ref="menuEl"
      role="menu"
      :aria-label="library.name"
      :style="position"
      class="fixed z-[70] w-max max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-card shadow-lg shadow-black/10 py-1.5"
      @keydown="onMenuKey"
    >
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        role="menuitem"
        tabindex="-1"
        @click="choose(item)"
        :class="[
          'w-full h-10 px-3.5 flex items-center gap-3 text-sm font-medium transition focus:outline-none',
          item.danger ? 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10' : 'text-foreground hover:bg-muted/70 focus-visible:bg-muted/70'
        ]"
      >
        <component :is="item.icon" class="w-4 h-4 flex-shrink-0" :class="item.danger ? '' : 'text-muted-foreground'" aria-hidden="true" />
        <span class="whitespace-nowrap text-left">{{ item.label }}</span>
      </button>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, nextTick, onBeforeUnmount, useId } from 'vue';
import { MoreVertical, Pencil, Pin, PinOff, Trash2 } from '@lucide/vue';
import { t } from '../../i18n';

const props = defineProps({
  library: { type: Object, required: true },
  drawer: { type: Boolean, default: false }
});
const emit = defineEmits(['rename', 'toggle-home', 'delete']);

const menuId = useId();
const open = ref(false);
const triggerEl = ref(null);
const menuEl = ref(null);
// Hidden until measured, so it never shows in the wrong place for a frame.
const position = ref({ visibility: 'hidden', top: '0px', left: '0px' });

const items = computed(() => [
  { id: 'rename', icon: Pencil, label: t('navigation.libraries.rename') },
  props.library.pinnedHome
    ? { id: 'home', icon: PinOff, label: t('navigation.libraries.removeFromHome') }
    : { id: 'home', icon: Pin, label: t('navigation.libraries.showOnHome') },
  { id: 'delete', icon: Trash2, label: t('navigation.libraries.delete'), danger: true }
]);

function place() {
  const trigger = triggerEl.value;
  const menu = menuEl.value;
  if (!trigger || !menu) return;
  const r = trigger.getBoundingClientRect();
  // Below the whole row, not just the button: a long name wraps onto lines the menu would cover.
  const row = (trigger.closest('li') || trigger).getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
  let top = row.bottom + 4;
  if (top + height > window.innerHeight - 8) top = Math.max(8, row.top - height - 4);
  position.value = { top: `${top}px`, left: `${left}px` };
}

function onOutside(event) {
  if (menuEl.value?.contains(event.target) || triggerEl.value?.contains(event.target)) return;
  close();
}
// Scrolling or resizing would leave it beside the wrong row.
const onMove = () => close();

function listen(on) {
  const method = on ? 'addEventListener' : 'removeEventListener';
  document[method]('pointerdown', onOutside, true);
  window[method]('resize', onMove);
  window[method]('scroll', onMove, true);
}

function show(focusLast = false) {
  if (open.value) return;
  position.value = { visibility: 'hidden', top: '0px', left: '0px' };
  open.value = true;
  nextTick(async () => {
    // A quick second click or Escape may have closed it already.
    if (!open.value) return;
    place();
    listen(true);
    // An item can't take focus until the menu is shown in its place.
    await nextTick();
    if (open.value) focusItem(focusLast ? -1 : 0);
  });
}

function close({ refocus = false } = {}) {
  if (!open.value) return;
  open.value = false;
  listen(false);
  if (refocus) triggerEl.value?.focus();
}

function choose(item) {
  // Back on the button first, so a dialog that's cancelled returns focus there.
  close({ refocus: true });
  if (item.id === 'rename') emit('rename');
  else if (item.id === 'home') emit('toggle-home');
  else emit('delete');
}

function menuItems() {
  return menuEl.value ? [...menuEl.value.querySelectorAll('[role="menuitem"]')] : [];
}
function focusItem(index) {
  const all = menuItems();
  if (all.length) all[(index + all.length) % all.length].focus();
}

function onTriggerKey(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    show(e.key === 'ArrowUp');
  }
}

// The menu pattern: arrows move, Escape closes back to the button, Tab closes and moves on.
function onMenuKey(e) {
  const index = menuItems().indexOf(document.activeElement);
  switch (e.key) {
    case 'Escape':
      // Only the menu closes, not the phone drawer it was opened from.
      e.stopPropagation();
      close({ refocus: true });
      break;
    case 'Tab':
      close({ refocus: true });
      break;
    case 'ArrowDown':
      focusItem(index + 1);
      break;
    case 'ArrowUp':
      focusItem(index < 0 ? -1 : index - 1);
      break;
    case 'Home':
      focusItem(0);
      break;
    case 'End':
      focusItem(-1);
      break;
    default:
      return;
  }
  e.preventDefault();
}

onBeforeUnmount(() => listen(false));
</script>
