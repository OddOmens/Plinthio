import { ref, onUnmounted } from 'vue';

// Copy to the clipboard and say "Copied" for a moment. `copiedId` is which of several copy
// buttons was used. Resolves false when the browser refuses (no HTTPS, no permission): the
// fields are selectable, so people can still copy by hand.
export function useCopy(showFor = 2000) {
  const copiedId = ref('');
  let timer = null;

  async function copy(text, id = 'copy') {
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      console.warn('Could not copy:', err);
      return false;
    }
    copiedId.value = id;
    clearTimeout(timer);
    timer = setTimeout(() => { copiedId.value = ''; }, showFor);
    return true;
  }

  onUnmounted(() => clearTimeout(timer));
  return { copiedId, copy };
}
