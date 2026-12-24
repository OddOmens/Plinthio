<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[90] bg-background flex flex-col overflow-y-auto">
      <div class="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-primary/10 to-transparent" />

      <div class="relative flex-1 flex flex-col items-center justify-center px-5 py-10">
        <div class="w-full max-w-2xl flex flex-col gap-8">
          <div class="flex items-center justify-center gap-2">
            <div
              v-for="(s, i) in steps"
              :key="s"
              :class="[
                'h-1.5 rounded-full transition-all duration-300',
                i === stepIndex ? 'w-8 bg-primary' : i < stepIndex ? 'w-8 bg-primary/40' : 'w-4 bg-muted'
              ]"
            />
          </div>

          <section v-if="step === 'welcome'" class="flex flex-col items-center text-center gap-5">
            <AppLogo class="w-20 h-20" />
            <div class="space-y-2">
              <h1 class="text-3xl font-bold tracking-tight text-foreground">
                {{ $t('onboarding.welcome.title', { name: serverName }) }}
              </h1>
              <p class="text-base text-muted-foreground max-w-md mx-auto leading-relaxed">
                {{ $t('onboarding.welcome.text') }}
              </p>
            </div>
          </section>

          <section v-else-if="step === 'theme'" class="flex flex-col gap-6">
            <header class="text-center space-y-2">
              <h2 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('onboarding.theme.title') }}</h2>
              <p class="text-sm text-muted-foreground">{{ $t('onboarding.theme.text') }}</p>
            </header>

            <div class="grid grid-cols-2 gap-4">
              <button
                v-for="opt in themeOptions"
                :key="opt.id"
                type="button"
                @click="selectTheme(opt.id)"
                :aria-pressed="shownMode === opt.id"
                :class="[
                  'group rounded-2xl border-2 p-4 text-left transition-all active:scale-[0.98]',
                  shownMode === opt.id
                    ? 'border-primary ring-4 ring-primary/15 bg-muted/40'
                    : 'border-border hover:border-muted-foreground/40 hover:bg-muted/20'
                ]"
              >
                <!-- A small picture of the app in that mode, drawn from the theme's own colours
                     so it matches whichever colour theme is chosen below. -->
                <div
                  :data-surface="themeStore.surface"
                  :data-accent="choices.accent"
                  :class="{ dark: opt.id === 'dark' }"
                  class="rounded-xl border border-border bg-background overflow-hidden mb-3 shadow-sm"
                >
                  <div class="h-6 border-b border-border bg-card flex items-center gap-1 px-2">
                    <span class="w-1.5 h-1.5 rounded-full bg-primary" />
                    <span class="h-1.5 w-10 rounded-full bg-muted-foreground/40" />
                  </div>
                  <div class="p-2 grid grid-cols-3 gap-1.5">
                    <span v-for="n in 6" :key="n" class="aspect-[2/3] rounded bg-muted" />
                  </div>
                </div>
                <div class="flex items-center justify-between">
                  <span class="text-sm font-semibold text-foreground flex items-center gap-2">
                    <component :is="opt.icon" class="w-4 h-4" />
                    {{ opt.label }}
                  </span>
                  <Check v-if="shownMode === opt.id" class="w-5 h-5 text-primary" />
                </div>
              </button>
            </div>

            <div class="flex flex-col gap-2">
              <p class="text-sm font-medium text-foreground">{{ $t('appearance.cards.surface.title') }}</p>
              <OptionTiles
                :label="$t('appearance.cards.surface.title')"
                :options="surfaceTiles"
                :model-value="themeStore.surface"
                @update:model-value="themeStore.setSurface($event)"
                swatches
                size="swatch"
              />
            </div>
          </section>

          <!-- An admin picks the server's default accent for everyone; anyone else picks their
               own, and only sees this step when the admin allows personal accents. -->
          <section v-else-if="step === 'accent'" class="flex flex-col gap-6">
            <header class="text-center space-y-2">
              <h2 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('onboarding.accent.title') }}</h2>
              <p class="text-sm text-muted-foreground">
                {{ $t('onboarding.accent.text') }}
                {{ authStore.isAdmin ? $t('onboarding.accent.admin') : $t('onboarding.accent.personal') }}
              </p>
            </header>

            <div class="grid grid-cols-4 sm:grid-cols-8 gap-3">
              <button :aria-label="acc.label"
                v-for="acc in ACCENT_OPTIONS"
                :key="acc.id"
                type="button"
                @click="selectAccent(acc.id)"
                :title="acc.label"
                :class="[
                  'aspect-square rounded-2xl border-2 flex items-center justify-center transition-all active:scale-95',
                  choices.accent === acc.id ? 'border-foreground ring-4 ring-foreground/10' : 'border-border hover:border-muted-foreground/50'
                ]"
              >
                <span :class="['w-7 h-7 rounded-full shadow-inner', acc.swatch]" />
              </button>
            </div>
            <p class="text-center text-sm text-muted-foreground capitalize">{{ optionLabel(ACCENT_OPTIONS, choices.accent) }}</p>
          </section>

          <section v-else-if="step === 'interests'" class="flex flex-col gap-6">
            <header class="text-center space-y-2">
              <h2 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('onboarding.interests.title') }}</h2>
              <p class="text-sm text-muted-foreground">
                {{ $t('onboarding.interests.text') }}
              </p>
            </header>

            <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <button
                v-for="type in mediaOptions"
                :key="type.id"
                type="button"
                @click="toggleMediaType(type.id)"
                :class="[
                  'rounded-2xl border-2 p-4 flex flex-col items-center gap-2.5 text-center transition-all active:scale-[0.98]',
                  choices.mediaTypes.includes(type.id)
                    ? 'border-primary bg-primary/5 ring-4 ring-primary/10'
                    : 'border-border hover:border-muted-foreground/40 hover:bg-muted/20'
                ]"
              >
                <div
                  :class="[
                    'w-12 h-12 rounded-xl flex items-center justify-center transition-colors',
                    choices.mediaTypes.includes(type.id) ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                  ]"
                >
                  <component :is="type.icon" class="w-6 h-6" />
                </div>
                <span class="text-sm font-semibold text-foreground">{{ type.label }}</span>
                <span class="text-xs text-muted-foreground leading-snug">{{ type.hint }}</span>
              </button>
            </div>

            <p v-if="choices.mediaTypes.length === 0" class="text-center text-sm text-amber-500">
              {{ $t('onboarding.interests.pickOne') }}
            </p>
          </section>

          <OnboardingImport v-else-if="step === 'import'" @imported="imported = true" />

          <section v-else-if="step === 'security'" class="flex flex-col gap-6">
            <header class="text-center space-y-2">
              <h2 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('onboarding.security.title') }}</h2>
              <p class="text-sm text-muted-foreground max-w-md mx-auto">
                {{ $t('onboarding.security.text') }}
              </p>
            </header>
            <div class="rounded-2xl border border-border bg-card p-5">
              <TwoFactorSetup @done="next" />
            </div>
          </section>

          <!-- In place of the step above when this server asks for two-factor away from home and
               this account has none: from outside, its sign-ins would only be told "wrong
               password", so say why now, while they're at home and can set it up. -->
          <section v-else-if="step === 'awayTwoFactor'" class="flex flex-col gap-6">
            <header class="text-center space-y-3">
              <div class="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                <ShieldAlert class="w-6 h-6" />
              </div>
              <h2 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('onboarding.awayTwoFactor.title') }}</h2>
              <p class="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
                {{ $t('onboarding.awayTwoFactor.text') }}
              </p>
            </header>
            <div class="rounded-2xl border border-border bg-card p-5">
              <TwoFactorSetup required-away @done="next" />
            </div>
            <p class="text-center text-xs text-muted-foreground">{{ $t('onboarding.awayTwoFactor.later') }}</p>
          </section>

          <section v-else-if="step === 'done'" class="flex flex-col items-center text-center gap-5">
            <div class="w-16 h-16 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <Check class="w-8 h-8" />
            </div>
            <div class="space-y-2">
              <h2 class="text-2xl font-bold tracking-tight text-foreground">{{ $t('onboarding.done.title') }}</h2>
              <p class="text-base text-muted-foreground max-w-md mx-auto leading-relaxed">
                {{ doneMessage }}
              </p>
            </div>
          </section>

          <div class="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              @click="back"
              :disabled="stepIndex === 0 || saving"
              class="h-11 px-3 sm:px-4 rounded-xl text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground hover:bg-muted transition disabled:opacity-0 disabled:pointer-events-none"
            >
              {{ $t('common.back') }}
            </button>

            <div class="flex items-center gap-2">
              <button
                v-if="step !== 'done'"
                type="button"
                @click="finish(true)"
                :disabled="saving"
                class="h-11 px-3 sm:px-4 rounded-xl text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground hover:bg-muted transition disabled:opacity-50"
              >
                {{ $t('common.skip') }}
              </button>
              <button
                type="button"
                @click="next"
                :disabled="saving || (step === 'interests' && choices.mediaTypes.length === 0)"
                class="h-11 px-4 sm:px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold whitespace-nowrap transition shadow-md shadow-primary/20 active:scale-95 disabled:opacity-50 flex items-center gap-2"
              >
                <Loader2 v-if="saving" class="w-4 h-4 animate-spin" />
                <span class="whitespace-nowrap">{{ nextLabel }}</span>
                <ArrowRight v-if="step !== 'done' && !saving" class="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ACCENT_OPTIONS, optionLabel, surfaceOptions } from '../constants/appearance';
