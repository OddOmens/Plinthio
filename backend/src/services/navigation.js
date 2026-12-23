// Navigation layout: which side bar sections show and in what order, which top bar tabs
// are hidden, and which sections someone has folded away. A person keeps theirs in
// preferences.navigation; an admin's defaults (and whether people may change them) live in
// the settings table. Mirrored on the frontend in src/utils/navConfig.js.
import { ALL_MEDIA_TYPES } from '../config/mediaTypes.js';
import { getSetting } from './settings.js';

export const NAV_SECTIONS = ['browse', 'libraries', 'lists', 'collections', 'you'];
export const TOPBAR_TABS = ['all', ...ALL_MEDIA_TYPES, 'lists', 'live'];
export const NAV_DEFAULTS_KEY = 'navigation_defaults';

const MAX_IDS = 50;

export class NavigationError extends Error {}

// Known ids only, each once, in the order given. Anything but a list of strings is an error,
// since it means the client sent the wrong shape rather than an id this server doesn't know.
function idList(value, allowed, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_IDS || !value.every((id) => typeof id === 'string')) {
    throw new NavigationError(`${field} must be a list of ids`);
  }
  return [...new Set(value.filter((id) => allowed.includes(id)))];
}

// The order always names every section, so one added later still has a place.
function fullOrder(order) {
  return [...new Set([...(order || []), ...NAV_SECTIONS])];
}

/** A person's preferences.navigation, cleaned. Throws NavigationError on a wrong shape. */
export function normalizeNavigationPref(value) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new NavigationError('navigation must be an object');
  }
  const out = {};
  const order = idList(value.order, NAV_SECTIONS, 'navigation.order');
  if (order) out.order = fullOrder(order);
  const hidden = idList(value.hidden, NAV_SECTIONS, 'navigation.hidden');
  if (hidden) out.hidden = hidden;
  const collapsed = idList(value.collapsed, NAV_SECTIONS, 'navigation.collapsed');
  if (collapsed) out.collapsed = collapsed;
  if (value.topbar !== undefined) {
    if (!value.topbar || typeof value.topbar !== 'object' || Array.isArray(value.topbar)) {
      throw new NavigationError('navigation.topbar must be an object');
    }
    out.topbar = { hidden: idList(value.topbar.hidden, TOPBAR_TABS, 'navigation.topbar.hidden') || [] };
  }
  return out;
}

export const BUILT_IN_DEFAULTS = Object.freeze({
  order: [...NAV_SECTIONS],
  hidden: [],
  topbar: { hidden: [] },
  userCanChange: true
});

/** The admin's defaults as sent to PUT /api/nav/defaults, cleaned. Throws NavigationError. */
export function normalizeNavigationDefaults(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new NavigationError('Navigation defaults must be an object');
  }
  if (value.userCanChange !== undefined && typeof value.userCanChange !== 'boolean') {
    throw new NavigationError('userCanChange must be true or false');
  }
  const pref = normalizeNavigationPref({ order: value.order, hidden: value.hidden, topbar: value.topbar });
  return {
    order: pref.order || [...NAV_SECTIONS],
    hidden: pref.hidden || [],
    topbar: { hidden: pref.topbar?.hidden || [] },
    userCanChange: value.userCanChange !== false
  };
}

const builtIn = () => ({ ...BUILT_IN_DEFAULTS, order: [...BUILT_IN_DEFAULTS.order], topbar: { hidden: [] } });

/** { defaults, stored }: stored is whether an admin has saved any. */
export async function loadNavigationDefaults(db) {
  const raw = await getSetting(db, NAV_DEFAULTS_KEY);
  if (!raw) return { defaults: builtIn(), stored: false };
  try {
    return { defaults: normalizeNavigationDefaults(JSON.parse(raw)), stored: true };
  } catch (e) {
    // A stored value this version can't read falls back rather than breaking every page.
    return { defaults: builtIn(), stored: false };
  }
}

/**
 * What a person's navigation looks like: their own choices when the admin lets them choose,
 * else the admin's defaults. Folded sections are always their own; folding hides nothing.
 */
export function effectiveNavigation(defaults, prefValue, { stored = false } = {}) {
  let pref = {};
  try {
    pref = normalizeNavigationPref(prefValue ?? null) || {};
  } catch (e) {
    pref = {};
  }
  const own = defaults.userCanChange ? pref : {};
  const source = defaults.userCanChange && (pref.order || pref.hidden || pref.topbar) ? 'user' : (stored ? 'admin' : 'default');
  return {
    order: own.order || defaults.order,
    hidden: own.hidden || defaults.hidden,
    collapsed: pref.collapsed || [],
    topbar: { hidden: own.topbar?.hidden || defaults.topbar.hidden },
    source
  };
}
