<template>
  <!-- The side bar's sections and the top bar's tabs: a person's own layout (mode="user"), or
       everyone's defaults and whether people may change them (mode="admin"). -->
  <SettingsCard
    :id="isAdmin ? 'admin-appearance-navigation' : 'appearance-navigation'"
    :title="$t('navigation.settings.title')"
    :description="isAdmin ? $t('navigation.settings.adminDesc') : $t('navigation.settings.desc')"
  >
    <template #actions>
      <SaveStatus :status="save.status.value" :message="save.message.value" />
    </template>

    <p v-if="loadError" role="alert" class="text-xs text-destructive mb-3">{{ $t('navigation.settings.loadError') }}</p>

    <div
      v-if="locked"
      class="mb-4 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground flex items-start gap-2"
    >
      <Lock class="w-3.5 h-3.5 mt-px flex-shrink-0" aria-hidden="true" />
      <div class="min-w-0">
        <p class="font-semibold text-foreground">{{ $t('navigation.settings.lockedTitle') }}</p>
        <p class="mt-0.5">{{ $t('navigation.settings.locked') }}</p>
      </div>
    </div>

    <div class="flex flex-col gap-5" :class="ready ? '' : 'opacity-60 pointer-events-none'" :aria-busy="!ready">
      <div>
        <h4 class="text-xs font-semibold text-foreground">{{ $t('navigation.settings.sectionsTitle') }}</h4>
        <p class="text-[12px] text-muted-foreground mt-0.5 mb-2">{{ $t('navigation.settings.sectionsDesc') }}</p>
        <ul class="divide-y divide-border list-none m-0 p-0">
          <li v-for="(id, index) in layout.order" :key="id" class="flex items-center gap-2 py-2.5 first:pt-0 last:pb-0">
            <div class="flex flex-col">
              <button
                type="button"
                class="w-7 h-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition disabled:opacity-30 disabled:pointer-events-none"
                :disabled="locked || index === 0"
                :aria-label="$t('navigation.settings.moveUp', { section: sectionLabel(id) })"
                :title="$t('navigation.settings.moveUp', { section: sectionLabel(id) })"
                @click="move(index, -1)"
              >
                <ChevronUp class="w-4 h-4" />
              </button>
              <button
                type="button"
                class="w-7 h-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition disabled:opacity-30 disabled:pointer-events-none"
                :disabled="locked || index === layout.order.length - 1"
                :aria-label="$t('navigation.settings.moveDown', { section: sectionLabel(id) })"
                :title="$t('navigation.settings.moveDown', { section: sectionLabel(id) })"
                @click="move(index, 1)"
              >
                <ChevronDown class="w-4 h-4" />
              </button>
            </div>
            <ToggleRow
              class="flex-1 min-w-0 !py-0"
              :icon="SECTION_ICONS[id]"
              :label="sectionLabel(id)"
              :description="$t(`navigation.settings.sectionDescs.${id}`)"
              :disabled="locked"
              :model-value="!layout.hidden.includes(id)"
              @update:model-value="showSection(id, $event)"
            />
          </li>
        </ul>
      </div>

      <fieldset class="min-w-0">
        <legend class="text-xs font-semibold text-foreground">{{ $t('navigation.settings.topbarTitle') }}</legend>
        <p class="text-[12px] text-muted-foreground mt-0.5 mb-2">{{ $t('navigation.settings.topbarDesc') }}</p>
        <!-- Columns no narrower than the longest tab name, so each stays whole on one line. -->
        <div class="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
          <label
            v-for="tab in TOPBAR_TAB_ITEMS"
            :key="tab.id"
            :class="[
              'flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs font-medium transition select-none',
              locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
              layout.topbar.hidden.includes(tab.id) ? 'border-border text-muted-foreground hover:bg-muted/20' : 'border-primary/60 bg-muted/40 text-foreground'
            ]"
          >
            <input
              type="checkbox"
              class="flex-shrink-0 rounded border-border accent-primary focus:ring-ring"
              :checked="!layout.topbar.hidden.includes(tab.id)"
              :disabled="locked"
              @change="showTab(tab.id, $event.target.checked)"
            />
            <component :is="tab.icon" class="w-4 h-4 text-muted-foreground flex-shrink-0" aria-hidden="true" />
            <span class="whitespace-nowrap">{{ tab.label }}</span>
          </label>
        </div>
      </fieldset>

      <div v-if="isAdmin" class="border-t border-border pt-4">
        <ToggleRow
          :label="$t('navigation.settings.userCanChange')"
          :description="$t('navigation.settings.userCanChangeDesc')"
          :model-value="adminDefaults.userCanChange"
          @update:model-value="setUserCanChange"
        />
      </div>

      <div v-else-if="!locked && hasOwnLayout" class="flex justify-end">
        <button type="button" class="btn btn-secondary" @click="useDefault">
          <RotateCcw class="w-3.5 h-3.5" /> {{ $t('navigation.settings.reset') }}
        </button>
      </div>
    </div>
  </SettingsCard>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { ChevronUp, ChevronDown, Lock, RotateCcw } from '@lucide/vue';
