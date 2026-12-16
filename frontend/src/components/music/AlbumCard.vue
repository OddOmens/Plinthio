<template>
  <!-- An album (or artist, with `round`) as a square cover; the play button plays it whole. -->
  <div class="group min-w-0">
    <router-link :to="to" class="block relative">
      <div class="aspect-square rounded-xl overflow-hidden bg-muted border border-border shadow-sm" :class="round ? 'rounded-full' : ''">
        <img v-if="cover && !broken" :src="cover" alt="" loading="lazy" class="w-full h-full object-cover transition group-hover:scale-[1.03]" @error="broken = true" />
        <div v-else class="w-full h-full flex items-center justify-center text-muted-foreground">
          <component :is="round ? User : Disc3" class="w-1/3 h-1/3 opacity-60" />
        </div>
      </div>
      <button
        v-if="playable"
        type="button"
        class="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition active:scale-95"
        :aria-label="$t('music.playNamed', { name: title })"
        @click.prevent.stop="$emit('play')"
      >
        <Play class="w-4 h-4 fill-current ml-0.5" />
      </button>
    </router-link>
    <router-link :to="to" class="block mt-2 text-sm font-medium text-foreground truncate hover:underline" :class="round ? 'text-center' : ''">{{ title }}</router-link>
    <p v-if="subtitle" class="text-xs text-muted-foreground truncate" :class="round ? 'text-center' : ''">{{ subtitle }}</p>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { Play, Disc3, User } from '@lucide/vue';

defineProps({
  to: { type: [String, Object], required: true },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  cover: { type: String, default: '' },
  round: { type: Boolean, default: false },
  playable: { type: Boolean, default: true }
});
defineEmits(['play']);

const broken = ref(false);
</script>
