<template>
  <Teleport to="body">
    <div @keydown.escape.stop="emit('close')">
      <FeatureModal :title="$t('navigation.libraries.renameTitle')" @close="emit('close')">
        <form :id="formId" class="flex flex-col gap-4" @submit.prevent="submit">
          <label class="flex flex-col gap-1 text-xs font-medium text-foreground">
            {{ $t('navigation.libraries.name') }}
            <input ref="nameEl" v-model="name" type="text" maxlength="200" required :class="inputClass" />
          </label>
          <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
        </form>

        <template #footer>
          <button type="button" :class="secondaryBtn" @click="emit('close')">{{ $t('common.cancel') }}</button>
          <button type="submit" :form="formId" :class="primaryBtn" :disabled="saving || !name.trim()">{{ $t('common.save') }}</button>
        </template>
      </FeatureModal>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, nextTick, onMounted, onBeforeUnmount, useId } from 'vue';
import api from '../../api/client';
import { useNavStore } from '../../stores/nav';
import FeatureModal from '../features/FeatureModal.vue';
import { inputClass, primaryBtn, secondaryBtn } from '../features/ui';
import { t } from '../../i18n';

const props = defineProps({
  library: { type: Object, required: true }
});
const emit = defineEmits(['close']);

const navStore = useNavStore();
const formId = useId();
const name = ref(props.library.name || '');
const nameEl = ref(null);
const saving = ref(false);
const error = ref('');
const returnFocus = document.activeElement;

async function submit() {
  const value = name.value.trim();
  if (!value || saving.value) return;
  if (value === props.library.name) {
    emit('close');
    return;
  }
  saving.value = true;
  error.value = '';
  try {
    await api.put(`/collections/${props.library.id}`, { name: value });
    await navStore.changed();
    emit('close');
  } catch (err) {
    error.value = err.response?.data?.error || t('navigation.libraries.errors.rename');
  } finally {
    saving.value = false;
  }
}

onMounted(() => nextTick(() => {
  nameEl.value?.focus();
  nameEl.value?.select();
}));
onBeforeUnmount(() => { if (returnFocus?.isConnected) returnFocus.focus(); });
</script>
