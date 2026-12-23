<template>
  <SectionHeader :title="$t('appearance.section.title')" :description="$t('appearance.section.description')">
    <SaveStatus :status="save.status.value" :message="save.message.value" />
  </SectionHeader>

  <div v-if="!personalizationOn" class="flex items-start gap-3 p-4 rounded-xl border border-border bg-muted/30">
    <Lock class="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
    <p class="text-xs text-muted-foreground leading-relaxed">
      {{ $t('appearance.section.locked') }}
    </p>
  </div>

  <nav :aria-label="$t('appearance.jumpTo')" class="flex flex-wrap gap-1.5">
    <button
      v-for="group in groups"
      :key="group.id"
      type="button"
      @click="jumpTo(group.id)"
      class="h-8 px-3 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition"
    >{{ group.title }}</button>
  </nav>

  <div class="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5 items-start">
    <div class="order-2 xl:order-1 flex flex-col gap-7 min-w-0">
      <section
        v-for="group in groups"
        :key="group.id"
        :id="`appearance-group-${group.id}`"
        :aria-labelledby="`appearance-group-${group.id}-title`"
        class="flex flex-col gap-3 scroll-mt-24"
      >
        <h3 :id="`appearance-group-${group.id}-title`" class="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{{ group.title }}</h3>
        <template v-for="card in group.cards" :key="card.id">
          <NavigationSettings v-if="card.id === 'appearance-navigation'" mode="user" />
          <SettingsCard
            v-else
            :id="card.id"
            :title="card.title"
            :description="card.desc"
            @focusin="card.preview && (preview.view.value = card.preview)"
            @click="card.preview && (preview.view.value = card.preview)"
          >
            <template #actions>
              <ScopeTag :scope="card.locked ? 'locked' : card.scope" />
            </template>

            <OptionTiles
              v-if="card.options"
              :label="card.title"
              :options="card.options"
              :model-value="card.value"
              @update:model-value="card.set"
              @hover="card.hover?.($event)"
              :disabled="card.locked"
              :swatches="card.swatches"
              :size="card.size || 'wide'"
            />

            <!-- Subtitles are the person's own: what someone needs to follow a film isn't the admin's call. -->
            <template v-else-if="card.id === 'appearance-subtitles'">
              <OptionTiles
                :label="card.title"
                :options="subtitleModes"
                :model-value="subtitleMode"
                @update:model-value="setSubtitles({ mode: $event })"
              />
              <div v-if="subtitleMode === 'on'" class="mt-3">
                <label for="my-subtitle-language" class="field-label">{{ $t('appearance.subtitles.language') }}</label>
                <select
                  id="my-subtitle-language"
                  :value="subtitleLanguage"
                  @change="setSubtitles({ language: $event.target.value })"
                  class="field w-full sm:w-72"
                >
                  <option value="auto">{{ $t('appearance.subtitles.mine') }}</option>
                  <option v-for="lang in subtitleLanguages" :key="lang.code" :value="lang.code">{{ lang.name }}</option>
                </select>
              </div>
              <p class="field-hint mt-3">{{ $t('appearance.subtitles.hint') }}</p>
            </template>

            <ToggleRow
              v-else-if="card.id === 'appearance-motion'"
              :label="$t('appearance.cards.motion.label')"
              :description="$t('appearance.cards.motion.desc')"
              :model-value="themeStore.reduceMotion"
              @update:model-value="themeStore.setReduceMotion($event)"
            />
          </SettingsCard>
        </template>
      </section>
    </div>
    <div class="order-1 xl:order-2 xl:sticky min-w-0" :class="customizationStore.isSidebarLayout(authStore.user) ? 'xl:top-6' : 'xl:top-[84px]'">
      <CustomizationPreview v-model:view="preview.view.value" :settings="previewSettings" :only="['shelf', 'pause']" />
    </div>
  </div>
</template>

