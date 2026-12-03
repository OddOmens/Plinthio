<template>
  <!-- Signing a TV in with the code it shows: enter the code, check which device it names,
       then approve or refuse it. Used on its own page (/link) and in Settings → Apps. -->
  <div class="flex flex-col gap-3">
    <p v-if="error" class="p-2.5 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2" role="alert">
      <AlertCircle class="w-4 h-4 flex-shrink-0" />
      <span>{{ error }}</span>
    </p>

    <form v-if="step === 'enter'" @submit.prevent="lookUp" class="flex flex-col sm:flex-row gap-2">
      <label :for="inputId" class="sr-only">{{ $t('link.code') }}</label>
      <input
        :id="inputId"
        ref="codeInput"
        :value="code"
        type="text"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        maxlength="12"
        placeholder="ABCD-2345"
        class="field flex-1 min-w-0 font-mono text-base tracking-widest uppercase"
        @input="onCodeInput"
      />
      <button type="submit" :disabled="busy || !codeComplete" class="btn btn-primary flex-shrink-0">
        <Loader2 v-if="busy" class="w-3.5 h-3.5 animate-spin" />
        {{ $t('common.continue') }}
      </button>
    </form>

    <div v-else-if="step === 'confirm'" class="flex flex-col gap-3">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
          <Tv class="w-5 h-5" />
        </div>
        <div class="min-w-0">
          <I18nT keypath="link.confirmTitle" tag="p" class="text-sm font-semibold text-foreground break-words">
            <template #device>{{ deviceLabel }}</template>
            <template #user><span class="font-mono">{{ authStore.user?.username }}</span></template>
          </I18nT>
          <p class="text-xs mt-0.5" :class="device.where === 'outside' ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-muted-foreground'">
            {{ $t(`link.where.${whereKey}`) }}
          </p>
        </div>
      </div>
      <p class="text-xs text-muted-foreground leading-relaxed">{{ $t('link.warning') }}</p>
      <div class="flex flex-wrap gap-2">
        <button type="button" :disabled="busy" class="btn btn-primary" @click="answer('approve')">
          <Loader2 v-if="busy" class="w-3.5 h-3.5 animate-spin" />
          {{ $t('link.approve') }}
        </button>
        <button type="button" :disabled="busy" class="btn btn-secondary" @click="answer('deny')">{{ $t('link.deny') }}</button>
      </div>
    </div>

    <div v-else class="flex flex-col gap-3" role="status">
      <p class="text-sm text-foreground flex items-start gap-2">
        <CheckCircle2 v-if="step === 'approved'" class="w-4 h-4 mt-0.5 text-emerald-500 flex-shrink-0" />
        <span>{{ step === 'approved' ? $t('link.approved', { device: deviceLabel }) : $t('link.denied') }}</span>
      </p>
      <div>
        <button type="button" class="btn btn-secondary" @click="startOver">{{ $t('link.another') }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, useId } from 'vue';
import { AlertCircle, CheckCircle2, Loader2, Tv } from '@lucide/vue';
import api from '../api/client';
import { useAuthStore } from '../stores/auth';
import { t } from '../i18n';
import I18nT from '../i18n/I18nT.vue';

const props = defineProps({
  // A code to start with, from a link the TV gave (/link?code=…). It is still checked and
  // confirmed like one typed by hand.
  initialCode: { type: String, default: '' }
});

const CODE_LENGTH = 8;
const authStore = useAuthStore();
const inputId = useId();
const codeInput = ref(null);

// enter → confirm → approved or denied
const step = ref('enter');
const code = ref('');
const device = ref({ deviceName: null, where: 'home' });
const busy = ref(false);
const error = ref('');

// Shown the way the TV shows it: capitals, in two groups of four.
function formatCode(raw) {
  const plain = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
  return plain.length > 4 ? `${plain.slice(0, 4)}-${plain.slice(4)}` : plain;
}

const codeComplete = computed(() => code.value.replace('-', '').length === CODE_LENGTH);
const deviceLabel = computed(() => device.value.deviceName || t('link.unnamedDevice'));
const whereKey = computed(() => (['home', 'tailscale', 'outside'].includes(device.value.where) ? device.value.where : 'outside'));

function onCodeInput(event) {
  code.value = formatCode(event.target.value);
  // Written back by hand: the field would otherwise keep characters the code dropped.
  event.target.value = code.value;
  error.value = '';
}

async function lookUp() {
  if (busy.value || !codeComplete.value) return;
  busy.value = true;
  error.value = '';
  try {
    const res = await api.post('/auth/device/lookup', { code: code.value });
    device.value = res.data;
    step.value = 'confirm';
  } catch (err) {
    error.value = err.response?.data?.error || t('link.failed');
  } finally {
    busy.value = false;
  }
}

// `what` is 'approve' or 'deny'. A code that ran out while this was open goes back to entry.
async function answer(what) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await api.post(`/auth/device/${what}`, { code: code.value });
    step.value = what === 'approve' ? 'approved' : 'denied';
  } catch (err) {
    error.value = err.response?.data?.error || t('link.failed');
    step.value = 'enter';
  } finally {
    busy.value = false;
  }
}

function startOver() {
  code.value = '';
  error.value = '';
  step.value = 'enter';
}

onMounted(() => {
  code.value = formatCode(props.initialCode);
  if (codeComplete.value) lookUp();
});
</script>