import AppLogo from './AppLogo.vue';
import OptionTiles from './OptionTiles.vue';
import TwoFactorSetup from './TwoFactorSetup.vue';
import OnboardingImport from './OnboardingImport.vue';
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue';
import api from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useThemeStore } from '../stores/theme';
import { useCustomizationStore } from '../stores/customization';
import { useSaveStatus } from '../composables/useSaveStatus';
import { ALL_MEDIA_TYPES } from '../constants/media';
import { t, list, storedLanguageChoice } from '../i18n';
import {
  Headphones, FileImage, Book, Tv, Film, Sparkles,
  Check, ArrowRight, Loader2, Moon, Sun, ShieldAlert
} from '@lucide/vue';

const emit = defineEmits(['done']);

const authStore = useAuthStore();
const themeStore = useThemeStore();
const customizationStore = useCustomizationStore();
const save = useSaveStatus();

const serverName = computed(() => customizationStore.serverName || 'Plinthio');

// Whether this account will be refused away from home until it has two-factor (GET /auth/2fa).
// Until that answers, the general security step shows; the swap keeps the step count the same.
const twoFactorNeededAway = ref(false);
onMounted(async () => {
  try {
    const status = (await api.get('/auth/2fa')).data;
    twoFactorNeededAway.value = !!status.neededAway && !status.enabled;
  } catch (e) {
    // An older server, or offline: the general step is still right.
  }
});

