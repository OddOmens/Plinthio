<template>
  <div class="relative">
    <div
      class="w-full min-h-9 bg-background border border-border rounded-lg px-1.5 py-1 flex flex-wrap items-center gap-1.5 transition focus-within:ring-2 focus-within:ring-ring/40 focus-within:border-ring"
      :class="disabled ? 'opacity-50 pointer-events-none' : 'cursor-text'"
      @click="inputEl?.focus()"
    >
      <span
        v-for="(chip, index) in modelValue"
        :key="`${chip}-${index}`"
        class="inline-flex items-center gap-1 h-6 max-w-full pl-2 pr-0.5 rounded-md bg-muted text-foreground text-xs"
      >
        <span class="truncate">{{ chip }}</span>
        <button
          type="button"
          class="w-5 h-5 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-background/80 flex-shrink-0"
          :aria-label="$t('editor.tags.remove', { name: chip })"
          :disabled="disabled"
          @click.stop="remove(index)"
        >
          <X class="w-3 h-3" />
        </button>
      </span>
      <input
        :id="id"
        ref="inputEl"
        v-model="text"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="String(showList)"
        :aria-controls="listId"
        :aria-activedescendant="showList && active >= 0 ? `${listId}-${active}` : undefined"
        :placeholder="modelValue.length ? '' : placeholder"
        :disabled="disabled"
        autocomplete="off"
        class="flex-1 min-w-[7rem] h-7 bg-transparent px-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
        @keydown="onKeydown"
        @input="open = true; active = -1"
        @focus="open = true"
        @blur="onBlur"
        @paste="onPaste"
      />
    </div>
    <ul
      v-if="showList"
      :id="listId"
      role="listbox"
      class="absolute z-10 left-0 right-0 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-card shadow-xl py-1"
    >
      <li
        v-for="(suggestion, index) in matches"
        :id="`${listId}-${index}`"
        :key="suggestion"
        role="option"
        :aria-selected="String(index === active)"
        class="px-3 h-8 flex items-center text-xs cursor-pointer"
        :class="index === active ? 'bg-muted text-foreground' : 'text-foreground hover:bg-muted/70'"
        @mousedown.prevent="add(suggestion)"
      >
        {{ suggestion }}
      </li>
    </ul>
  </div>
</template>

<script setup>
import { ref, computed, useId } from 'vue';
import { X } from '@lucide/vue';

// A list edited as chips: Enter or a comma adds what's typed, Backspace on an empty box
// removes the last one, and `suggestions` complete what's being typed.
const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  suggestions: { type: Array, default: () => [] },
  placeholder: { type: String, default: '' },
  id: { type: String, default: undefined },
  disabled: { type: Boolean, default: false }
});
const emit = defineEmits(['update:modelValue']);

const listId = useId();
const inputEl = ref(null);
const text = ref('');
const open = ref(false);
const active = ref(-1);

const chosen = computed(() => new Set(props.modelValue.map((chip) => chip.toLowerCase())));
const matches = computed(() => {
  const needle = text.value.trim().toLowerCase();
  if (!needle) return [];
  return props.suggestions
    .filter((s) => !chosen.value.has(s.toLowerCase()) && s.toLowerCase().includes(needle))
    .sort((a, b) => Number(!a.toLowerCase().startsWith(needle)) - Number(!b.toLowerCase().startsWith(needle)))
    .slice(0, 8);
});
const showList = computed(() => open.value && matches.value.length > 0);

function add(value) {
  const parts = String(value).split(',').map((part) => part.trim()).filter(Boolean);
  const next = [...props.modelValue];
  const seen = new Set(next.map((chip) => chip.toLowerCase()));
  for (const part of parts) {
    if (seen.has(part.toLowerCase())) continue;
    seen.add(part.toLowerCase());
    next.push(part);
  }
  text.value = '';
  active.value = -1;
  if (next.length !== props.modelValue.length) emit('update:modelValue', next);
}

function remove(index) {
  emit('update:modelValue', props.modelValue.filter((_, i) => i !== index));
}

function onKeydown(event) {
  if (event.key === 'ArrowDown' && matches.value.length) {
    event.preventDefault();
    open.value = true;
    active.value = (active.value + 1) % matches.value.length;
  } else if (event.key === 'ArrowUp' && matches.value.length) {
    event.preventDefault();
    active.value = active.value <= 0 ? matches.value.length - 1 : active.value - 1;
  } else if (event.key === 'Enter' || event.key === ',') {
    const pick = showList.value && active.value >= 0 ? matches.value[active.value] : text.value;
    if (pick.trim()) {
      event.preventDefault();
      add(pick);
    } else if (event.key === ',') {
      event.preventDefault();
    }
  } else if (event.key === 'Backspace' && !text.value && props.modelValue.length) {
    remove(props.modelValue.length - 1);
  } else if (event.key === 'Escape' && showList.value) {
    // Closes the list, not the editor around it.
    event.stopPropagation();
    open.value = false;
  }
}

function onBlur() {
  open.value = false;
  if (text.value.trim()) add(text.value);
}

function onPaste(event) {
  const pasted = event.clipboardData?.getData('text') || '';
  if (!pasted.includes(',')) return;
  event.preventDefault();
  add(`${text.value},${pasted}`);
}
</script>
