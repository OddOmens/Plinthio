// Where a person's library opens: its page on the Libraries page, whatever kind it is.
export function libraryLink(library) {
  return { path: '/lists', query: { list: library.id } };
}

/** Whether the page open now shows this library, on the Lists page or as a shelf folder. */
export function isLibraryOpen(route, library) {
  const id = String(library.id);
  if (route.path === '/lists') return route.query.list === id;
  return route.path === '/' && route.query.collection === id;
}
