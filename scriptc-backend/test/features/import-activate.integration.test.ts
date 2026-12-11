import { beforeAll, describe, expect, test, vi } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/features/hostile-http.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

// POST /api/import/activate: the idempotent empty-account latch flip for device-mode
// retirement onboarding. Same session auth as the other /api/import routes (no dev-reset
// secret), no body required, and the response is the GET /seed-state shape.

d("POST /import/activate flips the seed latch idempotently", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let token = "";

  /** Like startServer: an HttpError is its status, anything else is a 500. */
  async function call(method: string, path: string, body?: unknown, tok?: string) {
    const headers: Record<string, string> = {};
    if (tok !== undefined) headers.authorization = `Bearer ${tok}`;
    const { HttpError } = await import("../../src/shared/errors");
    const raw = body === undefined ? "" : JSON.stringify(body);
    return api.handle(method, path, headers, raw, {}).catch((err: unknown) => {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      return { status: 500, body: { error: String(err) } };
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.MAIL_PROVIDER = "console";
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    (await import("../../src/shared/config")).config.mailProvider = "console";
    vi.spyOn(console, "log").mockImplementation(() => {});
    const reg = await call("POST", "/auth/register", { email: `activate-${Date.now()}@example.com`, password: "password123" });
    expect(reg.status, JSON.stringify(reg.body)).toBe(201);
    token = (reg.body as { token: string }).token;
  });

  test("fresh account: unseeded, activate flips it, re-activate changes nothing, unauthenticated is 401", async () => {
    // Fresh account starts unseeded, in the exact seed-state shape.
    const before = await call("GET", "/import/seed-state", undefined, token);
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ seeded: false, source_id: null, seeded_at: null });

    // First activate ({} body, no dev-reset secret header): latch flips, source stays NULL.
    const first = await call("POST", "/import/activate", {}, token);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const firstBody = first.body as { seeded: unknown; source_id: unknown; seeded_at: unknown };
    expect(Object.keys(firstBody).sort()).toEqual(["seeded", "seeded_at", "source_id"]);
    expect(firstBody.seeded).toBe(true);
    expect(firstBody.source_id).toBeNull();
    expect(typeof firstBody.seeded_at).toBe("string");
    expect(firstBody.seeded_at).not.toBe("");

    // seed-state now reports the same row.
    const after = await call("GET", "/import/seed-state", undefined, token);
    expect(after.status).toBe(200);
    expect(after.body).toEqual(firstBody);

    // Second activate (empty body this time): still 200, same seeded_at, not a 409.
    const second = await call("POST", "/import/activate", undefined, token);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body).toEqual(firstBody);

    // Unauthenticated activate is refused by the session auth, like every /import route.
    const anon = await call("POST", "/import/activate", {});
    expect(anon.status).toBe(401);

    // And the refused call changed nothing.
    const still = await call("GET", "/import/seed-state", undefined, token);
    expect(still.body).toEqual(firstBody);
  });
});