<script setup>
import { computed, h } from 'vue';
import { Lock, MonitorSmartphone, UserRound } from '@lucide/vue';
import { useAuthStore } from '../../../stores/auth';
import { useCustomizationStore } from '../../../stores/customization';
import { useSaveStatus } from '../../../composables/useSaveStatus';
import { useAppearancePreview } from '../../../composables/useAppearancePreview';
import {
  PERSONAL_CARDS, TEXT_SIZE_OPTIONS, THEME_MODE_OPTIONS, POSTER_SIZE_OPTIONS, FONT_OPTIONS,
  surfaceOptions, languageOptions
} from '../../../constants/appearance';
import { useThemeStore } from '../../../stores/theme';
import OptionTiles from '../../OptionTiles.vue';
import CustomizationPreview from '../../CustomizationPreview.vue';
import NavigationSettings from '../../NavigationSettings.vue';
import SectionHeader from '../SectionHeader.vue';
import SettingsCard from '../SettingsCard.vue';
import SaveStatus from '../SaveStatus.vue';
import ToggleRow from '../ToggleRow.vue';
import { t, setLanguage, languageChoice as currentLanguageChoice, languageName } from '../../../i18n';
import { SUBTITLE_LANGUAGES } from '../../../utils/languages';

const authStore = useAuthStore();
const customizationStore = useCustomizationStore();
const themeStore = useThemeStore();
const save = useSaveStatus();
const preview = useAppearancePreview();

// Whether a setting follows the person (saved to the account) or stays on this device, so
// nobody is surprised when their phone doesn't match their computer.
const SCOPES = {
  device: { icon: MonitorSmartphone, label: 'appearance.scope.device', hint: 'appearance.scope.deviceHint' },
  account: { icon: UserRound, label: 'appearance.scope.account', hint: 'appearance.scope.accountHint' },
  locked: { icon: Lock, label: 'common.setByAdmin', hint: 'appearance.scope.lockedHint' }
};
const ScopeTag = (props) => {
  const scope = SCOPES[props.scope] || SCOPES.device;
  return h('span', {
    class: 'text-[11px] text-muted-foreground font-medium flex items-center gap-1 px-2 h-6 rounded-md bg-muted/60 whitespace-nowrap',
    title: t(scope.hint)
  }, [h(scope.icon, { class: 'w-3 h-3', 'aria-hidden': 'true' }), t(scope.label)]);
};
ScopeTag.props = ['scope'];

// Each setting is the person's own when the admin allows it, otherwise the server's (shown,
// locked).
const personalizationOn = computed(() => customizationStore.userCustomization?.enabled !== false);

function personalCard(id, field) {
  const card = PERSONAL_CARDS[field];
  const pref = card.pref || field;
  const allowed = customizationStore.isCustomizationAllowed(card.key);
  const serverValue = customizationStore[field] || card.fallback;
  const own = authStore.user?.preferences?.[pref];
  return {
    id,
    title: card.title,
    desc: card.desc,
    scope: 'account',
    locked: !allowed,
    preview: card.preview,
    options: card.options,
    swatches: card.swatches,
    size: card.size,
    value: allowed && card.options.some((o) => o.id === own) ? own : serverValue,
    set: (value) => setPersonal(pref, value),
    hover: (value) => { if (allowed) preview.hover(field, value, card.preview); }
  };
}

function deviceCard(id, key, extra) {
  return {
    id,
    title: t(`appearance.cards.${key}.title`),
    desc: t(`appearance.cards.${key}.desc`),
    scope: 'device',
    ...extra
  };
}

