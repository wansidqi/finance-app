import { beforeAll, describe, expect, test, vi } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("authentication", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let query: typeof import("../../src/shared/db").query;
  let config: typeof import("../../src/shared/config").config;
  const stamp = Date.now();
  const email = `auth-${stamp}@example.com`;
  const codes: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.MAIL_PROVIDER = "console";
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    query = (await import("../../src/shared/db")).query;
    config = (await import("../../src/shared/config")).config;
    config.mailProvider = "console";
    // The console mailer prints "[auth] sign-in code for <email>: 123456".
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      const m = /sign-in code for .*: (\d{6})$/.exec(String(args[0]));
      if (m) codes.push(m[1]);
    });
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

  let token = "";
  let userId = "";

  test("register opens a session; the email is normalised and unique", async () => {
    const r = await call("POST", "/auth/register", { email: `  ${email.toUpperCase()} `, password: "password123", device: "test" });
    expect(r.status).toBe(201);
    const body = r.body as { token: string; user: { id: string; email: string } };
    expect(body.user.email).toBe(email);
    token = body.token;
    userId = body.user.id;
    expect((await call("POST", "/auth/register", { email, password: "password123" })).status).toBe(409);
    expect((await call("POST", "/auth/register", { email: "x" + email, password: "short" })).status).toBe(400);
    expect((await call("POST", "/auth/register", { email: "not-an-email", password: "password123" })).status).toBe(400);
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

  test("the dev header works only when AUTH_DEV_USER_HEADER is on", async () => {
    config.authDevUserHeader = true;
    try {
      expect((await call("GET", "/assets", undefined, undefined, { "x-user-id": `dev-${stamp}` })).status).toBe(200);
      // A session key always wins over the header.
      const r = await call("GET", "/auth/me", undefined, token, { "x-user-id": `dev-${stamp}` });
      expect(r.body).toMatchObject({ id: userId });
    } finally {
      config.authDevUserHeader = false;
    }
  });

  test("login: right password works, wrong one is 401, and ten failures lock for a while", async () => {
    const ok = await call("POST", "/auth/login", { email, password: "password123" });
    expect(ok.status).toBe(200);
    expect((ok.body as { token: string }).token).not.toBe(token);
    expect((await call("POST", "/auth/login", { email, password: "wrong-one" })).status).toBe(401);
    expect((await call("POST", "/auth/login", { email: "nobody-" + email, password: "x" })).status).toBe(401);
    const victim = `lock-${stamp}@example.com`;
    for (let i = 0; i < 10; i++) await call("POST", "/auth/login", { email: victim, password: "nope" });
    expect((await call("POST", "/auth/login", { email: victim, password: "nope" })).status).toBe(429);
  });

  test("logout ends only that session; logout-others ends the rest", async () => {
    const second = ((await call("POST", "/auth/login", { email, password: "password123" })).body as { token: string }).token;
    const third = ((await call("POST", "/auth/login", { email, password: "password123" })).body as { token: string }).token;
    expect((await call("POST", "/auth/logout", undefined, second)).status).toBe(204);
    expect((await call("GET", "/auth/me", undefined, second)).status).toBe(401);
    expect((await call("GET", "/auth/me", undefined, third)).status).toBe(200);
    const r = await call("POST", "/auth/logout-others", undefined, token);
    expect((r.body as { signed_out: number }).signed_out).toBeGreaterThanOrEqual(1);
    expect((await call("GET", "/auth/me", undefined, third)).status).toBe(401);
    expect((await call("GET", "/auth/me", undefined, token)).status).toBe(200);
  });

  test("an expired session is refused", async () => {
    const t = ((await call("POST", "/auth/login", { email, password: "password123" })).body as { token: string }).token;
    const { sha256Hex } = await import("../../src/features/auth/auth.crypto");
    await query("UPDATE auth_sessions SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE token_hash = ?", [sha256Hex(t)]);
    expect((await call("GET", "/auth/me", undefined, t)).status).toBe(401);
  });

  test("email code: sent only to accounts, single use, wrong codes counted", async () => {
    expect((await call("GET", "/auth/options")).body).toMatchObject({ email_code: true });
    expect((await call("POST", "/auth/code", { email: "nobody-" + email })).body).toEqual({ sent: true });
    expect(codes.length).toBe(0);
    expect((await call("POST", "/auth/code", { email })).status).toBe(200);
    expect(codes.length).toBe(1);
    // Asking again within a minute answers the same but sends nothing.
    await call("POST", "/auth/code", { email });
    expect(codes.length).toBe(1);
    const code = codes[0];
    const wrongCode = code === "000000" ? "000001" : "000000";
    expect((await call("POST", "/auth/code/verify", { email, code: wrongCode })).status).toBe(401);
    const ok = await call("POST", "/auth/code/verify", { email, code });
    expect(ok.status).toBe(200);
    expect((ok.body as { user: { id: string } }).user.id).toBe(userId);
    expect((await call("POST", "/auth/code/verify", { email, code })).status).toBe(401);
  });

  test("five wrong guesses burn a code", async () => {
    const other = `burn-${stamp}@example.com`;
    await call("POST", "/auth/register", { email: other, password: "password123" });
    codes.length = 0;
    await call("POST", "/auth/code", { email: other });
    const code = codes[0];
    const wrongCode = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) await call("POST", "/auth/code/verify", { email: other, code: wrongCode });
    expect((await call("POST", "/auth/code/verify", { email: other, code })).status).toBe(401);
  });

  test("password change: needs the old one, except right after an email-code sign-in", async () => {
    const pwSession = ((await call("POST", "/auth/login", { email, password: "password123" })).body as { token: string }).token;
    expect((await call("POST", "/auth/password", { new_password: "newpassword1" }, pwSession)).status).toBe(400);
    expect((await call("POST", "/auth/password", { current_password: "nope", new_password: "newpassword1" }, pwSession)).status).toBe(400);
    const changed = await call("POST", "/auth/password", { current_password: "password123", new_password: "newpassword1" }, pwSession);
    expect(changed.status).toBe(200);
    expect((await call("GET", "/auth/me", undefined, token)).status).toBe(401); // other sessions ended
    expect((await call("POST", "/auth/login", { email, password: "newpassword1" })).status).toBe(200);

    // Forgot it: sign in with a code, then set a new one without the old.
    await query("DELETE FROM auth_login_codes WHERE user_id = ?", [userId]);
    codes.length = 0;
    await call("POST", "/auth/code", { email });
    const otp = ((await call("POST", "/auth/code/verify", { email, code: codes[0] })).body as { token: string }).token;
    expect((await call("POST", "/auth/password", { new_password: "resetpass99" }, otp)).status).toBe(200);
    expect((await call("POST", "/auth/login", { email, password: "resetpass99" })).status).toBe(200);
  });
});
