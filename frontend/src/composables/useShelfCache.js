// What the shelf last showed, kept for the whole session rather than one visit, so Back from
// a title paints the shelf (and the rows above it) at once and can restore the scroll
// position. Everything is refetched right after; this only fills the first frame.
// Tied to one account: another sign-in starts empty.
const VIEW_LIMIT = 8;

let owner = null;
let views = new Map();
let genres = new Map();
const rows = { continueItems: null, homeShelves: null };

function forUser(userId) {
  if (owner !== userId) {
    owner = userId;
    views = new Map();
    genres = new Map();
    rows.continueItems = null;
    rows.homeShelves = null;
  }
}

export function useShelfCache(userId) {
  forUser(userId ?? null);
  return {
    getView: (key) => views.get(key),
    // Least recently shown goes first once the limit is reached.
    setView(key, value) {
      views.delete(key);
      views.set(key, value);
      if (views.size > VIEW_LIMIT) views.delete(views.keys().next().value);
    },
    genres,
    rows
  };
}
