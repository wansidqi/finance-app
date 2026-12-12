import { beforeAll, describe, expect, test } from "vitest";
import {
  TEST_GOOGLE_CLIENT_ID,
  installGoogleStub,
  makeGoogleIdToken,
  registerGoogleUser,
  setGoogleStubHttp500,
  setGoogleStubMalformed,
  resetGoogleStub,
} from "./google-stub";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
// Google's tokeninfo endpoint is stubbed (test/features/google-stub.ts): fake tokens
// look like "test:<sub>:<email>:<aud>:<verified>:<exp>".
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("authentication", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let query: typeof import("../../src/shared/db").query;
  let config: typeof import("../../src/shared/config").config;
  const stamp = Date.now();
  const email = `auth-${stamp}@example.com`;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
    installGoogleStub();
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    query = (await import("../../src/shared/db")).query;
    config = (await import("../../src/shared/config")).config;
    config.googleClientId = TEST_GOOGLE_CLIENT_ID;
  });

  async function call(method: string, path: string, body?: unknown, token?: string, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { ...extra };
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    const { HttpError } = await import("../../src/shared/errors");
    // As startServer does: an HttpError becomes its status.
    return api.handle(method, path, headers, body === undefined ? "" : JSON.stringify(body)).catch((err: unknown) => {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    });
  }

  /** POST /auth/google with a stub token for the given email/options. */
  async function google(body?: unknown) {
    return call("POST", "/auth/google", body ?? { idToken: makeGoogleIdToken(email) });
  }

  let token = "";
  let userId = "";

  test("google sign-in creates the account, normalises the email, and repeat sign-in is the same user", async () => {
    const r = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email.toUpperCase()), device: "test" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const body = r.body as { token: string; user: { id: string; email: string } };
    expect(body.user.email).toBe(email);
    token = body.token;
    userId = body.user.id;

    // The second sign-in with the same Google identity opens a new session for the same user.
    const again = await google();
    expect(again.status).toBe(200);
    const againBody = again.body as { token: string; user: { id: string } };
    expect(againBody.user.id).toBe(userId);
    expect(againBody.token).not.toBe(token);
    const linked = (await query("SELECT google_sub, password_hash FROM users WHERE id = ?", [userId])) as { google_sub: string; password_hash: string | null }[];
    expect(linked[0].google_sub).toBeTruthy();
    expect(linked[0].password_hash).toBeNull();
  });

  test("data routes need a session; with one they see only that user's rows", async () => {
    expect((await call("GET", "/assets")).status).toBe(401);
    expect((await call("GET", "/assets", undefined, "made-up")).status).toBe(401);
    expect((await call("GET", "/assets", undefined, undefined, { "x-user-id": "dev-user" })).status).toBe(401);
    const created = await call("POST", "/assets", { name: "Mine", category: "cash", amount: 10 }, token);
    expect(created.status).toBe(201);
    const list = await call("GET", "/assets", undefined, token);
    expect(list.status).toBe(200);
    expect((list.body as unknown[]).length).toBe(1);
    const owner = (await query("SELECT user_id FROM assets WHERE name = 'Mine' AND user_id = ?", [userId])) as unknown[];
    expect(owner.length).toBe(1);
    expect((await call("GET", "/zakat/nisab-states")).status).not.toBe(401);
    expect((await call("GET", "/auth/me", undefined, token)).body).toMatchObject({ id: userId, email });
  });

  test("an x-user-id header alone never authenticates (no dev bypass)", async () => {
    expect((await call("GET", "/assets", undefined, undefined, { "x-user-id": `dev-${stamp}` })).status).toBe(401);
    // With a session key the header is simply ignored.
    const r = await call("GET", "/auth/me", undefined, token, { "x-user-id": `dev-${stamp}` });
    expect(r.body).toMatchObject({ id: userId });
  });

  test("bad google tokens are 401: wrong audience, unverified email, expired, garbage, invalid email", async () => {
    expect((await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email, { aud: "bad" }) })).status).toBe(401);
    expect((await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email, { verified: false }) })).status).toBe(401);
    expect((await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email, { expired: true }) })).status).toBe(401);
    expect((await call("POST", "/auth/google", { idToken: "not-a-google-token" })).status).toBe(401);
    expect((await call("POST", "/auth/google", { idToken: makeGoogleIdToken("not-an-email") })).status).toBe(401);
    expect((await call("POST", "/auth/google", {})).status).toBe(401);
    expect((await call("POST", "/auth/google", { idToken: 42 })).status).toBe(401);
  });

  test("a tokeninfo outage or unparseable answer is 401, never a sign-in or a 500", async () => {
    setGoogleStubHttp500(true);
    try {
      expect((await google()).status).toBe(401);
    } finally {
      resetGoogleStub();
    }
    setGoogleStubMalformed(true);
    try {
      expect((await google()).status).toBe(401);
    } finally {
      resetGoogleStub();
    }
    expect((await google()).status).toBe(200);
  });

  test("google sign-in is 503 when GOOGLE_CLIENT_ID is not configured", async () => {
    const saved = config.googleClientId;
    config.googleClientId = "";
    try {
      expect((await google()).status).toBe(503);
    } finally {
      config.googleClientId = saved;
    }
  });

  test("options advertises google and no email code", async () => {
    const r = await call("GET", "/auth/options");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ google: true, email_code: false });
  });

  test("the legacy email/password/code/password endpoints are gone (404)", async () => {
    expect((await call("POST", "/auth/login", { email, password: "password123" })).status).toBe(404);
    expect((await call("POST", "/auth/register", { email, password: "password123" })).status).toBe(404);
    expect((await call("POST", "/auth/code", { email })).status).toBe(404);
    expect((await call("POST", "/auth/code/verify", { email, code: "123456" })).status).toBe(404);
    expect((await call("POST", "/auth/password", { new_password: "newpassword1" }, token)).status).toBe(404);
  });

  test("logout ends only that session; logout-others ends the rest", async () => {
    const second = (await registerGoogleUser(call, email)).token;
    const third = (await registerGoogleUser(call, email)).token;
    expect((await call("POST", "/auth/logout", undefined, second)).status).toBe(204);
    expect((await call("GET", "/auth/me", undefined, second)).status).toBe(401);
    expect((await call("GET", "/auth/me", undefined, third)).status).toBe(200);
    const r = await call("POST", "/auth/logout-others", undefined, token);
    expect((r.body as { signed_out: number }).signed_out).toBeGreaterThanOrEqual(1);
    expect((await call("GET", "/auth/me", undefined, third)).status).toBe(401);
    expect((await call("GET", "/auth/me", undefined, token)).status).toBe(200);
  });

  test("an expired session is refused", async () => {
    const t = (await registerGoogleUser(call, email)).token;
    const { sha256Hex } = await import("../../src/features/auth/auth.crypto");
    await query("UPDATE auth_sessions SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE token_hash = ?", [sha256Hex(t)]);
    expect((await call("GET", "/auth/me", undefined, t)).status).toBe(401);
  });

  test("google sign-in links to a pre-existing account with the same email, data intact", async () => {
    const legacyEmail = `legacy-${stamp}@example.com`;
    const legacyId = `u_legacy_${stamp}`;
    // A pre-Google password account: password_hash set, google_sub still NULL, and it owns data.
    await query("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)", [legacyId, legacyEmail, "scrypt$16384$8$1$deadbeef$deadbeef"]);
    await query("INSERT INTO assets (user_id, name, category) VALUES (?, 'Legacy stash', 'CASH')", [legacyId]);

    const r = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(legacyEmail) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const body = r.body as { token: string; user: { id: string; email: string } };
    expect(body.user.id).toBe(legacyId);
    expect(body.user.email).toBe(legacyEmail);

    const rows = (await query("SELECT google_sub, password_hash FROM users WHERE id = ?", [legacyId])) as { google_sub: string; password_hash: string }[];
    expect(rows[0].google_sub).toBeTruthy();
    expect(rows[0].password_hash).toBe("scrypt$16384$8$1$deadbeef$deadbeef"); // untouched by the link

    // The pre-existing data is still there and reachable with the Google session.
    const assets = (await call("GET", "/assets", undefined, body.token)).body as { name: string }[];
    expect(assets.map((a) => a.name)).toContain("Legacy stash");

    // And a repeat sign-in finds the account by google_sub.
    const again = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(legacyEmail) });
    expect((again.body as { user: { id: string } }).user.id).toBe(legacyId);
  });

  test("delete-account needs a google token matching the account", async () => {
    const delEmail = `del-${stamp}@example.com`;
    const session = await registerGoogleUser(call, delEmail);
    const someoneElse = `someone-${stamp}@example.com`;

    // No token at all, and a token for a different person (wrong sub AND wrong email): refused, account intact.
    expect((await call("POST", "/auth/delete-account", {}, session.token)).status).toBe(401);
    expect((await call("POST", "/auth/delete-account", { idToken: makeGoogleIdToken(someoneElse) }, session.token)).status).toBe(403);
    expect((await call("GET", "/auth/me", undefined, session.token)).status).toBe(200); // untouched
    expect((await call("POST", "/auth/delete-account", { idToken: makeGoogleIdToken(delEmail, { sub: "other-sub" }) }, session.token)).status).toBe(200); // verified email matches: the documented fallback
    expect((await call("GET", "/auth/me", undefined, session.token)).status).toBe(401);

    // The matching-sub case deletes too.
    const again = await registerGoogleUser(call, delEmail);
    expect(again.user.id).not.toBe(session.user.id);
    const r = await call("POST", "/auth/delete-account", { idToken: makeGoogleIdToken(delEmail) }, again.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await call("GET", "/auth/me", undefined, again.token)).status).toBe(401);
  });
});
