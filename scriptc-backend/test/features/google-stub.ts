// Shared Google ID-token stub for the integration suites.
//
// installGoogleStub() replaces globalThis.fetch with an interceptor for Google's
// tokeninfo endpoint (https://oauth2.googleapis.com/tokeninfo?id_token=...); every
// other URL is passed to the real fetch. Tests set config.googleClientId to
// TEST_GOOGLE_CLIENT_ID in beforeAll (and process.env.GOOGLE_CLIENT_ID for good
// measure), then sign in through POST /auth/google with tokens from
// makeGoogleIdToken().
//
// Fake idToken format (colon-separated, so sub and email must not contain ":"):
//
//   test:<sub>:<email>:<aud>:<verified>:<exp>
//
//   <aud>      "ok"   -> TEST_GOOGLE_CLIENT_ID (the configured audience)
//              "bad"  -> "some-other-client.apps.googleusercontent.com"
//              other  -> used verbatim as the aud claim
//   <verified> "verified"   -> email_verified: true
//              "unverified" -> email_verified: false
//   <exp>      "ok"      -> expires one hour from now
//              "expired" -> expired one hour ago
//
// Any id_token that is not in this format gets a 400 from the stub, like Google
// answers for a malformed token. setGoogleStubHttp500(true) makes every tokeninfo
// call fail with a 500; setGoogleStubMalformed(true) answers 200 with a body that
// is not JSON. resetGoogleStub() clears both. The issuer claim is
// "https://accounts.google.com" unless overridden via buildGoogleClaims().
//
// makeGoogleIdToken(email, opts) builds a token; the default sub is derived from
// the email, so signing in twice with the same email (and default options) is the
// same Google identity, exactly like a real repeat sign-in.

export const TEST_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";

const TOKENINFO = "https://oauth2.googleapis.com/tokeninfo";

export interface GoogleTokenOptions {
  /** Google subject claim. Defaults to a value derived from the email. */
  sub?: string;
  /** "ok" (default) = TEST_GOOGLE_CLIENT_ID, "bad" = some other client, or a literal aud. */
  aud?: string;
  /** email_verified claim. Default true. */
  verified?: boolean;
  /** Expired instead of valid. Default false. */
  expired?: boolean;
}

export function defaultSubForEmail(email: string): string {
  return "sub-" + email.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function makeGoogleIdToken(email: string, opts: GoogleTokenOptions = {}): string {
  const sub = opts.sub ?? defaultSubForEmail(email);
  const aud = opts.aud ?? "ok";
  const verified = opts.verified === false ? "unverified" : "verified";
  const exp = opts.expired === true ? "expired" : "ok";
  return ["test", sub, email, aud, verified, exp].join(":");
}

let http500 = false;
let malformed = false;

export function setGoogleStubHttp500(on: boolean): void {
  http500 = on;
}

export function setGoogleStubMalformed(on: boolean): void {
  malformed = on;
}

export function resetGoogleStub(): void {
  http500 = false;
  malformed = false;
}

export interface GoogleClaimsOverrides {
  iss?: string;
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  exp?: number;
}

/** The tokeninfo claims for a fake token, or null when the token is not in the fake format. */
export function claimsForToken(idToken: string): Record<string, unknown> | null {
  const parts = idToken.split(":");
  if (parts.length !== 6 || parts[0] !== "test") return null;
  const [, sub, email, audFlag, verifiedFlag, expFlag] = parts;
  if (sub === "" || email === "") return null;
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "https://accounts.google.com",
    aud: audFlag === "ok" ? TEST_GOOGLE_CLIENT_ID : audFlag === "bad" ? "some-other-client.apps.googleusercontent.com" : audFlag,
    sub,
    email,
    email_verified: verifiedFlag === "verified",
    exp: expFlag === "expired" ? now - 3600 : now + 3600,
    iat: now,
  };
}

/** Installs the fetch interceptor. Returns a function that restores the real fetch. */
export function installGoogleStub(): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.href : typeof (input as { url?: unknown } | null)?.url === "string" ? (input as { url: string }).url : "";
    if (!url.startsWith(TOKENINFO)) return original(input as never, init as never);
    if (http500) return new Response(JSON.stringify({ error: "internal" }), { status: 500, headers: { "content-type": "application/json" } });
    if (malformed) return new Response("this is not json", { status: 200, headers: { "content-type": "application/json" } });
    const idToken = new URL(url).searchParams.get("id_token") ?? "";
    const claims = claimsForToken(idToken);
    if (claims === null) {
      return new Response(JSON.stringify({ error: "invalid_token" }), { status: 400, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify(claims), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

export type GoogleCallFn = (method: string, path: string, body?: unknown, token?: string) => Promise<{ status: number; body?: unknown }>;

export interface GoogleSignedIn {
  token: string;
  user: { id: string; email: string };
}

/** Signs in (creating the account on first use) via POST /auth/google with a stub token for `email`. */
export async function registerGoogleUser(call: GoogleCallFn, email: string, opts?: GoogleTokenOptions): Promise<GoogleSignedIn> {
  const r = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email, opts) });
  if (r.status >= 300) throw new Error(`google sign-in for ${email} failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as GoogleSignedIn;
}

/** Convenience for suites that only need the session token. */
export async function registerGoogleToken(call: GoogleCallFn, email: string, opts?: GoogleTokenOptions): Promise<string> {
  return (await registerGoogleUser(call, email, opts)).token;
}
