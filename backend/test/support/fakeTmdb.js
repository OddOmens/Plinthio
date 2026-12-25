// Preloaded into a test server (NODE_OPTIONS=--import) so TMDB is answered from FAKE_TMDB, a
// JSON object of URL path → response body, and nothing leaves the machine.
const answers = JSON.parse(process.env.FAKE_TMDB || '{}');
const realFetch = globalThis.fetch;

globalThis.fetch = async (url, options) => {
  const { hostname, pathname } = new URL(String(url));
  if (hostname !== 'api.themoviedb.org' && hostname !== 'image.tmdb.org') return realFetch(url, options);
  const body = answers[pathname];
  return new Response(JSON.stringify(body || {}), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } });
};