const groups = computed(() => [
  {
    id: 'theme',
    cards: [
      deviceCard('appearance-mode', 'themeMode', {
        options: THEME_MODE_OPTIONS, value: themeStore.mode, set: (v) => themeStore.setMode(v)
      }),
      deviceCard('appearance-surface', 'surface', {
        preview: 'shelf',
        options: surfaceOptions(themeStore.isDark),
        value: themeStore.surface,
        set: (v) => themeStore.setSurface(v),
        hover: (v) => preview.hover('surface', v, 'shelf')
      }),
      personalCard('appearance-accent', 'accentTheme')
    ]
  },
  {
    id: 'layout',
    cards: [
      personalCard('appearance-layout', 'layoutMode'),
      personalCard('appearance-page-width', 'pageWidth'),
      personalCard('appearance-card-style', 'cardStyle'),
      deviceCard('appearance-poster-size', 'posterSize', {
        preview: 'shelf',
        options: POSTER_SIZE_OPTIONS,
        value: themeStore.posterSize,
        set: (v) => themeStore.setPosterSize(v),
        hover: (v) => preview.hover('posterSize', v, 'shelf')
      }),
      { id: 'appearance-navigation' }
    ]
  },
  {
    id: 'text',
    cards: [
      deviceCard('appearance-text-size', 'textSize', {
        options: TEXT_SIZE_OPTIONS, value: themeStore.textSize, set: (v) => themeStore.setTextSize(v), size: 'short'
      }),
      deviceCard('appearance-font', 'font', {
        options: FONT_OPTIONS, value: themeStore.font, set: (v) => themeStore.setFont(v)
      })
    ]
  },
  {
    id: 'playback',
    cards: [
      personalCard('appearance-pause-screen', 'pauseScreen'),
      { id: 'appearance-subtitles', title: t('appearance.subtitles.title'), desc: t('appearance.subtitles.desc'), scope: 'account' }
    ]
  },
  {
    // Language is always the person's own: the admin can't lock what someone can read.
    id: 'language',
    cards: [{
      id: 'appearance-language',
      title: t('common.language'),
      desc: t('appearance.language.desc'),
      scope: 'account',
      options: languageOptions(),
      value: currentLanguageChoice(authStore.user, customizationStore.defaultLanguage),
      set: setPersonalLanguage,
      size: 'short'
    }]
  },
  {
    id: 'motion',
    cards: [{ id: 'appearance-motion', title: t('appearance.cards.motion.title'), scope: 'device' }]
  }
].map((group) => ({ ...group, title: t(`appearance.groups.${group.id}`) })));

function jumpTo(groupId) {
  const el = document.getElementById(`appearance-group-${groupId}`);
  if (!el) return;
  const smooth = !themeStore.reduceMotion && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
}

// Subtitles: follow the server's default, or always off, or always on in a chosen language.
// Kept as preferences.subtitles = { mode: 'on' | 'off', language }; absent follows the server.
const ownSubtitles = computed(() => authStore.user?.preferences?.subtitles || null);
const subtitleMode = computed(() => (['on', 'off'].includes(ownSubtitles.value?.mode) ? ownSubtitles.value.mode : 'server'));
const subtitleLanguage = computed(() => ownSubtitles.value?.language || 'auto');
const subtitleLanguages = computed(() => SUBTITLE_LANGUAGES.map((code) => ({ code, name: languageName(code) })));
const subtitleModes = computed(() => {
  const server = customizationStore.subtitles;
  const serverNow = server.on
    ? t('appearance.subtitles.modes.server.descOn', { language: server.language === 'auto' ? t('appearance.subtitles.mine') : languageName(server.language) })
    : t('appearance.subtitles.modes.server.descOff');
  return [
    { id: 'server', label: t('appearance.subtitles.modes.server.label'), desc: serverNow },
    { id: 'off', label: t('appearance.subtitles.modes.off.label'), desc: t('appearance.subtitles.modes.off.desc') },
    { id: 'on', label: t('appearance.subtitles.modes.on.label'), desc: t('appearance.subtitles.modes.on.desc') }
  ];
});

function setSubtitles(change) {
  const next = { mode: subtitleMode.value, language: subtitleLanguage.value, ...change };
  // Null clears the person's own choice, so the server's default applies again.
  return setPersonal('subtitles', next.mode === 'server' ? null : next);
}

async function setPersonalLanguage(value) {
  await setLanguage(value);
  await setPersonal('language', value);
}

// What the preview shows: the effective look, or the option under the pointer.
const previewSettings = computed(() => {
  const user = authStore.user;
  return {
    serverName: customizationStore.serverName,
    loginMessage: customizationStore.loginMessage,
    ratings: customizationStore.ratings,
    showMissingFilms: customizationStore.showMissingFilms,
    partyModeEnabled: customizationStore.partyModeEnabled,
    accentTheme: preview.pick('accentTheme', customizationStore.effectiveAccentTheme(user)),
    layoutMode: preview.pick('layoutMode', customizationStore.effectiveLayoutMode(user)),
    pageWidth: preview.pick('pageWidth', customizationStore.effectivePageWidth(user)),
    pauseScreen: preview.pick('pauseScreen', customizationStore.effectivePauseScreen(user)),
    cardStyle: preview.pick('cardStyle', customizationStore.effectiveCardStyle(user)),
    surface: preview.pick('surface', themeStore.surface),
    posterSize: preview.pick('posterSize', themeStore.posterSize)
  };
});

function setPersonal(field, value) {
  return authStore.patchPreferences({ [field]: value }, save.run);
}
</script>
