<template>
  <div class="relative flex-shrink-0" ref="rootEl" @keydown="onKeydown">
    <button
      ref="triggerEl"
      type="button"
      @click="open = !open"
      :class="[
        showLabel
          ? 'h-10 pl-1.5 pr-2.5 rounded-xl flex items-center gap-2 text-muted-foreground hover:text-foreground hover:bg-muted/70'
          : 'w-9 h-9 sm:w-9.5 sm:h-9.5 rounded-full flex items-center justify-center hover:ring-2 hover:ring-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/50',
        open && (showLabel ? 'bg-muted/70 text-foreground' : 'ring-2 ring-primary/50'),
        'active:scale-95 transition flex-shrink-0'
      ]"
      :title="$t('nav.account.menuTitle', { name: authStore.user?.username || '' })"
      :aria-label="menuLabel"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
    >
      <UserAvatar :user="authStore.user" class="w-8 h-8 shadow-xs" />
      <span v-if="showLabel" :class="labelClass" class="text-sm font-medium text-foreground max-w-[100px] truncate">
        {{ authStore.user?.username }}
      </span>
      <ChevronDown v-if="showLabel" class="w-4 h-4 transition-transform flex-shrink-0" :class="open ? 'rotate-180' : ''" />
    </button>

    <Transition
      enter-active-class="transition duration-100 ease-out"
      enter-from-class="opacity-0 scale-95"
      enter-to-class="opacity-100 scale-100"
      leave-active-class="transition duration-75 ease-in"
      leave-from-class="opacity-100 scale-100"
      leave-to-class="opacity-0 scale-95"
    >
      <div
        v-if="open"
        :class="popoverClass"
        class="absolute z-50 w-72 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl border border-border bg-card shadow-lg shadow-black/5 py-2"
      >
        <div class="px-3.5 py-2.5 border-b border-border mb-1 flex items-center gap-3">
          <UserAvatar :user="authStore.user" class="w-9 h-9" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-foreground truncate">{{ authStore.user?.username }}</p>
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-xs text-muted-foreground capitalize">{{ roleLabel }}</span>
              <span
                v-if="expirationLabel"
                class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-medium"
                :title="$t('nav.account.expires', { date: d(authStore.user.expires_at, DATE_TIME) })"
              >
                {{ expirationLabel }}
              </span>
            </div>
          </div>
        </div>

        <div :id="menuId" ref="menuEl" role="menu" :aria-label="menuLabel">
          <template v-for="(group, g) in groups" :key="group.id">
            <div v-if="g > 0" role="separator" class="border-t border-border my-1"></div>

            <div v-if="group.id === 'theme'" role="group" :aria-label="$t('nav.menu.theme')" class="px-2.5 py-1.5">
              <div class="flex gap-1 p-1 rounded-lg bg-muted/60 border border-border">
                <button
                  v-for="mode in themeModes"
                  :key="mode.id"
                  type="button"
                  role="menuitemradio"
                  tabindex="-1"
                  :aria-checked="themeStore.mode === mode.id"
                  @click="themeStore.setMode(mode.id)"
                  :class="[
                    'flex-1 h-9 px-2 rounded-md flex items-center justify-center gap-1.5 whitespace-nowrap text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    themeStore.mode === mode.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  ]"
                >
                  <component :is="mode.icon" class="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                  <span>{{ mode.label }}</span>
                </button>
              </div>
            </div>

            <template v-else>
              <component
                v-for="item in group.items"
                :key="item.id"
                :is="item.external ? 'a' : 'button'"
                role="menuitem"
                tabindex="-1"
                v-bind="item.external ? { href: item.href, target: '_blank', rel: 'noopener noreferrer' } : { type: 'button' }"
                @click="choose(item)"
                :class="[ITEM_CLASS, item.danger ? 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10' : 'text-foreground hover:bg-muted/70 focus-visible:bg-muted/70']"
              >
                <component :is="item.icon" class="w-[18px] h-[18px] flex-shrink-0" :class="item.danger ? '' : 'text-muted-foreground'" aria-hidden="true" />
                <span class="flex-1 text-left whitespace-nowrap">{{ item.label }}</span>
                <span v-if="item.badge" class="min-w-[1.25rem] h-5 px-1 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold flex items-center justify-center">
                  {{ item.badge }}
                </span>
              </component>
            </template>
          </template>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted, useId } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useThemeStore } from '../stores/theme';
import { THEME_MODE_OPTIONS } from '../constants/appearance';
import UserAvatar from './UserAvatar.vue';
import { ChevronDown, HelpCircle, Settings, ShieldCheck, LogOut, Bug, Tv } from '@lucide/vue';
import { PERSONAL_PAGES, PODCASTS_PAGE } from '../composables/useNavItems';
import { reportProblemUrl, serverVersion } from '../utils/reportProblem';
import api from '../api/client';
import { t, te, d } from '../i18n';

const props = defineProps({
  showLabel: { type: Boolean, default: true },
  labelClass: { type: String, default: 'hidden sm:inline' },
  // Where the popover should anchor relative to the trigger button
  placement: { type: String, default: 'bottom-end' } // 'bottom-end' | 'top-start'
});

const ITEM_CLASS = 'w-full h-11 px-3.5 text-sm font-medium transition flex items-center gap-3 focus:outline-none';

const router = useRouter();
const authStore = useAuthStore();
const themeStore = useThemeStore();

const open = ref(false);
const rootEl = ref(null);
const triggerEl = ref(null);
const menuEl = ref(null);
const menuId = useId();
const reportUrl = ref('');
const pendingRequests = ref(0);
// Which item gets focus when the menu opens: ArrowUp on the button starts from the last one.
let focusStart = 0;

const menuLabel = computed(() => t('nav.account.menuLabel', { name: authStore.user?.username || t('nav.account.someone') }));

