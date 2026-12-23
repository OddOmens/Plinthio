// Navigation layout, as kept in preferences.navigation = { order, hidden, collapsed,
// topbar: { hidden } } and as an admin's defaults. Mirrors backend/src/services/navigation.js,
// which checks the shape again on save.
import { ALL_MEDIA_TYPES } from '../constants/media';

export const NAV_SECTIONS = ['browse', 'libraries', 'lists', 'collections', 'you'];
export const TOPBAR_TABS = ['all', ...ALL_MEDIA_TYPES, 'lists', 'live'];

export const DEFAULT_NAVIGATION = Object.freeze({
  order: NAV_SECTIONS,
  hidden: [],
  topbar: { hidden: [] }
});

const known = (list, allowed) => (Array.isArray(list) ? [...new Set(list.filter((id) => allowed.includes(id)))] : null);

/** Every section, in the saved order; sections the saved order doesn't know come last. */
export function sectionOrder(order) {
  return [...new Set([...(known(order, NAV_SECTIONS) || []), ...NAV_SECTIONS])];
}

/**
 * The layout in effect: the person's own while they may choose it, else the defaults.
 * Folded sections are always the person's own.
 */
export function effectiveNavigation(pref, defaults = DEFAULT_NAVIGATION, userCanChange = true) {
  const own = userCanChange && pref && typeof pref === 'object' ? pref : {};
  return {
    order: sectionOrder(known(own.order, NAV_SECTIONS) || defaults.order),
    hidden: known(own.hidden, NAV_SECTIONS) || known(defaults.hidden, NAV_SECTIONS) || [],
    collapsed: known(pref?.collapsed, NAV_SECTIONS) || [],
    topbar: { hidden: known(own.topbar?.hidden, TOPBAR_TABS) || known(defaults.topbar?.hidden, TOPBAR_TABS) || [] }
  };
}

/**
 * The whole object to save as preferences.navigation (it's replaced, not merged): what the
 * person has set themselves plus the change. Parts they never set stay unset, so they keep
 * following the admin's defaults.
 */
export function navigationPatch(current, change) {
  const cur = current && typeof current === 'object' ? current : {};
  const next = {};
  for (const key of ['order', 'hidden', 'collapsed']) {
    if (Array.isArray(cur[key])) next[key] = cur[key];
  }
  if (Array.isArray(cur.topbar?.hidden)) next.topbar = { hidden: cur.topbar.hidden };
  return { ...next, ...change };
}
