<template>
  <SectionHeader :title="$t('admin.appearance.title')" :description="$t('admin.appearance.description')">
    <SaveStatus :status="setting.status.value" :message="setting.message.value" />
  </SectionHeader>

  <div class="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5 items-start">
    <div class="order-2 xl:order-1 flex flex-col gap-7 min-w-0">
      <section aria-labelledby="admin-appearance-group-personalise" class="flex flex-col gap-3">
        <h3 id="admin-appearance-group-personalise" class="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{{ $t('appearance.admin.groups.personalise') }}</h3>
        <SettingsCard id="admin-appearance-personalise">
          <ToggleRow
            :label="$t('admin.appearance.personalize.label')"
            :description="$t('admin.appearance.personalize.desc')"
            :model-value="personalizationOn"
            @update:model-value="setUserCustomization('enabled', $event)"
          />
          <router-link to="/settings?tab=appearance" class="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            {{ $t('appearance.admin.ownLook') }} <ArrowRight class="w-3.5 h-3.5" />
          </router-link>
        </SettingsCard>
      </section>

      <section aria-labelledby="admin-appearance-group-defaults" class="flex flex-col gap-3">
        <div class="px-1">
          <h3 id="admin-appearance-group-defaults" class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{{ $t('appearance.admin.groups.defaults') }}</h3>
          <p class="text-xs text-muted-foreground mt-1 leading-relaxed">{{ $t('appearance.admin.groups.defaultsDesc') }}</p>
        </div>

        <!-- People can always choose their own language, whatever the switches say. -->
        <SettingsCard id="admin-appearance-language" :title="$t('appearance.defaultLanguage.title')" :description="$t('appearance.defaultLanguage.desc')">
          <OptionTiles
            :label="$t('appearance.defaultLanguage.title')"
            :options="languageOptions()"
            :model-value="store.defaultLanguage"
            @update:model-value="setting.set({ defaultLanguage: $event })"
            size="short"
          />
        </SettingsCard>

        <SettingsCard
          v-for="card in defaultCards"
          :key="card.field"
          :id="card.id"
          :title="card.title"
          :description="card.desc"
          @focusin="preview.view.value = card.preview"
          @click="preview.view.value = card.preview"
        >
          <OptionTiles
            :label="card.title"
            :options="card.options"
            :model-value="store[card.field]"
            @update:model-value="setting.set({ [card.field]: $event })"
            @hover="preview.hover(card.field, $event, card.preview)"
            :swatches="card.swatches"
            :size="card.size"
          />
          <div class="mt-4 pt-4 border-t border-border">
            <ToggleRow
              :label="$t('appearance.admin.peopleCanChange')"
              :description="!personalizationOn
                ? $t('appearance.admin.personalisationOff', { setting: $t('admin.appearance.personalize.label') })
                : store.userCustomization?.[card.key] !== false ? $t('appearance.admin.peopleCanChangeOn') : $t('appearance.admin.peopleCanChangeOff')"
              :model-value="personalizationOn && store.userCustomization?.[card.key] !== false"
              @update:model-value="setUserCustomization(card.key, $event)"
              :disabled="!personalizationOn"
            />
          </div>
        </SettingsCard>

        <NavigationSettings mode="admin" />
      </section>

      <section aria-labelledby="admin-appearance-group-branding" class="flex flex-col gap-3">
        <h3 id="admin-appearance-group-branding" class="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{{ $t('appearance.admin.groups.branding') }}</h3>
        <SettingsCard id="admin-appearance-branding" :title="$t('admin.appearance.branding.title')" :description="$t('admin.appearance.branding.desc')" @focusin="preview.view.value = 'login'" @click="preview.view.value = 'login'">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label for="server-name" class="field-label">{{ $t('admin.appearance.branding.serverName') }}</label>
              <input id="server-name" v-model="branding.serverName" @input="scheduleBrandingSave" @blur="saveBranding" type="text" class="field" placeholder="Plinthio" />
            </div>
            <div>
              <label for="login-message" class="field-label">{{ $t('admin.appearance.branding.notice') }}</label>
              <div class="relative">
                <input id="login-message" v-model="branding.loginMessage" @input="scheduleBrandingSave" @blur="saveBranding" type="text" class="field pr-9" :placeholder="$t('common.none')" />
                <button
                  v-if="branding.loginMessage"
                  type="button"
                  @click="branding.loginMessage = ''; saveBranding()"
                  class="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition"
                  :aria-label="$t('admin.appearance.branding.removeNotice')"
                ><X class="w-3.5 h-3.5" /></button>
              </div>
            </div>
          </div>
        </SettingsCard>
      </section>

      <section aria-labelledby="admin-appearance-group-css" class="flex flex-col gap-3">
        <h3 id="admin-appearance-group-css" class="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{{ $t('appearance.admin.groups.css') }}</h3>
        <SettingsCard id="admin-appearance-css" :title="$t('admin.appearance.css.title')" :description="$t('admin.appearance.css.desc')">
          <template #actions>
            <router-link to="/docs" class="text-xs text-primary hover:underline flex items-center gap-1 font-medium">
              {{ $t('admin.appearance.css.cheatsheet') }} <ExternalLink class="w-3.5 h-3.5" />
            </router-link>
          </template>
          <label for="custom-css" class="sr-only">{{ $t('admin.appearance.css.title') }}</label>
          <textarea
            id="custom-css"
            v-model="customCss"
            rows="8"
            spellcheck="false"
            class="field font-mono"
            :placeholder="`${$t('admin.appearance.css.example')}\n.group img { border-radius: 1rem !important; }`"
          ></textarea>
          <div class="flex flex-wrap items-center gap-2 mt-3">
            <button type="button" :disabled="savingCss || customCss === store.customCss" @click="saveCss" class="btn btn-primary">
              {{ savingCss ? $t('common.saving') : $t('admin.appearance.css.save') }}
            </button>
            <button type="button" @click="applyCustomCss(customCss)" class="btn btn-secondary">{{ $t('admin.appearance.css.tryIt') }}</button>
            <span v-if="customCss !== store.customCss" class="text-[12px] text-muted-foreground">{{ $t('admin.appearance.css.notSaved') }}</span>
          </div>
        </SettingsCard>
      </section>
    </div>

    <div class="order-1 xl:order-2 xl:sticky min-w-0" :class="store.isSidebarLayout(authStore.user) ? 'xl:top-6' : 'xl:top-[84px]'">
      <CustomizationPreview v-model:view="preview.view.value" :settings="previewSettings" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { X, ExternalLink, ArrowRight } from '@lucide/vue';
