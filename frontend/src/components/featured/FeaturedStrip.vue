<template>
  <!-- Plinthio's own collections at the top of Libraries; hides itself when there are none. -->
  <section v-if="collections.length" class="flex flex-col gap-3" :aria-label="$t('lists.collections.title')">
    <div class="flex items-center justify-between gap-3">
      <h2 class="text-sm font-semibold tracking-tight text-foreground flex items-center gap-1.5">
        <Sparkles class="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        {{ $t('lists.collections.title') }}
      </h2>
      <router-link to="/collections" class="text-xs text-muted-foreground hover:text-foreground whitespace-nowrap">{{ $t('lists.collections.seeAll') }}</router-link>
    </div>
    <div class="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
      <router-link
        v-for="c in collections"
        :key="c.id"
        :to="`/collections/${c.id}`"
        class="group flex-shrink-0 w-64 rounded-xl border border-border bg-card hover:border-muted-foreground/40 transition p-3 flex items-center gap-3"
      >
        <div class="flex -space-x-4 flex-shrink-0">
          <div v-for="(entry, n) in c.entries.slice(0, 2)" :key="n" class="w-9 aspect-[2/3] rounded-md overflow-hidden bg-muted border-2 border-card">
            <img v-if="cover(entry)" :src="cover(entry)" alt="" loading="lazy" referrerpolicy="no-referrer" class="w-full h-full object-cover" :class="entry.item ? '' : 'art-not-owned'" @error="($event.target.style.visibility = 'hidden')" />
          </div>
        </div>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-foreground flex items-start gap-1 group-hover:underline">
            <component :is="featuredIcon(c.icon)" class="w-3.5 h-3.5 mt-0.5 text-muted-foreground flex-shrink-0" aria-hidden="true" />
            <span>{{ $t(`featured.names.${c.id}`) }}</span>
          </p>
          <p class="text-xs text-muted-foreground">{{ $t('featured.onServer', { count: c.ownedCount }) }}</p>
          <p v-if="c.inSeason" class="text-[11px] font-semibold text-primary">{{ $t('featured.inSeason') }}</p>
        </div>
      </router-link>
    </div>
  </section>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { Sparkles } from '@lucide/vue';
import api from '../../api/client';
import { coverUrl } from '../../utils/cover';
import { featuredIcon } from './featuredIcons';

const collections = ref([]);

function cover(entry) {
  if (entry.item?.media_type === 'movie' && entry.item.cover_path) return coverUrl(entry.item, { width: 120 });
  return entry.posterUrl;
}

onMounted(async () => {
  try {
    collections.value = (await api.get('/featured')).data.collections || [];
  } catch {
    collections.value = [];
  }
});
</script>
