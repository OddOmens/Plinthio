// Navigation layout, as kept in preferences.navigation = { version, order, hidden, collapsed,
// topbar: { hidden } } and as an admin's defaults. Mirrors backend/src/services/navigation.js,
// which checks the shape again on save.
import { ALL_MEDIA_TYPES } from '../constants/media';

// 'libraries' is the person's own lists, smart lists and folders.
const NAV_SECTIONS = ['browse', 'libraries'];
const TOPBAR_TABS = ['all', ...ALL_MEDIA_TYPES, 'lists', 'live'];
// Up to 1.17.0 the sections were browse, libraries (then the admin's media folders), lists,
// collections and you; a layout saved without the version uses those meanings.
const NAV_VERSION = 2;
const LEGACY_PERSONAL = ['lists', 'collections'];

export const DEFAULT_NAVIGATION = Object.freeze({
  order: NAV_SECTIONS,
  hidden: [],
  topbar: { hidden: [] }
});

const known = (list, allowed) => (Array.isArray(list) ? [...new Set(list.filter((id) => allowed.includes(id)))] : null);

// Lists and collections are now the one libraries section, in the place of the first of them.
// Hidden only if both were; folded if either was, since folding hides nothing.
function fromLegacy(ids, kind) {
  if (!Array.isArray(ids)) return ids;
  if (kind === 'order') return ids.flatMap((id) => (id === 'browse' ? [id] : LEGACY_PERSONAL.includes(id) ? ['libraries'] : []));
  const personal = LEGACY_PERSONAL.filter((id) => ids.includes(id));
  const out = ids.filter((id) => id === 'browse');
  if (kind === 'hidden' ? personal.length === LEGACY_PERSONAL.length : personal.length) out.push('libraries');
  return out;
}

/** A saved preferences.navigation in the current shape (only the parts it sets). */
export function currentNavigation(pref) {
  if (!pref || typeof pref !== 'object') return {};
  if (pref.version === NAV_VERSION) return pref;
  const out = {};
  for (const key of ['order', 'hidden', 'collapsed']) {
    if (Array.isArray(pref[key])) out[key] = fromLegacy(pref[key], key);
  }
  if (pref.topbar) out.topbar = pref.topbar;
  return out;
}

/** Every section, in the saved order; sections the saved order doesn't know come last. */
export function sectionOrder(order) {
  return [...new Set([...(known(order, NAV_SECTIONS) || []), ...NAV_SECTIONS])];
}

/**
 * The layout in effect: the person's own while they may choose it, else the defaults.
 * Folded sections are always the person's own.
 */
export function effectiveNavigation(pref, defaults = DEFAULT_NAVIGATION, userCanChange = true) {
  const saved = currentNavigation(pref);
  const own = userCanChange ? saved : {};
  return {
    order: sectionOrder(known(own.order, NAV_SECTIONS) || defaults.order),
    hidden: known(own.hidden, NAV_SECTIONS) || known(defaults.hidden, NAV_SECTIONS) || [],
    collapsed: known(saved.collapsed, NAV_SECTIONS) || [],
    topbar: { hidden: known(own.topbar?.hidden, TOPBAR_TABS) || known(defaults.topbar?.hidden, TOPBAR_TABS) || [] }
  };
}

/**
 * The whole object to save as preferences.navigation (it's replaced, not merged): what the
 * person has set themselves plus the change. Parts they never set stay unset, so they keep
 * following the admin's defaults.
 */
export function navigationPatch(current, change) {
  const cur = currentNavigation(current);
  const next = { version: NAV_VERSION };
  for (const key of ['order', 'hidden', 'collapsed']) {
    if (Array.isArray(cur[key])) next[key] = cur[key];
  }
  if (Array.isArray(cur.topbar?.hidden)) next.topbar = { hidden: cur.topbar.hidden };
  return { ...next, ...change };
}
