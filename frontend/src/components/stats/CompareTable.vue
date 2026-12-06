<template>
  <!-- One row per account: hours watched / listened / read, pages and finishes. Admin passes
     selectable to pick a person; `me` highlights the viewer's own row. -->
  <div class="overflow-x-auto">
    <table class="w-full text-sm">
      <thead>
        <tr class="text-xs text-muted-foreground text-left">
          <th scope="col" class="font-medium px-4 py-2">{{ $t('recap.admin.person') }}</th>
          <th v-for="cat in CATEGORIES" :key="cat" scope="col" class="font-medium px-3 py-2 text-right whitespace-nowrap">
            <span class="inline-flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-sm" :style="{ background: categoryColor(cat) }" aria-hidden="true" />
              {{ $t(`recap.categories.${cat}`) }}
            </span>
          </th>
          <th scope="col" class="font-medium px-3 py-2 text-right">{{ $t('recap.tiles.pages') }}</th>
          <th scope="col" class="font-medium px-4 py-2 text-right">{{ $t('recap.tiles.finished') }}</th>
          <th v-if="showSharing" scope="col" class="font-medium px-4 py-2 text-center">{{ $t('recap.admin.sharing') }}</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-border border-t border-border">
        <tr
          v-for="row in rows"
          :key="row.userId"
          :class="[
            row.userId === me || row.userId === selected ? 'bg-muted/50' : '',
            selectable ? 'cursor-pointer hover:bg-muted/40' : ''
          ]"
          :tabindex="selectable ? 0 : undefined"
          @click="selectable && $emit('select', row.userId)"
          @keydown.enter="selectable && $emit('select', row.userId)"
        >
          <th scope="row" class="px-4 py-2.5 text-left font-medium text-foreground whitespace-nowrap">{{ row.username }}</th>
          <td class="px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap">{{ hoursText(row.watchSeconds) }}</td>
          <td class="px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap">{{ hoursText(row.listenSeconds) }}</td>
          <td class="px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap">{{ hoursText(row.readSeconds) }}</td>
          <td class="px-3 py-2.5 text-right font-mono text-xs">{{ n(row.pages) }}</td>
          <td class="px-4 py-2.5 text-right font-mono text-xs">{{ n(row.finishes) }}</td>
          <td v-if="showSharing" class="px-4 py-2.5 text-center">
            <Check v-if="row.sharing" class="w-3.5 h-3.5 inline text-muted-foreground" :aria-label="$t('recap.admin.sharing')" />
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { Check } from '@lucide/vue';
import { n } from '../../i18n';
import { CATEGORIES, categoryColor, hoursText } from '../../utils/recap';

defineProps({
  rows: { type: Array, default: () => [] },
  me: { type: String, default: null },
  selected: { type: String, default: null },
  selectable: { type: Boolean, default: false },
  showSharing: { type: Boolean, default: false }
});
defineEmits(['select']);
</script>
