// Wire-format contract between this server and installed app builds.
//
// API_VERSION is the version of the API the server speaks; MIN_CLIENT_API_VERSION
// is the oldest app wire version it will still serve. Bump API_VERSION only on a
// breaking wire change (a removed/renamed field or route, changed semantics) —
// additive changes (new fields, new routes) do not bump it. When a breaking
// change lands, raise MIN_CLIENT_API_VERSION on the server only once a build
// that speaks the new version exists, and keep recovery routes (health, auth,
// seed-state, export, dev resets) reachable regardless: an old phone must still
// be able to sign in and copy its data down. Phase 1 is advisory only: nothing
// is rejected for a missing or old x-api-version header — installed phones that
// predate the header keep working untouched.
export const API_VERSION = 1;
export const MIN_CLIENT_API_VERSION = 1;

/** GET /health body. Additive fields only: old clients ignore the extras. */
export function healthPayload(): { ok: true; app: string; api_version: number; min_client_api_version: number } {
  return { ok: true, app: "finance-server", api_version: API_VERSION, min_client_api_version: MIN_CLIENT_API_VERSION };
}
