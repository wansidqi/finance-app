import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test, vi } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("account export and delete", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let query: typeof import("../../src/shared/db").query;
  const stamp = Date.now();
  const emailA = `del-a-${stamp}@example.com`;
  const emailB = `del-b-${stamp}@example.com`;
  const codes: string[] = [];
  let tokenA = "";
  let tokenB = "";
  let idA = "";
  let idB = "";

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    const { HttpError } = await import("../../src/shared/errors");
    return api.handle(method, path, headers, body === undefined ? "" : JSON.stringify(body)).catch((err: unknown) => {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    });
  }
  async function ok(method: string, path: string, body: unknown, token: string) {
    const r = await call(method, path, body, token);
    expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBeLessThan(300);
    return r.body as any;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.FILE_STORAGE_DIR = join(tmpdir(), "finance-delete-test-" + Date.now());
    process.env.MAIL_PROVIDER = "console";
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    query = (await import("../../src/shared/db")).query;
    (await import("../../src/shared/config")).config.mailProvider = "console";
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      const m = /sign-in code for .*: (\d{6})$/.exec(String(args[0]));
      if (m) codes.push(m[1]);
    });
    const reg = async (email: string) => (await ok("POST", "/auth/register", { email, password: "password123" }, undefined as any)) as { token: string; user: { id: string } };
    const a = await reg(emailA);
    const b = await reg(emailB);
    tokenA = a.token;
    idA = a.user.id;
    tokenB = b.token;
    idB = b.user.id;

    // Both accounts own a bit of everything that has a file or a settings row.
    for (const [token, tag] of [[tokenA, "A"], [tokenB, "B"]] as const) {
      const asset = await ok("POST", "/assets", { name: `${tag} account`, platform: "Bank", category: "CASH", amount: 100 }, token);
      const line = (await ok("GET", `/assets/${asset.id}/allocations`, undefined, token))[0].id;
      const tx = await ok("POST", "/transactions", { type: "expense", amount: 5, category: "food", description: tag, allocation_id: line, occurred_at: new Date().toISOString() }, token);
      await ok("POST", "/receipts", { transaction_id: tx.id, file_name: "r.png", mime_type: "image/png", data: "aGVsbG8=" }, token);
      await ok("POST", "/vault", { name: `${tag} doc`, file_name: "a.pdf", mime_type: "application/pdf", data: "aGVsbG8=" }, token);
      await ok("POST", "/goals", { name: `${tag} goal`, target_amount: 10, sources: [{ allocation_id: line, earmark_amount: 1 }] }, token);
      await ok("POST", "/reminders", { name: `${tag} reminder`, recurrence: "yearly", next_due_date: new Date(Date.now() + 864e7).toISOString() }, token);
      await ok("PUT", "/zakat/tracker", { category: "CASH", last_paid_date: "2026-01-01" }, token);
      await ok("PUT", "/ui-settings", { theme: tag }, token);
      await ok("PUT", "/backup/settings", { enabled: false }, token);
    }
  });

  async function userTables(): Promise<string[]> {
    const r = (await query("SELECT DISTINCT table_name AS t FROM information_schema.columns WHERE table_schema = DATABASE() AND column_name = 'user_id'")) as { t: string }[];
    return r.map((x) => x.t);
  }
  async function rowsOf(table: string, userId: string): Promise<number> {
    const r = (await query("SELECT COUNT(*) AS n FROM ?? WHERE user_id = ?", [table, userId])) as { n: number }[];
    return Number(r[0].n);
  }

  test("the user can export everything, files included, before leaving", async () => {
    const out = await ok("GET", "/export", undefined, tokenA);
    expect(Object.keys(out.tables).length).toBeGreaterThan(5);
    expect(out.counts.assets).toBe(1);
  });

  test("delete needs the right password", async () => {
    expect((await call("POST", "/auth/delete-account", {}, tokenA)).status).toBe(400);
    expect((await call("POST", "/auth/delete-account", { password: "wrong-password" }, tokenA)).status).toBe(400);
    expect((await call("POST", "/auth/delete-account", { password: "password123" })).status).toBe(401);
    expect((await call("GET", "/auth/me", undefined, tokenA)).status).toBe(200);
  });

  test("delete removes the account and every row it owns, and nobody else's", async () => {
    const tables = await userTables();
    expect(tables.length).toBeGreaterThan(10);
    const before = await rowsOf("transactions", idA);
    expect(before).toBeGreaterThan(0);

    const r = await call("POST", "/auth/delete-account", { password: "password123" }, tokenA);
    expect(r.status).toBe(200);
    expect((r.body as any).deleted.assets).toBe(1);
    expect((r.body as any).deleted.receipt_attachments).toBe(1);
    expect((r.body as any).deleted.vault_documents).toBe(1);

    // Every table in the database that has a user_id column holds nothing of A (so a table added later without
    // being registered in schema.ts would fail here), and the account rows are gone too.
    for (const t of tables) expect(await rowsOf(t, idA), `${t} still holds rows of the deleted user`).toBe(0);
    expect(((await query("SELECT id FROM users WHERE id = ?", [idA])) as unknown[]).length).toBe(0);
    expect(((await query("SELECT id FROM auth_sessions WHERE user_id = ?", [idA])) as unknown[]).length).toBe(0);

    // The key stops working, the password stops working, the email is free again.
    expect((await call("GET", "/auth/me", undefined, tokenA)).status).toBe(401);
    expect((await call("POST", "/auth/login", { email: emailA, password: "password123" })).status).toBe(401);

    // B is untouched.
    expect((await ok("GET", "/assets", undefined, tokenB)).length).toBe(1);
    expect(await rowsOf("transactions", idB)).toBe(1);
    expect(await rowsOf("receipt_attachments", idB)).toBe(1);
    expect(await rowsOf("vault_documents", idB)).toBe(1);
  });

  test("the same email can sign up again and starts empty", async () => {
    const again = await ok("POST", "/auth/register", { email: emailA, password: "another-pass-1" }, undefined as any);
    expect(again.user.id).not.toBe(idA);
    expect((await ok("GET", "/assets", undefined, again.token)).length).toBe(0);
  });

  test("an account opened with a fresh email code can delete without the password", async () => {
    expect((await call("POST", "/auth/code", { email: emailB })).status).toBeLessThan(300);
    const code = codes[codes.length - 1];
    const v = await ok("POST", "/auth/code/verify", { email: emailB, code }, undefined as any);
    const r = await call("POST", "/auth/delete-account", {}, v.token);
    expect(r.status).toBe(200);
    expect(await rowsOf("assets", idB)).toBe(0);
    expect((await call("GET", "/auth/me", undefined, tokenB)).status).toBe(401);
  });
});
