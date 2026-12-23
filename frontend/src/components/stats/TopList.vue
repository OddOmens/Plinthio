<template>
  <!-- A ranked list: cover, name, and how much (hours, or pages for reading). -->
  <div>
    <h4 v-if="title" class="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{{ title }}</h4>
    <ol class="space-y-2">
      <li v-for="(entry, i) in entries" :key="entry.key" class="flex items-center gap-3 min-w-0">
        <span class="w-4 text-xs font-mono text-muted-foreground text-right flex-shrink-0">{{ i + 1 }}</span>
        <img
          v-if="covers && entry.itemId"
          :src="coverUrl(reportCover(entry), { width: 80 })"
          alt=""
          loading="lazy"
          class="w-8 h-11 rounded object-cover bg-muted flex-shrink-0"
          @error="($event.target.style.visibility = 'hidden')"
        />
        <div class="min-w-0 flex-1">
          <router-link
            v-if="covers && entry.itemId && link"
            :to="`/title/${entry.itemId}`"
            class="text-sm font-medium text-foreground truncate block hover:underline"
          >{{ entry.title }}</router-link>
          <p v-else class="text-sm font-medium text-foreground truncate">{{ entry.title }}</p>
          <p class="text-xs text-muted-foreground">
            {{ amount(entry) }}<template v-if="entry.finishes > 1"> · {{ $t('recap.top.finishedTimes', { count: entry.finishes }) }}</template>
          </p>
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { coverUrl } from '../../utils/cover';
import { hoursText, countText, reportCover } from '../../utils/recap';

defineProps({
  title: { type: String, default: '' },
  entries: { type: Array, default: () => [] },
  covers: { type: Boolean, default: true },
  link: { type: Boolean, default: true }
});

// Reading with pages counted shows pages; everything else shows time.
function amount(entry) {
  if (entry.seconds < 60 && entry.pages > 0) return countText('pages', entry.pages);
  if (['book', 'manga'].includes(entry.mediaType) && entry.pages > 0) {
    return `${countText('pages', entry.pages)} · ${hoursText(entry.seconds)}`;
  }
  return hoursText(entry.seconds);
}
</script>
