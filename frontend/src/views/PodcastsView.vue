<template>
  <div class="min-h-screen bg-background transition-colors" :class="isSidebarLayout ? 'flex flex-col md:flex-row' : 'flex flex-col'">
    <Sidebar v-if="isSidebarLayout" active-type="podcast" @filter-type="goToShelf" @update:searchQuery="searchShelf" />
    <Navbar v-else active-type="podcast" @filter-type="goToShelf" @update:searchQuery="searchShelf" />

    <main class="page-width mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-24 flex-1 flex flex-col gap-6 min-w-0">
      <div class="min-w-0">
        <h1 class="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2"><Podcast class="w-6 h-6" /> {{ $t('features.podcasts.title') }}</h1>
        <p class="text-sm text-muted-foreground mt-1">{{ $t('features.podcasts.intro') }}</p>
      </div>

      <!-- Follow a show -->
      <form v-if="authStore.isEditor" class="rounded-2xl border border-border bg-card p-4 flex flex-col gap-3" @submit.prevent="follow">
        <p v-if="!libraries.length" class="text-xs text-muted-foreground">{{ $t('features.podcasts.noLibrary') }}</p>
        <template v-else>
          <div class="flex flex-col sm:flex-row gap-2">
            <input v-model.trim="form.url" type="url" required :placeholder="$t('features.podcasts.urlPlaceholder')" :aria-label="$t('features.podcasts.url')" :class="inputClass" class="flex-1" />
            <select v-if="libraries.length > 1" v-model="form.libraryId" :aria-label="$t('features.podcasts.library')" :class="inputClass">
              <option v-for="lib in libraries" :key="lib.id" :value="lib.id">{{ lib.name }}</option>
            </select>
            <button type="submit" :class="primaryBtn" :disabled="following || !form.url">
              <Loader2 v-if="following" class="w-3.5 h-3.5 inline animate-spin" /> {{ $t('features.podcasts.follow') }}
            </button>
          </div>
          <label class="flex items-center gap-2 text-xs text-foreground">
            {{ $t('features.podcasts.initial') }}
            <input v-model.number="form.initialEpisodes" type="number" min="0" max="50" :class="inputClass" class="w-20 py-1" />
          </label>
        </template>
        <p v-if="error" class="text-xs text-destructive">{{ error }}</p>
      </form>

      <div v-if="loading" class="text-sm text-muted-foreground">{{ $t('common.loading') }}</div>
      <p v-else-if="!feeds.length" class="py-12 text-center text-sm text-muted-foreground border border-dashed border-border rounded-2xl">{{ $t('features.podcasts.empty') }}</p>

      <div v-else class="flex flex-col gap-3">
        <div v-for="feed in feeds" :key="feed.id" class="rounded-2xl border border-border bg-card overflow-hidden">
          <div class="flex items-center gap-3 p-3">
            <img v-if="feed.imageUrl" :src="feed.imageUrl" alt="" class="w-14 h-14 rounded-lg object-cover flex-shrink-0 bg-muted" referrerpolicy="no-referrer" loading="lazy" />
            <div v-else class="w-14 h-14 rounded-lg bg-muted flex items-center justify-center flex-shrink-0"><Podcast class="w-6 h-6 text-muted-foreground" /></div>
            <button type="button" class="flex-1 min-w-0 text-left" @click="toggle(feed)">
              <p class="text-sm font-semibold text-foreground truncate">{{ feed.title }}</p>
              <p class="text-xs text-muted-foreground truncate">
                {{ [feed.author, $t('features.podcasts.counts', { downloaded: feed.downloadedCount || 0, total: feed.episodeCount || 0 })].filter(Boolean).join(' · ') }}
              </p>
              <p v-if="feed.lastError" class="text-[11px] text-destructive truncate">{{ feed.lastError }}</p>
            </button>
            <div v-if="authStore.isEditor" class="flex items-center gap-1 flex-shrink-0">
              <button type="button" :title="$t('features.podcasts.refresh')" :aria-label="$t('features.podcasts.refresh')" class="p-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted" :disabled="busy.has(feed.id)" @click="refresh(feed)">
                <RefreshCw class="w-4 h-4" :class="busy.has(feed.id) ? 'animate-spin' : ''" />
              </button>
              <button type="button" :title="$t('features.podcasts.unfollow')" :aria-label="$t('features.podcasts.unfollow')" class="p-2 rounded-md text-muted-foreground hover:text-destructive hover:bg-muted" @click="unfollow(feed)">
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>

          <div v-if="open[feed.id]" class="border-t border-border">
            <div v-if="authStore.isEditor" class="px-3 py-2 flex flex-wrap items-center gap-3 text-xs bg-muted/30">
              <label class="flex items-center gap-2"><input type="checkbox" class="accent-primary" :checked="feed.autoDownload" @change="setAuto(feed, $event.target.checked)" /> {{ $t('features.podcasts.autoDownload') }}</label>
              <button type="button" class="text-primary hover:underline" @click="downloadAll(feed)">{{ $t('features.podcasts.downloadAll') }}</button>
            </div>
            <ol class="divide-y divide-border max-h-[28rem] overflow-y-auto">
              <li v-for="ep in open[feed.id].episodes" :key="ep.id" class="flex items-center gap-3 px-3 py-2">
                <div class="flex-1 min-w-0">
                  <p class="text-xs font-medium text-foreground truncate">{{ ep.title }}</p>
                  <p class="text-[11px] text-muted-foreground">
                    {{ [ep.publishedAt ? formatDate(ep.publishedAt) : null, ep.duration ? formatDurationShort(ep.duration) : null, $t(`features.podcasts.status.${ep.status}`)].filter(Boolean).join(' · ') }}
                  </p>
                </div>
                <router-link v-if="ep.itemId" :to="`/title/${ep.itemId}`" class="p-2 rounded-md text-primary hover:bg-muted" :aria-label="$t('features.podcasts.open')"><Play class="w-4 h-4" /></router-link>
                <button v-else-if="authStore.isEditor && ep.status !== 'downloading'" type="button" class="p-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted" :aria-label="$t('features.podcasts.download')" :disabled="busy.has(ep.id)" @click="downloadOne(feed, ep)">
                  <Loader2 v-if="busy.has(ep.id)" class="w-4 h-4 animate-spin" /><Download v-else class="w-4 h-4" />
                </button>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { Podcast, RefreshCw, Trash2, Download, Play, Loader2 } from '@lucide/vue';
