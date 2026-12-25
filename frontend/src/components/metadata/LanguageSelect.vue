<template>
  <div v-if="custom" class="flex gap-2">
    <input
      ref="inputEl"
      :id="id"
      :value="modelValue"
      :disabled="disabled"
      :placeholder="$t('metadata.edit.languageExample')"
      class="field flex-1 min-w-0"
      autocomplete="off"
      spellcheck="false"
      @input="$emit('update:modelValue', $event.target.value)"
    />
    <button type="button" class="btn btn-ghost flex-shrink-0" :disabled="disabled" @click="showList">
      {{ $t('editor.language.list') }}
    </button>
  </div>
  <select v-else ref="selectEl" :id="id" :value="selectValue" :disabled="disabled" class="field" @change="onChange">
    <option value="">{{ emptyLabel || $t('editor.language.notSet') }}</option>
    <option v-for="option in options" :key="option.code" :value="option.code">{{ option.label }}</option>
    <option :value="OTHER">{{ $t('editor.language.other') }}</option>
  </select>
</template>

<script setup>
import { ref, computed, nextTick } from 'vue';
import { languageName } from '../../i18n';

// A book's language as a list of common ones, with "Other…" for any other code.
const props = defineProps({
  modelValue: { type: String, default: '' },
  id: { type: String, default: undefined },
  disabled: { type: Boolean, default: false },
  emptyLabel: { type: String, default: '' }
});
const emit = defineEmits(['update:modelValue']);

const OTHER = '__other';
const COMMON = ['en', 'de', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'pt-BR', 'ja', 'ko', 'zh', 'ru', 'sv', 'da', 'no', 'fi', 'cs', 'tr', 'ar', 'he', 'hi'];

const custom = ref(false);
const inputEl = ref(null);
const selectEl = ref(null);
const value = computed(() => String(props.modelValue || '').trim());
const options = computed(() => {
  const codes = COMMON.some((code) => code.toLowerCase() === value.value.toLowerCase()) || !value.value
    ? COMMON
    : [value.value, ...COMMON];
  return codes
    .map((code) => ({ code, label: `${languageName(code)} (${code})` }))
    .sort((a, b) => a.label.localeCompare(b.label));
});
const selectValue = computed(() => options.value.find((o) => o.code.toLowerCase() === value.value.toLowerCase())?.code || value.value);

function onChange(event) {
  if (event.target.value === OTHER) {
    custom.value = true;
    event.target.value = selectValue.value;
    nextTick(() => inputEl.value?.focus());
    return;
  }
  emit('update:modelValue', event.target.value);
}

function showList() {
  custom.value = false;
  nextTick(() => selectEl.value?.focus());
}
</script>