// Each time the menu opens: the problem report names the page it was seen on, and admins and
// editors see how many requests are waiting.
watch(open, (isOpen) => {
  if (!isOpen) return;
  const start = focusStart;
  focusStart = 0;
  nextTick(() => focusItem(start));
  if (authStore.isAdmin) {
    serverVersion().then((version) => { reportUrl.value = reportProblemUrl(version); });
  }
  if (authStore.isEditor) {
    api.get('/requests/pending-count')
      .then((res) => { pendingRequests.value = res.data.count || 0; })
      .catch(() => { /* badge only */ });
  }
});

// Light and dark here are the same device setting as in Settings → Appearance, so choosing one
// keeps "match device" on offer rather than quietly dropping it.
const themeModes = computed(() => THEME_MODE_OPTIONS.map((opt) => ({
  id: opt.id,
  icon: opt.icon,
  label: opt.id === 'system' ? t('nav.menu.system') : opt.label
})));

const personalPage = Object.fromEntries(PERSONAL_PAGES.map((p) => [p.id, p]));
// The page labels are getters, so reading them inside the computed keeps them in the current language.
const menuEntry = (p, extra = {}) => ({ id: p.id, icon: p.icon, label: p.label, to: p.to, ...extra });

const groups = computed(() => {
  const showPending = authStore.isEditor && pendingRequests.value > 0;
  return [
    {
      id: 'places',
      items: [
        menuEntry(personalPage.downloads),
        menuEntry(personalPage.requests, {
          to: showPending ? '/requests?scope=all' : personalPage.requests.to,
          badge: showPending ? pendingRequests.value : 0
        }),
        { id: 'docs', icon: HelpCircle, label: t('nav.menu.docs'), to: '/docs' },
        { id: 'link', icon: Tv, label: t('devices.link.title'), to: '/link' },
        menuEntry(personalPage.stats),
        menuEntry(personalPage.recap),
        authStore.isEditor && menuEntry(PODCASTS_PAGE),
        // Admins run the server, so bug reports come from them; the link pre-fills the GitHub
        // form with the version and browser.
        authStore.isAdmin && { id: 'report', icon: Bug, label: t('nav.menu.reportProblem'), external: true, href: reportUrl.value }
      ].filter(Boolean)
    },
    { id: 'theme' },
    {
      id: 'manage',
      items: [
        { id: 'settings', icon: Settings, label: t('common.settings'), to: '/settings' },
        authStore.isAdmin && { id: 'admin', icon: ShieldCheck, label: t('common.admin'), to: '/admin' }
      ].filter(Boolean)
    },
    {
      id: 'session',
      items: [{ id: 'logout', icon: LogOut, label: t('nav.menu.logOut'), danger: true, action: () => authStore.logout() }]
    }
  ];
});

const expirationLabel = computed(() => {
  const expiresAt = authStore.user?.expires_at;
  if (!expiresAt) return null;
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return t('nav.account.expired');
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (days <= 1) {
    const hours = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60)));
    return t('nav.account.hoursLeft', { count: hours });
  }
  return t('nav.account.daysLeft', { count: days });
});

// The same fields toLocaleString() shows, in the reader's language.
const DATE_TIME = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' };

// Shown lower-case and capitalised by CSS.
const roleLabel = computed(() => {
  const role = authStore.user?.role;
  return role && te(`nav.roles.${role}`) ? t(`nav.roles.${role}`) : role;
});

const popoverClass = computed(() => {
  return props.placement === 'top-start'
    ? 'bottom-full left-0 mb-2 origin-bottom-left'
    : 'top-full right-0 mt-2 origin-top-right';
});

function choose(item) {
  open.value = false;
  if (item.external) return;
  if (item.action) item.action();
  else router.push(item.to);
}

function menuItems() {
  return menuEl.value ? [...menuEl.value.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')] : [];
}

function focusItem(index) {
  const items = menuItems();
  if (!items.length) return;
  items[(index + items.length) % items.length].focus();
}

function close({ refocus = false } = {}) {
  open.value = false;
  if (refocus) triggerEl.value?.focus();
}

// The menu pattern: arrows move between items (left and right within the light/dark choice),
// Escape closes and returns to the button, Tab closes and moves on.
function onKeydown(e) {
  if (!open.value) {
    if (e.target === triggerEl.value && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      focusStart = e.key === 'ArrowUp' ? -1 : 0;
      open.value = true;
    }
    return;
  }
  const items = menuItems();
  const index = items.indexOf(document.activeElement);
  const radios = items.filter((el) => el.getAttribute('role') === 'menuitemradio');
  const radioIndex = radios.indexOf(document.activeElement);
  switch (e.key) {
    case 'Escape':
      // Only the menu closes, not a drawer or dialog it sits in.
      e.stopPropagation();
      close({ refocus: true });
      break;
    case 'Tab':
      close();
      return;
    case 'ArrowDown':
      focusItem(index + 1);
      break;
    case 'ArrowUp':
      focusItem(index < 0 ? -1 : index - 1);
      break;
    case 'Home':
      focusItem(0);
      break;
    case 'End':
      focusItem(-1);
      break;
    case 'ArrowRight':
    case 'ArrowLeft':
      if (radioIndex < 0) return;
      radios[(radioIndex + (e.key === 'ArrowRight' ? 1 : -1) + radios.length) % radios.length].focus();
      break;
    default:
      return;
  }
  e.preventDefault();
}

function handleClickOutside(e) {
  if (rootEl.value && !rootEl.value.contains(e.target)) {
    open.value = false;
  }
}

onMounted(() => document.addEventListener('click', handleClickOutside));
onUnmounted(() => document.removeEventListener('click', handleClickOutside));
</script>
