<template>
  <!-- "Find a setting": a box over the section list, and the matches in its place while
       something is typed. Focus stays in the box; the arrow keys move through the matches
       and Enter opens one. / or Ctrl/⌘ K jumps here from anywhere on the page. -->
  <div class="flex flex-col gap-2 min-h-0">
    <div class="relative flex-shrink-0">
      <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
      <input
        ref="input"
        :value="modelValue"
        type="text"
        role="combobox"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="go"
        aria-autocomplete="list"
        :aria-expanded="String(searching && results.length > 0)"
        :aria-controls="searching && results.length ? listId : undefined"
        :aria-activedescendant="searching && results.length ? optionId(active) : undefined"
        :aria-label="$t('find.label')"
        :placeholder="$t('find.label')"
        :title="$t('find.shortcut')"
        class="field h-10 md:h-9 pl-9 pr-10"
        @input="$emit('update:modelValue', $event.target.value)"
        @keydown="onKeydown"
      />
      <button
        v-if="modelValue"
        type="button"
        :aria-label="$t('find.clear')"
        :title="$t('find.clear')"
        class="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition"
        @click="clear"
      >
        <X class="w-3.5 h-3.5" />
      </button>
      <kbd
        v-else
        aria-hidden="true"
        class="hidden md:flex absolute right-2 top-1/2 -translate-y-1/2 h-5 min-w-5 px-1 items-center justify-center rounded border border-border bg-muted text-[10px] text-muted-foreground pointer-events-none"
      >/</kbd>
    </div>

    <p class="sr-only" role="status">{{ searching ? $t('find.results', { count: results.length }) : '' }}</p>

    <ul
      v-if="searching && results.length"
      :id="listId"
      role="listbox"
      :aria-label="$t('find.label')"
      class="min-h-0 overflow-y-auto bg-card border border-border rounded-xl divide-y divide-border md:divide-y-0 md:p-1"
    >
      <li
        v-for="(entry, index) in results"
        :id="optionId(index)"
        :key="entry.key"
        role="option"
        :aria-selected="String(index === active)"
        :class="[
          'flex items-start gap-3 px-3.5 py-2.5 md:px-2.5 md:py-2 md:rounded-lg cursor-pointer select-none transition',
          index === active ? 'bg-muted' : 'hover:bg-muted/50'
        ]"
        @mousemove="active = index"
        @click="pick(entry)"
      >
        <span class="w-8 h-8 md:w-6 md:h-6 rounded-lg md:rounded-md bg-muted flex items-center justify-center flex-shrink-0 md:mt-px" :class="index === active ? 'md:bg-background' : ''">
          <component :is="entry.icon" class="w-4 h-4 md:w-3.5 md:h-3.5 text-muted-foreground" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-sm md:text-xs md:leading-snug font-medium text-foreground break-words">{{ entry.title }}</span>
          <span class="flex flex-wrap items-center gap-x-1 text-[12px] md:text-[11px] md:leading-snug text-muted-foreground min-w-0">
            <template v-for="(part, i) in entry.crumb" :key="i">
              <ChevronRight v-if="i" class="w-3 h-3 flex-shrink-0" />
              <span :class="['min-w-0 break-words', entry.elsewhere && i === 0 ? 'text-primary font-medium whitespace-nowrap' : '']">{{ part }}</span>
            </template>
          </span>
        </span>
        <ArrowUpRight v-if="entry.elsewhere" class="w-3.5 h-3.5 mt-0.5 text-muted-foreground flex-shrink-0" />
      </li>
    </ul>

    <div v-else-if="searching" class="bg-card border border-border rounded-xl md:bg-transparent md:border-0 px-4 py-6 md:px-2.5 md:py-3 text-center md:text-left flex flex-col items-center md:items-start gap-1.5">
      <SearchX class="w-5 h-5 text-muted-foreground/70" />
      <p class="text-xs font-medium text-foreground break-words max-w-full">{{ $t('find.empty', { query: modelValue.trim() }) }}</p>
      <p class="text-[12px] text-muted-foreground leading-relaxed">{{ $t('find.emptyHint') }}</p>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, useId, onMounted, onUnmounted } from 'vue';
import { Search, SearchX, X, ChevronRight, ArrowUpRight } from '@lucide/vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  // Entries from useSettingsSearch(), best first.
  results: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:modelValue', 'pick']);

const input = ref(null);
const active = ref(0);
const listId = useId();
const optionId = (index) => `${listId}-${index}`;
const searching = computed(() => props.modelValue.trim().length > 0);

watch(() => props.results, () => { active.value = 0; });

function move(step) {
  const count = props.results.length;
  if (!count) return;
  active.value = (active.value + step + count) % count;
  nextTick(() => document.getElementById(optionId(active.value))?.scrollIntoView({ block: 'nearest' }));
}

function pick(entry) {
  input.value?.blur();
  emit('pick', entry);
}

function clear() {
  emit('update:modelValue', '');
  input.value?.focus();
}

function onKeydown(event) {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    move(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    move(-1);
  } else if (event.key === 'Enter') {
    const entry = props.results[active.value];
    if (searching.value && entry) {
      event.preventDefault();
      pick(entry);
    }
  } else if (event.key === 'Escape') {
    if (props.modelValue) {
      event.preventDefault();
      event.stopPropagation();
      emit('update:modelValue', '');
    } else {
      input.value?.blur();
    }
  }
}

function isTyping(target) {
  return target instanceof HTMLElement
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

// Not while a dialog is over the page, and not when the box isn't on screen (a phone with a
// section open).
function onShortcut(event) {
  const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target);
  const commandK = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k';
  if (!slash && !commandK) return;
  if (!input.value || input.value.offsetParent === null || document.querySelector('[aria-modal="true"]')) return;
  event.preventDefault();
  input.value.focus();
  input.value.select();
}

onMounted(() => window.addEventListener('keydown', onShortcut));
onUnmounted(() => window.removeEventListener('keydown', onShortcut));

defineExpose({ focus: () => input.value?.focus() });
</script>
