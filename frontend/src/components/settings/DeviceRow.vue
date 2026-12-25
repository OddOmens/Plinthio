<template>
  <!-- One signed-in device: what it is, where it was last used from, and its actions.
       Settings → Devices and the user dialog in Admin → Users. -->
  <li class="px-4 sm:px-5 py-3 flex flex-wrap items-start gap-x-3 gap-y-2">
    <span class="w-9 h-9 rounded-lg bg-muted text-muted-foreground flex items-center justify-center flex-shrink-0" aria-hidden="true">
      <component :is="icon" class="w-4 h-4" />
    </span>

    <div class="min-w-0 flex-1 basis-48">
      <form v-if="editing" class="flex flex-col gap-1.5" @submit.prevent="save">
        <label :for="inputId" class="sr-only">{{ $t('devices.row.nameLabel') }}</label>
        <div class="flex flex-wrap items-center gap-2">
          <input
            :id="inputId"
            ref="inputEl"
            v-model="draft"
            maxlength="40"
            autocomplete="off"
            :placeholder="device.description"
            :aria-describedby="`${inputId}-hint`"
            class="field flex-1 min-w-[10rem]"
            @keydown.esc.prevent.stop="cancel"
          />
          <button type="submit" :disabled="saving" class="btn btn-primary">{{ $t('common.save') }}</button>
          <button type="button" class="btn btn-secondary" @click="cancel">{{ $t('common.cancel') }}</button>
        </div>
        <p :id="`${inputId}-hint`" class="text-[12px] text-muted-foreground leading-relaxed">{{ $t('devices.row.nameHint') }}</p>
      </form>
      <template v-else>
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{{ title }}</span>
          <span v-if="device.current" class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/15 text-primary whitespace-nowrap">{{ $t('devices.row.thisDevice') }}</span>
        </p>
        <p v-if="device.name" class="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{{ device.description }}</p>
      </template>
      <p class="text-[12px] text-muted-foreground mt-0.5 leading-relaxed">
        <template v-for="(part, i) in details" :key="part.key">
          <span v-if="i > 0" aria-hidden="true"> · </span>
          <span :title="part.title">{{ part.text }}</span>
        </template>
      </p>
      <p v-if="device.ip" class="text-[11px] font-mono text-muted-foreground/80 mt-0.5 [overflow-wrap:anywhere]">{{ device.ip }}</p>
    </div>

    <div v-if="!editing" class="flex flex-wrap items-center gap-2 ml-auto">
      <button
        v-if="rename"
        ref="renameEl"
        type="button"
        class="btn btn-secondary h-8"
        :aria-label="$t('devices.row.renameLabel', { device: title })"
        @click="startEditing"
      >
        <Pencil class="w-3.5 h-3.5" aria-hidden="true" />
        {{ $t('devices.row.rename') }}
      </button>
      <button
        v-if="signOut"
        type="button"
        data-sign-out
        :disabled="busy"
        class="btn btn-danger h-8"
        :aria-label="$t('devices.row.signOutLabel', { device: title })"
        @click="signOut($event.currentTarget)"
      >
        <LogOut class="w-3.5 h-3.5" aria-hidden="true" />
        {{ $t('devices.row.signOut') }}
      </button>
    </div>
  </li>
</template>

<script setup>
import { ref, computed, nextTick, useId } from 'vue';
import { Globe, Smartphone, Tablet, Tv, Monitor, Server, MonitorSmartphone, Pencil, LogOut } from '@lucide/vue';
import { t, locale } from '../../i18n';
import { formatRelative, formatFullDateTime, parseServerDate } from '../../utils/settingsFormat';

const props = defineProps({
  // A session from GET /auth/sessions or /users/:id/sessions.
  device: { type: Object, required: true },
  // async (name) => true when saved; left out, the device can't be renamed here.
  rename: { type: Function, default: null },
  // (button) => void, given the button so focus can go back to it.
  signOut: { type: Function, default: null },
  busy: { type: Boolean, default: false }
});

const CLIENT_ICONS = {
  'ios-app': Smartphone,
  'android-app': Smartphone,
  'tv-app': Tv,
  'desktop-app': Monitor,
  'server-app': Server,
  other: MonitorSmartphone
};

// A browser's description says what it runs on ("Safari on iPhone"), which tells more than a globe.
function browserIcon(description) {
  if (/iPad/.test(description)) return Tablet;
  if (/\bTV\b|Chromecast/.test(description)) return Tv;
  if (/iPhone|Android/.test(description)) return Smartphone;
  return Globe;
}

const icon = computed(() => (props.device.client === 'browser'
  ? browserIcon(props.device.description || '')
  : CLIENT_ICONS[props.device.client] || MonitorSmartphone));

const title = computed(() => props.device.name || props.device.description);

const VIAS = ['password', 'two-factor', 'code', 'setup'];
const NETWORKS = ['home', 'tailscale', 'outside'];

// Always in the past: a server clock a little ahead mustn't read "in 1 minute".
function ago(value) {
  const at = parseServerDate(value)?.getTime();
  return formatRelative(value, Math.max(Date.now(), Number.isFinite(at) ? at : 0));
}

const details = computed(() => {
  const d = props.device;
  const parts = [];
  if (NETWORKS.includes(d.network)) parts.push({ key: 'where', text: t(`devices.row.where.${d.network}`) });
  const when = ago(d.createdAt);
  if (when) {
    parts.push({
      key: 'signed-in',
      text: t(`devices.row.via.${VIAS.includes(d.via) ? d.via : 'unknown'}`, { when }),
      title: formatFullDateTime(d.createdAt)
    });
  }
  // The current device's activity is written every few minutes, so it would read "4 minutes ago".
  if (d.current) parts.push({ key: 'active', text: t('devices.row.activeNow') });
  else if (d.lastSeenAt) parts.push({ key: 'active', text: t('devices.row.active', { when: ago(d.lastSeenAt) }), title: formatFullDateTime(d.lastSeenAt) });
  // Some languages put the time first ("vor 3 Tagen …"), and the line shouldn't start lower-case.
  if (parts[0]) parts[0].text = parts[0].text.charAt(0).toLocaleUpperCase(locale.value) + parts[0].text.slice(1);
  return parts;
});

const inputId = useId();
const editing = ref(false);
const draft = ref('');
const saving = ref(false);
const inputEl = ref(null);
const renameEl = ref(null);

async function startEditing() {
  draft.value = props.device.name || '';
  editing.value = true;
  await nextTick();
  inputEl.value?.focus();
  inputEl.value?.select();
}

async function stopEditing() {
  editing.value = false;
  await nextTick();
  renameEl.value?.focus();
}

function cancel() {
  stopEditing();
}

async function save() {
  if (saving.value) return;
  saving.value = true;
  try {
    if (await props.rename(draft.value.trim())) stopEditing();
  } finally {
    saving.value = false;
  }
}
</script>