import { useCustomizationStore, applyCustomCss } from '../../stores/customization';
import { useAuthStore } from '../../stores/auth';
import { useDialogStore } from '../../stores/dialog';
import { useServerSetting } from '../../composables/useServerSetting';
import { useAppearancePreview } from '../../composables/useAppearancePreview';
import { PERSONAL_CARDS, languageOptions } from '../../constants/appearance';
import OptionTiles from '../OptionTiles.vue';
import CustomizationPreview from '../CustomizationPreview.vue';
import NavigationSettings from '../NavigationSettings.vue';
import SectionHeader from '../settings/SectionHeader.vue';
import SettingsCard from '../settings/SettingsCard.vue';
import ToggleRow from '../settings/ToggleRow.vue';
import SaveStatus from '../settings/SaveStatus.vue';
import { t } from '../../i18n';

const store = useCustomizationStore();
const authStore = useAuthStore();
const dialog = useDialogStore();
const setting = useServerSetting();
const preview = useAppearancePreview();

// The server's default for each thing people can also choose for themselves, and whether
// they may (userCustomization[key]). The descriptions speak of everyone rather than "you".
const personalizationOn = computed(() => store.userCustomization?.enabled !== false);
const ADMIN_CARDS = [
  { field: 'accentTheme', id: 'admin-appearance-accent', desc: () => t('admin.appearance.cards.accent') },
  { field: 'layoutMode', id: 'admin-appearance-layout', desc: () => t('appearance.cards.layout.desc') },
  { field: 'pageWidth', id: 'admin-appearance-page-width', desc: () => t('admin.appearance.cards.pageWidth') },
  { field: 'pauseScreen', id: 'admin-appearance-pause-screen', desc: () => t('admin.appearance.cards.pauseScreen') },
  { field: 'cardStyle', id: 'admin-appearance-card-style', desc: () => t('admin.appearance.cards.cardStyle') }
];
const defaultCards = computed(() => ADMIN_CARDS.map(({ field, id, desc }) => {
  const card = PERSONAL_CARDS[field];
  return {
    field,
    id,
    key: card.key,
    title: card.title,
    desc: desc(),
    preview: card.preview,
    options: card.options,
    swatches: card.swatches,
    size: card.size
  };
}));

function setUserCustomization(key, value) {
  setting.set({ userCustomization: { [key]: value } });
}

const previewSettings = computed(() => ({
  serverName: branding.value.serverName,
  loginMessage: branding.value.loginMessage,
  accentTheme: preview.pick('accentTheme', store.accentTheme),
  layoutMode: preview.pick('layoutMode', store.layoutMode),
  pageWidth: preview.pick('pageWidth', store.pageWidth),
  pauseScreen: preview.pick('pauseScreen', store.pauseScreen),
  cardStyle: preview.pick('cardStyle', store.cardStyle),
  ratings: store.ratings,
  showMissingFilms: store.showMissingFilms,
  partyModeEnabled: store.partyModeEnabled
}));

// Name and notice save a moment after typing stops, or on leaving the field.
const branding = ref({ serverName: store.serverName, loginMessage: store.loginMessage });
let brandingSaved = { ...branding.value };
let brandingTimer = null;
function scheduleBrandingSave() {
  clearTimeout(brandingTimer);
  brandingTimer = setTimeout(saveBranding, 800);
}
async function saveBranding() {
  clearTimeout(brandingTimer);
  const serverName = (branding.value.serverName || '').trim();
  const loginMessage = (branding.value.loginMessage || '').trim();
  if (serverName === brandingSaved.serverName && loginMessage === brandingSaved.loginMessage) return;
  const { ok } = await setting.set({ serverName, loginMessage });
  if (ok) brandingSaved = { serverName, loginMessage };
}

// Half-typed CSS shouldn't go live for everyone, so it has a Save button; Try applies it to
// this page only.
const customCss = ref(store.customCss || '');
const savingCss = ref(false);
async function saveCss() {
  savingCss.value = true;
  try {
    await store.updateCustomization({ customCss: customCss.value });
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('admin.appearance.css.couldNotSave'));
  } finally {
    savingCss.value = false;
  }
}

onMounted(async () => {
  await store.fetchCustomization();
  branding.value = { serverName: store.serverName, loginMessage: store.loginMessage };
  brandingSaved = { ...branding.value };
  customCss.value = store.customCss || '';
});
</script>