// Accent color is offered to all users when allowed by the server admin.
const steps = computed(() => {
  const allowAccent = authStore.isAdmin || customizationStore.isCustomizationAllowed('accentColor');
  const security = twoFactorNeededAway.value ? 'awayTwoFactor' : 'security';
  return allowAccent
    ? ['welcome', 'theme', 'accent', 'interests', 'import', security, 'done']
    : ['welcome', 'theme', 'interests', 'import', security, 'done'];
});

const stepIndex = ref(0);
const step = computed(() => steps.value[stepIndex.value]);
const saving = ref(false);
// After an import on its step, moving on no longer reads as declining one.
const imported = ref(false);

const nextLabel = computed(() => {
  if (step.value === 'done') return t('onboarding.nav.startBrowsing');
  if (step.value === 'security' || step.value === 'awayTwoFactor' || (step.value === 'import' && !imported.value)) return t('onboarding.nav.notNow');
  return t('common.continue');
});

// An admin's pick here is the server's default, so it starts from that rather than from an
// accent of their own.
const startAccent = authStore.isAdmin
  ? customizationStore.accentTheme || 'zinc'
  : customizationStore.effectiveAccentTheme(authStore.user);
const choices = reactive({
  accent: startAccent,
  mediaTypes: [...(authStore.user?.preferences?.enabledMediaTypes || ALL_MEDIA_TYPES)]
});

