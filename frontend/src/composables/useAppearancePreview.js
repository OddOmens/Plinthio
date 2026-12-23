import { ref } from 'vue';

// The live preview beside Admin → Appearance and Settings → Appearance: which screen it shows,
// and the option under the pointer, shown in place of the saved one until the pointer leaves.
export function useAppearancePreview(initialView = 'shelf') {
  const view = ref(initialView);
  const hovered = ref({});

  // `id` undefined: the pointer left, so the saved value shows again.
  function hover(field, id, previewView) {
    const next = { ...hovered.value };
    if (id === undefined) delete next[field];
    else {
      next[field] = id;
      if (previewView) view.value = previewView;
    }
    hovered.value = next;
  }

  const pick = (field, saved) => hovered.value[field] ?? saved;

  return { view, hover, pick };
}
