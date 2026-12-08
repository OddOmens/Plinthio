import api from '../api/client';
import { useDialogStore } from '../stores/dialog';
import { t } from '../i18n';

// Hiding a whole series or everything by an author, for this account only (POST /hidden/…).
// Each asks first, since it can take many titles away at once; Settings → Hidden undoes it.
// Resolves true once hidden.
export function useHiding() {
  const dialog = useDialogStore();

  async function hide(kind, name) {
    if (!name) return false;
    const ok = await dialog.confirm({
      title: t(`shelf.hiding.${kind}.confirmTitle`, { name }),
      message: t(`shelf.hiding.${kind}.confirmMessage`, { name }),
      confirmText: t('shelf.hiding.confirm')
    });
    if (!ok) return false;
    try {
      await api.post(`/hidden/${kind === 'series' ? 'series' : 'authors'}`, { name });
      return true;
    } catch (err) {
      dialog.alert(err.response?.data?.error || t('shelf.hiding.failed'));
      return false;
    }
  }

  return {
    hideSeries: (name) => hide('series', name),
    hideAuthor: (name) => hide('author', name)
  };
}