// Light and dark are kept on the device (stores/theme.js) and apply as they're picked.
const shownMode = computed(() => (themeStore.isDark ? 'dark' : 'light'));
const themeOptions = computed(() => [
  { id: 'dark', label: t('setup.themes.dark.label'), icon: Moon },
  { id: 'light', label: t('setup.themes.light.label'), icon: Sun }
]);
const surfaceTiles = computed(() => surfaceOptions(themeStore.isDark));

const mediaOptions = computed(() => [
  { id: 'manga', icon: FileImage },
  { id: 'book', icon: Book },
  { id: 'audiobook', icon: Headphones },
  { id: 'movie', icon: Film },
  { id: 'show', icon: Tv },
  { id: 'anime', icon: Sparkles }
].map((m) => ({
  ...m,
  label: t(`onboarding.interests.types.${m.id}.label`),
  hint: t(`onboarding.interests.types.${m.id}.hint`)
})));

const doneMessage = computed(() => {
  const count = choices.mediaTypes.length;
  if (count === ALL_MEDIA_TYPES.length) return t('onboarding.done.everything');
  const labels = mediaOptions.value.filter(m => choices.mediaTypes.includes(m.id)).map(m => m.label);
  return t('onboarding.done.tuned', { list: list(labels) });
});

// Picking what's already showing keeps "match device", if that's how the device is set.
function selectTheme(id) {
  if (id !== shownMode.value) themeStore.setMode(id);
}

// Shown straight away; saved only when they finish.
function selectAccent(id) {
  choices.accent = id;
  customizationStore.accentPreview = id;
}
onBeforeUnmount(() => { customizationStore.accentPreview = null; });

function toggleMediaType(id) {
  const i = choices.mediaTypes.indexOf(id);
  if (i === -1) choices.mediaTypes.push(id);
  else choices.mediaTypes.splice(i, 1);
}

function back() {
  if (stepIndex.value > 0) stepIndex.value--;
}

function next() {
  if (step.value === 'done') return finish(false);
  stepIndex.value++;
}

// Saves only what was chosen here, so nothing set meanwhile on another device is undone. It
// closes without waiting for the save; if that fails, the welcome shows again next visit.
async function finish(skipped) {
  if (saving.value) return;
  saving.value = true;
  let saved = Promise.resolve();
  try {
    // Admins set the server's default accent, not a personal one. First, so the page doesn't
    // flash the old accent once onboarding closes.
    if (!skipped && authStore.isAdmin && choices.accent !== customizationStore.accentTheme) {
      try {
        await customizationStore.updateCustomization({ accentTheme: choices.accent });
      } catch (err) {
        console.error('Failed to save the server accent:', err);
      }
    }

    const patch = { onboardingComplete: true };
    if (!skipped) {
      // A skip shouldn't quietly narrow someone's Home to whatever was pre-selected.
      patch.enabledMediaTypes = [...choices.mediaTypes];
      const personalAccent = !authStore.isAdmin && customizationStore.isCustomizationAllowed('accentColor');
      if (personalAccent && choices.accent !== customizationStore.effectiveAccentTheme(authStore.user)) {
        patch.accentTheme = choices.accent;
      }
    }
    // A language picked on the sign-in page becomes the account's, unless it already has one.
    const deviceLanguage = storedLanguageChoice();
    if (!authStore.user?.preferences?.language && deviceLanguage && deviceLanguage !== 'auto') patch.language = deviceLanguage;

    saved = authStore.patchPreferences(patch, save.run);
  } finally {
    saving.value = false;
    emit('done');
  }
  await saved;
}
</script>
