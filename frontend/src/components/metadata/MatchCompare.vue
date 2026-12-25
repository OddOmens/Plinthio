<template>
  <div class="rounded-lg border border-border bg-background/60 p-3 flex flex-col gap-3">
    <p class="text-xs font-medium text-foreground">{{ $t('editor.identify.compareTitle', { source }) }}</p>

    <p v-if="!rows.length && !poster" class="text-xs text-muted-foreground">{{ $t('editor.identify.nothingNew') }}</p>

    <div v-else class="overflow-x-auto -mx-1 px-1">
      <table class="w-full text-xs border-separate border-spacing-y-1">
        <thead>
          <tr class="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <th class="font-medium pb-1 pr-2 w-8"><span class="sr-only">{{ $t('editor.identify.use') }}</span></th>
            <th class="font-medium pb-1 pr-3">{{ $t('editor.identify.field') }}</th>
            <th class="font-medium pb-1 pr-3">{{ $t('editor.identify.current') }}</th>
            <th class="font-medium pb-1">{{ source }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.name" class="align-top">
            <td class="pr-2 pt-0.5">
              <input
                :id="`${uid}-${row.name}`"
                v-model="selected[row.name]"
                type="checkbox"
                class="h-4 w-4 rounded border-border text-primary focus:ring-primary"
              />
            </td>
            <td class="pr-3 pt-0.5 whitespace-nowrap">
              <label :for="`${uid}-${row.name}`" class="font-medium text-foreground cursor-pointer">{{ row.label }}</label>
              <span v-if="row.locked" class="ml-1 inline-flex items-center gap-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                <Lock class="w-3 h-3" />{{ $t('editor.lock.tagLocked') }}
              </span>
            </td>
            <td class="pr-3 pt-0.5 text-muted-foreground min-w-[8rem]">
              <span :class="selected[row.name] ? 'line-through decoration-muted-foreground/50' : ''" class="line-clamp-3 break-words">{{ row.mixed ? $t('editor.mixedShort') : row.current ?? $t('editor.identify.empty') }}</span>
            </td>
            <td class="pt-0.5 text-foreground min-w-[8rem]">
              <span class="line-clamp-3 break-words">{{ row.incoming }}</span>
            </td>
          </tr>
          <tr v-if="poster" class="align-top">
            <td class="pr-2 pt-0.5">
              <input :id="`${uid}-cover`" v-model="selected.cover" type="checkbox" class="h-4 w-4 rounded border-border text-primary focus:ring-primary" />
            </td>
            <td class="pr-3 pt-0.5 whitespace-nowrap">
              <label :for="`${uid}-cover`" class="font-medium text-foreground cursor-pointer">{{ $t('editor.identify.poster') }}</label>
              <span v-if="poster.locked" class="ml-1 inline-flex items-center gap-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                <Lock class="w-3 h-3" />{{ $t('editor.lock.tagLocked') }}
              </span>
            </td>
            <td class="pr-3 pt-0.5">
              <img v-if="poster.current" :src="poster.current" alt="" class="w-10 h-14 rounded object-cover bg-muted border border-border/60" />
              <span v-else class="text-muted-foreground">{{ $t('editor.identify.empty') }}</span>
            </td>
            <td class="pt-0.5">
              <img :src="poster.incoming" alt="" referrerpolicy="no-referrer" class="w-10 h-14 rounded object-cover bg-muted border border-border/60" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <label v-if="episodes" class="flex items-start gap-2 text-xs text-foreground cursor-pointer">
      <input v-model="selected.syncEpisodes" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary" />
      <span>{{ $t('editor.identify.syncEpisodes') }}</span>
    </label>

    <div class="flex flex-wrap justify-end gap-2">
      <button type="button" class="btn btn-ghost" @click="$emit('cancel')">{{ $t('common.cancel') }}</button>
      <button type="button" class="btn btn-primary" :disabled="!anySelected" @click="$emit('apply')">{{ $t('editor.identify.useSelected') }}</button>
    </div>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue';
import { Lock } from '@lucide/vue';

// Current values beside a provider result's, one checkbox each, for "Use this match".
// `selected` is the parent's { field: true|false, cover, syncEpisodes }.
const props = defineProps({
  rows: { type: Array, default: () => [] },
  poster: { type: Object, default: null },
  selected: { type: Object, required: true },
  source: { type: String, default: '' },
  episodes: { type: Boolean, default: false }
});
defineEmits(['apply', 'cancel']);

const uid = useId();
const anySelected = computed(() => props.rows.some((row) => props.selected[row.name]) || (props.poster && props.selected.cover)
  || (props.episodes && props.selected.syncEpisodes));
</script>
