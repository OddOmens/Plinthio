<template>
  <div class="w-full flex-1 flex flex-col gap-3 max-h-[600px] overflow-hidden bg-card border border-border rounded-2xl p-5 shadow-2xl">
    <div class="flex items-center justify-between border-b border-border pb-3">
      <div class="flex items-center gap-2">
        <ListMusic class="w-4 h-4 text-primary" />
        <h3 class="text-sm font-semibold text-foreground">{{ $t('features.queue.title') }}</h3>
        <span class="text-[12px] text-muted-foreground">{{ player.upNext.length }}</span>
      </div>
      <div class="flex items-center gap-3">
        <button v-if="player.upNext.length" type="button" class="text-xs text-muted-foreground hover:text-destructive" @click="clear">
          {{ $t('features.queue.clear') }}
        </button>
        <button type="button" class="text-xs text-muted-foreground hover:text-foreground" @click="emit('close')">
          {{ $t('player.nowPlaying.backToPlayer') }}
        </button>
      </div>
    </div>
    <p v-if="!player.upNext.length" class="text-xs text-muted-foreground py-6 text-center">{{ $t('features.queue.empty') }}</p>
    <ol v-else class="flex-1 overflow-y-auto -mx-2">
      <li v-for="(entry, i) in player.upNext" :key="entry.id" class="flex items-center gap-2 px-2 py-2 rounded-lg hover:bg-muted/50">
        <img :src="coverUrl(entry, { width: 80 })" alt="" class="w-9 h-9 rounded object-cover flex-shrink-0 bg-muted" loading="lazy" />
        <button type="button" class="flex-1 min-w-0 text-left" :title="$t('features.queue.playNow')" @click="playNow(entry)">
          <span class="block text-xs font-semibold text-foreground truncate">{{ entry.title }}</span>
          <span class="block text-[11px] text-muted-foreground truncate">{{ entry.author }}</span>
        </button>
        <button type="button" :aria-label="$t('features.queue.moveUp')" :disabled="i === 0" class="p-1.5 rounded text-muted-foreground hover:text-foreground disabled:opacity-30" @click="move(i, -1)">
          <ChevronUp class="w-4 h-4" />
        </button>
        <button type="button" :aria-label="$t('features.queue.moveDown')" :disabled="i === player.upNext.length - 1" class="p-1.5 rounded text-muted-foreground hover:text-foreground disabled:opacity-30" @click="move(i, 1)">
          <ChevronDown class="w-4 h-4" />
        </button>
        <button type="button" :aria-label="$t('common.remove')" class="p-1.5 rounded text-muted-foreground hover:text-destructive" @click="player.removeFromQueue(entry.id)">
          <X class="w-4 h-4" />
        </button>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { onMounted } from 'vue';
import { ListMusic, ChevronUp, ChevronDown, X } from '@lucide/vue';
import { usePlayerStore } from '../../stores/player';
import { useDialogStore } from '../../stores/dialog';
import { coverUrl } from '../../utils/cover';
import { t } from '../../i18n';

const emit = defineEmits(['close']);
const player = usePlayerStore();
const dialog = useDialogStore();

async function move(index, by) {
  const ids = player.upNext.map((q) => q.id);
  const [id] = ids.splice(index, 1);
  ids.splice(index + by, 0, id);
  await player.reorderQueue(ids);
}

async function playNow(entry) {
  await player.removeFromQueue(entry.id);
  player.playItem(entry);
}

async function clear() {
  if (await dialog.confirm({ title: t('features.queue.clearTitle'), message: t('features.queue.clearMessage'), danger: true })) {
    await player.clearQueue();
  }
}

onMounted(() => player.loadQueue());
</script>
