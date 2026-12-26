<template>
  <!-- A collection from Plinthio in season, as a row on Home. -->
  <section class="shelf-fade-in flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3">
      <h2 class="text-sm font-semibold tracking-tight text-foreground flex items-center gap-1.5 min-w-0">
        <component :is="featuredIcon(collection.icon)" class="w-4 h-4 text-muted-foreground flex-shrink-0" aria-hidden="true" />
        <span>{{ $t(`featured.names.${collection.id}`) }}</span>
      </h2>
      <router-link :to="`/collections/${collection.id}`" class="text-xs text-muted-foreground hover:text-foreground whitespace-nowrap">
        {{ $t('featured.seeAll') }}
      </router-link>
    </div>
    <div class="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
      <div v-for="entry in collection.entries" :key="entry.position" class="w-32 sm:w-40 flex-shrink-0">
        <FeaturedEntryCard :entry="entry" />
      </div>
    </div>
  </section>
</template>

<script setup>
import FeaturedEntryCard from './FeaturedEntryCard.vue';
import { featuredIcon } from './featuredIcons';

defineProps({
  collection: { type: Object, required: true }
});
</script>
