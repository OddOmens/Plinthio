import { ref } from 'vue';

/**
 * The title page's metadata editor: the whole page (one title, or every entry of a series)
 * or a single volume or episode. After a save the page reloads in place, and follows a
 * series that was renamed, or a lone title that moved to another series, to its new address.
 */
export function useTitleMetadataEdit({ series, isSingle, mediaType, route, router, reload }) {
  const editorOpen = ref(false);
  const editorItem = ref(null);
  const editorIds = ref([]);

  function editPage() {
    const s = series.value;
    if (!s?.volumes?.length) return;
    // One title is edited as itself: the series editor would save its name as a series.
    if (isSingle.value) return editEntry(s.volumes[0]);
    const first = s.volumes[0];
    editorItem.value = {
      id: first.id,
      title: s.name,
      series: s.name,
      library_id: s.libraryId || first.library_id,
      media_type: mediaType.value,
      cover_path: first.cover_path,
      updated_at: first.updated_at
    };
    editorIds.value = s.volumes.map((v) => v.id);
    editorOpen.value = true;
  }

  function editEntry(entry) {
    if (!entry?.id) return;
    editorItem.value = entry;
    editorIds.value = [];
    editorOpen.value = true;
  }

  function closeEditor() {
    editorOpen.value = false;
  }

  // A series whose name was cleared is a set of separate titles now; the first one stands in.
  function goToSeries(name, ids) {
    router.replace(name
      ? { path: `/series/${encodeURIComponent(name)}`, query: route.query }
      : `/title/${ids[0]}`);
  }

  async function onApplied(result) {
    const seriesParam = route.params.seriesName;
    if (result?.mode === 'series' && seriesParam && result.series !== undefined && result.series !== seriesParam) {
      return goToSeries(result.series, result.ids);
    }
    const item = result?.item;
    // The page showed only this title, and it now lives elsewhere: follow it.
    if (item && seriesParam && isSingle.value && (item.series || null) !== seriesParam) {
      return router.replace(item.series
        ? { path: `/series/${encodeURIComponent(item.series)}`, query: route.query }
        : `/title/${item.id}`);
    }
    await reload();
  }

  return { editorOpen, editorItem, editorIds, editPage, editEntry, closeEditor, onApplied };
}
