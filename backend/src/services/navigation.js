// Navigation layout: which side bar sections show and in what order, which top bar tabs
// are hidden, and which sections someone has folded away. A person keeps theirs in
// preferences.navigation; an admin's defaults (and whether people may change them) live in
// the settings table. Mirrored on the frontend in src/utils/navConfig.js.
import { ALL_MEDIA_TYPES } from '../config/mediaTypes.js';
import { getSetting } from './settings.js';

// 'libraries' is the person's own lists, smart lists and folders.
export const NAV_SECTIONS = ['browse', 'libraries'];
export const TOPBAR_TABS = ['all', ...ALL_MEDIA_TYPES, 'lists', 'live'];
export const NAV_DEFAULTS_KEY = 'navigation_defaults';
// Saved with every layout. Up to 1.17.0 the sections were browse, libraries (then the admin's
// media folders), lists, collections and you, so a layout without it uses the old meanings.
export const NAV_VERSION = 2;

const MAX_IDS = 50;
const LEGACY_PERSONAL = ['lists', 'collections'];
const LEGACY_ONLY = [...LEGACY_PERSONAL, 'you'];

export class NavigationError extends Error {}

// Anything but a list of strings is an error, since it means the client sent the wrong shape
// rather than an id this server doesn't know.
function checkedList(value, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_IDS || !value.every((id) => typeof id === 'string')) {
    throw new NavigationError(`${field} must be a list of ids`);
  }
  return value;
}

const known = (ids, allowed) => [...new Set(ids.filter((id) => allowed.includes(id)))];

// The old lists and collections sections are now the one libraries section, in the place of
// the first of them; the old libraries and you sections are gone.
function fromLegacy(ids, kind) {
  if (kind === 'order') {
    return ids.flatMap((id) => {
      if (id === 'browse') return [id];
      return LEGACY_PERSONAL.includes(id) ? ['libraries'] : [];
    });
  }
  const out = ids.filter((id) => id === 'browse');
  const personal = LEGACY_PERSONAL.filter((id) => ids.includes(id));
  // Hidden only if both were, so nobody loses their lists; folded if either was, since
  // folding hides nothing.
  if (kind === 'hidden' ? personal.length === LEGACY_PERSONAL.length : personal.length) out.push('libraries');
  return out;
}

// A stored layout without the version is from before; one being saved is old only if it
// names a section that no longer exists (an older app, say).
function isLegacy(value, stored) {
  if (value.version === NAV_VERSION) return false;
  if (stored) return true;
  return [value.order, value.hidden, value.collapsed].some((ids) => Array.isArray(ids) && ids.some((id) => LEGACY_ONLY.includes(id)));
}

// The order always names every section, so one added later still has a place.
function fullOrder(order) {
  return [...new Set([...(order || []), ...NAV_SECTIONS])];
}

/**
 * A person's preferences.navigation, cleaned and in the current shape. Throws NavigationError
 * on a wrong shape. `stored` is for a value read back from the database.
 */
export function normalizeNavigationPref(value, { stored = false } = {}) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new NavigationError('navigation must be an object');
  }
  const legacy = isLegacy(value, stored);
  const ids = (kind) => {
    const list = checkedList(value[kind], `navigation.${kind}`);
    if (!list) return undefined;
    return known(legacy ? fromLegacy(list, kind) : list, NAV_SECTIONS);
  };
  const out = { version: NAV_VERSION };
  const order = ids('order');
  if (order) out.order = fullOrder(order);
  const hidden = ids('hidden');
  if (hidden) out.hidden = hidden;
  const collapsed = ids('collapsed');
  if (collapsed) out.collapsed = collapsed;
  if (value.topbar !== undefined) {
    if (!value.topbar || typeof value.topbar !== 'object' || Array.isArray(value.topbar)) {
      throw new NavigationError('navigation.topbar must be an object');
    }
    const tabs = checkedList(value.topbar.hidden, 'navigation.topbar.hidden');
    out.topbar = { hidden: tabs ? known(tabs, TOPBAR_TABS) : [] };
  }
  return out;
}

export const BUILT_IN_DEFAULTS = Object.freeze({
  order: [...NAV_SECTIONS],
  hidden: [],
  topbar: { hidden: [] },
  userCanChange: true
});

/** The admin's defaults as sent to PUT /api/nav/defaults (or stored), cleaned. Throws NavigationError. */
export function normalizeNavigationDefaults(value, { stored = false } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new NavigationError('Navigation defaults must be an object');
  }
  if (value.userCanChange !== undefined && typeof value.userCanChange !== 'boolean') {
    throw new NavigationError('userCanChange must be true or false');
  }
  const pref = normalizeNavigationPref(
    { version: value.version, order: value.order, hidden: value.hidden, topbar: value.topbar },
    { stored }
  );
  return {
    order: pref.order || [...NAV_SECTIONS],
    hidden: pref.hidden || [],
    topbar: { hidden: pref.topbar?.hidden || [] },
    userCanChange: value.userCanChange !== false
  };
}

/** The admin's defaults as kept in the settings table. */
export const storedNavigationDefaults = (defaults) => JSON.stringify({ ...defaults, version: NAV_VERSION });

const builtIn = () => ({ ...BUILT_IN_DEFAULTS, order: [...BUILT_IN_DEFAULTS.order], topbar: { hidden: [] } });

/** { defaults, stored }: stored is whether an admin has saved any. */
export async function loadNavigationDefaults(db) {
  const raw = await getSetting(db, NAV_DEFAULTS_KEY);
  if (!raw) return { defaults: builtIn(), stored: false };
  try {
    return { defaults: normalizeNavigationDefaults(JSON.parse(raw), { stored: true }), stored: true };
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
    pref = normalizeNavigationPref(prefValue ?? null, { stored: true }) || {};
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