import api from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useNavStore } from '../stores/nav';
import { useSaveStatus } from '../composables/useSaveStatus';
import { SECTION_ICONS, TOPBAR_TAB_ITEMS, sectionLabel } from '../composables/useNavItems';
import { DEFAULT_NAVIGATION, sectionOrder, navigationPatch, currentNavigation } from '../utils/navConfig';
import SettingsCard from './settings/SettingsCard.vue';
import ToggleRow from './settings/ToggleRow.vue';
import SaveStatus from './settings/SaveStatus.vue';

const props = defineProps({
  mode: { type: String, default: 'user', validator: (v) => ['user', 'admin'].includes(v) }
});

const authStore = useAuthStore();
const navStore = useNavStore();
const save = useSaveStatus();
const isAdmin = computed(() => props.mode === 'admin');

// Admin: the stored defaults, edited here and saved whole.
const adminDefaults = ref({ order: [...DEFAULT_NAVIGATION.order], hidden: [], topbar: { hidden: [] }, userCanChange: true });
const adminLoaded = ref(false);
const loadError = ref(false);

const ready = computed(() => (isAdmin.value ? adminLoaded.value : navStore.loaded || navStore.error));
const locked = computed(() => !isAdmin.value && !navStore.userCanChange);
const hasOwnLayout = computed(() => {
  const own = currentNavigation(authStore.user?.preferences?.navigation);
  return !!(own.order || own.hidden || own.topbar);
});

const layout = computed(() => {
  if (isAdmin.value) {
    return { order: sectionOrder(adminDefaults.value.order), hidden: adminDefaults.value.hidden, topbar: adminDefaults.value.topbar };
  }
  return navStore.navigation;
});

async function saveAdmin(next) {
  const before = adminDefaults.value;
  adminDefaults.value = next;
  const { ok, data } = await save.run(() => api.put('/nav/defaults', next));
  if (!ok) {
    adminDefaults.value = before;
    return;
  }
  adminDefaults.value = data.data.defaults;
  navStore.refresh();
}

function apply(change) {
  if (isAdmin.value) return saveAdmin({ ...adminDefaults.value, ...change });
  if (locked.value) return;
  return authStore.patchPreferences(
    { navigation: navigationPatch(authStore.user?.preferences?.navigation, change) },
    save.run
  );
}

function move(index, step) {
  const order = [...layout.value.order];
  const to = index + step;
  if (to < 0 || to >= order.length) return;
  [order[index], order[to]] = [order[to], order[index]];
  apply({ order });
}

function showSection(id, shown) {
  const hidden = new Set(layout.value.hidden);
  if (shown) hidden.delete(id);
  else hidden.add(id);
  apply({ hidden: [...hidden] });
}

function showTab(id, shown) {
  const hidden = new Set(layout.value.topbar.hidden);
  if (shown) hidden.delete(id);
  else hidden.add(id);
  apply({ topbar: { hidden: [...hidden] } });
}

function setUserCanChange(value) {
  saveAdmin({ ...adminDefaults.value, userCanChange: value });
}

// Back to the admin's layout; folded sections are kept.
function useDefault() {
  const { collapsed } = currentNavigation(authStore.user?.preferences?.navigation);
  authStore.patchPreferences({ navigation: Array.isArray(collapsed) ? navigationPatch(null, { collapsed }) : null }, save.run);
}

onMounted(async () => {
  navStore.load();
  if (!isAdmin.value) return;
  try {
    const res = await api.get('/nav/defaults');
    adminDefaults.value = res.data.defaults;
  } catch (err) {
    loadError.value = true;
  } finally {
    adminLoaded.value = true;
  }
});
</script>