import api from '../api/client';
import { t } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { useDialogStore } from '../stores/dialog';
import { useCustomizationStore } from '../stores/customization';
import { formatDate, formatDurationShort } from '../utils/settingsFormat';
import Navbar from '../components/Navbar.vue';
import Sidebar from '../components/Sidebar.vue';
import { inputClass, primaryBtn, errorText } from '../components/features/ui';

const router = useRouter();
const authStore = useAuthStore();
const dialog = useDialogStore();
const customizationStore = useCustomizationStore();
const isSidebarLayout = computed(() => customizationStore.effectiveLayoutMode(authStore.user) === 'sidebar');
const goToShelf = (type) => router.push({ path: '/', query: { type } });
const searchShelf = (query) => router.push(query ? { path: '/', query: { search: query } } : { path: '/' });

const feeds = ref([]);
const libraries = ref([]);
const loading = ref(true);
const following = ref(false);
const error = ref('');
const open = reactive({});
const busy = ref(new Set());
const form = reactive({ url: '', libraryId: null, initialEpisodes: 3 });

function setBusy(id, on) {
  const next = new Set(busy.value);
  if (on) next.add(id); else next.delete(id);
  busy.value = next;
}

async function load() {
  try {
    const res = await api.get('/podcasts');
    feeds.value = res.data.feeds || [];
  } catch (err) {
    error.value = errorText(err);
  } finally {
    loading.value = false;
  }
}

async function loadEpisodes(feed) {
  const res = await api.get(`/podcasts/${feed.id}`);
  open[feed.id] = { episodes: res.data.episodes || [] };
  Object.assign(feed, res.data.feed);
}

async function toggle(feed) {
  if (open[feed.id]) {
    delete open[feed.id];
    return;
  }
  try {
    await loadEpisodes(feed);
  } catch (err) {
    dialog.alert(errorText(err));
  }
}

async function follow() {
  following.value = true;
  error.value = '';
  try {
    const res = await api.post('/podcasts', { url: form.url, libraryId: form.libraryId, initialEpisodes: form.initialEpisodes }, { timeout: 60000 });
    form.url = '';
    feeds.value = [...feeds.value, res.data.feed].sort((a, b) => a.title.localeCompare(b.title));
    await loadEpisodes(res.data.feed);
  } catch (err) {
    error.value = errorText(err);
  } finally {
    following.value = false;
  }
}

async function refresh(feed) {
  setBusy(feed.id, true);
  try {
    const res = await api.post(`/podcasts/${feed.id}/refresh`, {}, { timeout: 60000 });
    Object.assign(feed, res.data.feed);
    if (open[feed.id]) await loadEpisodes(feed);
  } catch (err) {
    dialog.alert(errorText(err));
  } finally {
    setBusy(feed.id, false);
  }
}

async function setAuto(feed, on) {
  try {
    const res = await api.put(`/podcasts/${feed.id}`, { autoDownload: on });
    Object.assign(feed, res.data.feed);
  } catch (err) {
    dialog.alert(errorText(err));
  }
}

async function downloadAll(feed) {
  const includeSkipped = await dialog.confirm({
    title: t('features.podcasts.downloadAll'),
    message: t('features.podcasts.downloadAllMessage'),
    confirmText: t('features.podcasts.includeOlder'),
    cancelText: t('features.podcasts.onlyWaiting')
  });
  try {
    await api.post(`/podcasts/${feed.id}/download`, { includeSkipped });
    await loadEpisodes(feed);
  } catch (err) {
    dialog.alert(errorText(err));
  }
}

async function downloadOne(feed, ep) {
  setBusy(ep.id, true);
  try {
    await api.post(`/podcasts/${feed.id}/episodes/${ep.id}/download`, {}, { timeout: 600000 });
    await loadEpisodes(feed);
  } catch (err) {
    dialog.alert(errorText(err));
  } finally {
    setBusy(ep.id, false);
  }
}

async function unfollow(feed) {
  const ok = await dialog.confirm({ title: t('features.podcasts.unfollowTitle'), message: t('features.podcasts.unfollowMessage', { title: feed.title }), danger: true });
  if (!ok) return;
  try {
    await api.delete(`/podcasts/${feed.id}`);
    feeds.value = feeds.value.filter((f) => f.id !== feed.id);
  } catch (err) {
    dialog.alert(errorText(err));
  }
}

onMounted(async () => {
  load();
  if (authStore.isEditor) {
    try {
      const res = await api.get('/libraries');
      libraries.value = (res.data.libraries || []).filter((l) => l.type === 'podcasts');
      form.libraryId = libraries.value[0]?.id ?? null;
    } catch {
      libraries.value = [];
    }
  }
});
</script>
