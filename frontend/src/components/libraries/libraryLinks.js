// Where a person's library opens: its page under Lists, whatever kind it is. A folder made on
// the shelf has no category, so it opens under the mixed tab.
export function libraryLink(library) {
  return { path: '/lists', query: { category: library.category || 'mixed', list: library.id } };
}

/** Whether the page open now shows this library, on the Lists page or as a shelf folder. */
export function isLibraryOpen(route, library) {
  const id = String(library.id);
  if (route.path === '/lists') return route.query.list === id;
  return route.path === '/' && route.query.collection === id;
}
