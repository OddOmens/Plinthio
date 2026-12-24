<template>
  <!-- A row of choice tiles (accent and surface colours, layouts, page widths, pause screens),
       used by both Admin → Appearance and Settings → Appearance so they look the same. -->
  <!-- Columns come from the room the tiles actually have, not the window: the Text size
       setting grows the sidebars too, so a window-width breakpoint would still squeeze four
       tiles into a row that only has room for two. -->
  <div role="radiogroup" :aria-label="label" :class="size === 'fit' ? 'flex flex-wrap gap-2.5' : 'grid gap-2.5'" :style="gridStyle">
    <button
      v-for="opt in options"
      :key="opt.id"
      type="button"
      role="radio"
      :aria-checked="modelValue === opt.id"
      :disabled="disabled"
      @click="choose(opt.id)"
      @pointerenter="$emit('hover', opt.id)"
      @pointerleave="$emit('hover', undefined)"
      :class="[
        'rounded-xl border transition text-left',
        swatches ? 'p-3 flex flex-col items-center gap-2 text-center' : (size === 'short' || size === 'fit' ? 'px-3 py-3 flex items-start gap-2.5' : 'p-3.5 flex items-start gap-3'),
        modelValue === opt.id ? 'border-primary ring-2 ring-primary/20 bg-muted/40' : 'border-border hover:bg-muted/20',
        disabled ? 'opacity-50 cursor-not-allowed' : 'active:scale-95'
      ]"
    >
      <!-- A surface theme: its dark and light versions side by side, the one in use wider. -->
      <span
        v-if="opt.surface"
        aria-hidden="true"
        class="flex rounded-lg overflow-hidden border border-border shadow-sm flex-shrink-0"
        :class="swatches ? 'w-12 h-8' : 'w-14 h-10'"
      >
        <span
          v-for="half in ['dark', 'light']"
          :key="half"
          class="h-full basis-0 flex flex-col justify-center gap-1 px-1.5 transition-[flex-grow]"
          :class="opt.surface.showing === half ? 'grow-[3]' : 'grow-[2]'"
          :style="{ background: opt.surface[half][0] }"
        >
          <span class="h-2 w-full rounded-sm" :style="{ background: opt.surface[half][2] }"></span>
          <span class="h-1 w-2/3 rounded-full" :style="{ background: opt.surface[half][3] }"></span>
        </span>
      </span>

      <span v-else-if="swatches" class="w-6 h-6 rounded-full border border-black/10 shadow-sm" :class="opt.swatch"></span>

      <div v-else-if="opt.diagram" class="w-11 h-9 rounded-md border border-border/70 bg-background flex p-1 flex-shrink-0" :class="opt.diagram === 'sidebar' ? 'gap-0.5' : 'flex-col gap-0.5'">
        <template v-if="opt.diagram === 'sidebar'">
          <div class="w-2.5 h-full rounded-sm bg-muted-foreground/40"></div>
          <div class="flex-1 rounded-sm bg-muted-foreground/15"></div>
        </template>
        <template v-else>
          <div class="h-1.5 w-full rounded-sm bg-muted-foreground/40"></div>
          <div class="flex-1 rounded-sm bg-muted-foreground/15"></div>
        </template>
      </div>

      <component v-else-if="opt.icon" :is="opt.icon" class="w-5 h-5 mt-0.5 text-muted-foreground flex-shrink-0" />

      <!-- Text sample ("Aa") at the size the option stands for. -->
      <span v-else-if="opt.sample" aria-hidden="true" class="w-7 h-5 flex items-center justify-center font-semibold text-muted-foreground flex-shrink-0 leading-none" :class="opt.sample" :style="opt.fontFamily ? { fontFamily: opt.fontFamily } : null">Aa</span>

      <div class="min-w-0" :class="swatches ? 'w-full' : ''">
        <span class="text-xs text-foreground block" :class="[swatches ? '' : 'font-semibold', size === 'fit' ? 'whitespace-nowrap' : 'break-words']">{{ opt.label }}</span>
        <span v-if="opt.desc && !swatches" class="text-[12px] text-muted-foreground">{{ opt.desc }}</span>
      </div>
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue';

// Narrowest a tile may get before the row drops a column, in rem so it grows with the text.
const TILE_MIN = { swatch: 6.75, short: 6, wide: 12 };

const props = defineProps({
  // [{ id, label, desc?, swatch?, surface?, diagram?, icon?, sample?, fontFamily? }]
  // surface: { dark: [background, card, raised, text], light: [...], showing: 'dark' | 'light' }
  options: { type: Array, required: true },
  modelValue: { type: String, default: null },
  label: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  // Colour dots in a compact grid, rather than tiles with a description.
  swatches: { type: Boolean, default: false },
  // swatch: colour dots; short: one or two words (languages, text sizes); wide: tiles with a
  // description underneath; fit: each tile as wide as its name, for names that mustn't break
  // inside a word, such as apps'.
  size: { type: String, default: 'wide' }
});
const gridStyle = computed(() => (props.size === 'fit' ? null : {
  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${TILE_MIN[props.size] || TILE_MIN.wide}rem), 1fr))`
}));
const emit = defineEmits(['update:modelValue', 'hover']);

function choose(id) {
  if (props.disabled || id === props.modelValue) return;
  emit('update:modelValue', id);
}
</script>
