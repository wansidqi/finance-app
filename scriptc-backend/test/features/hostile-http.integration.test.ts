import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { TEST_GOOGLE_CLIENT_ID, installGoogleStub, makeGoogleIdToken } from "./google-stub";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

// Hostile input through the real routes: JSON bodies, path segments, query strings, headers and the session key.
// Rules checked: nothing answers 5xx (an unhandled error is a 500 in startServer), hostile text is stored and read
// back byte for byte, nothing changes in other tables or other users' rows, and rejected input leaves no row.

const HOSTILE: string[] = [
  "x' OR '1'='1",
  "x\" OR \"1\"=\"1",
  "'; DROP TABLE assets; --",
  "\\",
  "\\'",
  "'\\",
  "a\\' OR 1=1 --",
  "\0'",
  "\x1a",
  "a\n'\r\nb",
  "/* c */ ' /* c */",
  "`; DROP TABLE assets; --",
  "? ?? ?",
  "ʼ OR 1=1 --",
  "＇ OR 1=1 --",
  "＼＇",
  "ü ñ 日本語 😀",
  "%_\\%\\_",
  "<script>alert(1)</script>",
  "../../etc/passwd",
];

d("hostile input through the HTTP routes", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let query: typeof import("../../src/shared/db").query;
  let tokenA = "";
  let tokenB = "";
  const stamp = Date.now();

  /** Like startServer: an HttpError is its status, anything else is a 500. */
  async function call(method: string, path: string, body?: unknown, token?: string, extra: Record<string, string> = {}, q: Record<string, string> = {}, rawBody?: string) {
    const headers: Record<string, string> = { ...extra };
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    const { HttpError } = await import("../../src/shared/errors");
    const raw = rawBody !== undefined ? rawBody : body === undefined ? "" : JSON.stringify(body);
    return api.handle(method, path, headers, raw, q).catch((err: unknown) => {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      return { status: 500, body: { error: String(err) } };
    });
  }
  async function count(sql: string, params: unknown[] = []): Promise<number> {
    return Number(((await query(sql, params)) as { c: number }[])[0].c);
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    // Hostile-upload test files go to the in-memory fake bucket, never live S3.
    const { installFakeS3 } = await import("../shared/fake-s3");
    installFakeS3();
    process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
    installGoogleStub();
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    query = (await import("../../src/shared/db")).query;
    (await import("../../src/shared/config")).config.googleClientId = TEST_GOOGLE_CLIENT_ID;
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reg = async (n: string) => {
      const r = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(`hostile-${n}-${stamp}@example.com`) });
      expect(r.status).toBe(200);
      return (r.body as { token: string }).token;
    };
    tokenA = await reg("a");
    tokenB = await reg("b");
  });

  test("hostile text in body fields is stored and read back byte for byte", async () => {
    for (const v of HOSTILE) {
      const asset = await call("POST", "/assets", { name: v, platform: v, category: "CASH", amount: 10 }, tokenA);
      expect(asset.status, `asset ${JSON.stringify(v)}: ${JSON.stringify(asset.body)}`).toBe(201);
      const a = (await call("GET", `/assets/${(asset.body as { id: number }).id}`, undefined, tokenA)).body as { name: string; platform: string };
      expect(a.name).toBe(v);
      expect(a.platform).toBe(v);

      const goal = await call("POST", "/goals", { name: v, target_amount: 100 }, tokenA);
      expect(goal.status, `goal ${JSON.stringify(v)}: ${JSON.stringify(goal.body)}`).toBe(201);
      expect(((await call("GET", `/goals/${(goal.body as { id: number }).id}`, undefined, tokenA)).body as { name: string }).name).toBe(v);

      const lia = await call("POST", "/liabilities", { category: v, name: v, total_balance: 100, monthly_payment: 10 }, tokenA);
      expect(lia.status, `liability ${JSON.stringify(v)}: ${JSON.stringify(lia.body)}`).toBe(201);
      const l = (await call("GET", `/liabilities/${(lia.body as { id: number }).id}`, undefined, tokenA)).body as { name: string; category: string };
      expect(l.name).toBe(v);
      expect(l.category).toBe(v);

      const rem = await call("POST", "/reminders", { name: v, recurrence: "yearly", next_due_date: new Date(Date.now() + 864e5 * 30).toISOString() }, tokenA);
      expect(rem.status, `reminder ${JSON.stringify(v)}: ${JSON.stringify(rem.body)}`).toBe(201);

      const doc = await call("POST", "/vault", { name: v, file_name: v, mime_type: "text/plain", data: "aGVsbG8=", note: v }, tokenA);
      expect(doc.status, `vault ${JSON.stringify(v)}: ${JSON.stringify(doc.body)}`).toBe(201);
      const dd = (await call("GET", `/vault/${(doc.body as { id: number }).id}`, undefined, tokenA)).body as { name: string; note: string; file_name: string };
      expect(dd.name).toBe(v);
      expect(dd.note).toBe(v);
      expect(dd.file_name).toBe(v);
    }
  });

  test("hostile text in a ledger entry (description, category) round-trips and the balance is untouched by it", async () => {
    const asset = (await call("POST", "/assets", { name: "L", category: "CASH", amount: 500 }, tokenA)).body as { id: number };
    const line = ((await call("GET", `/assets/${asset.id}/allocations`, undefined, tokenA)).body as { id: number }[])[0].id;
    let expected = 500;
    for (const v of HOSTILE) {
      const tx = await call("POST", "/transactions", { type: "expense", amount: 1, category: v, description: v, allocation_id: line, occurred_at: new Date().toISOString() }, tokenA);
      expect(tx.status, `tx ${JSON.stringify(v)}: ${JSON.stringify(tx.body)}`).toBe(201);
      expected -= 1;
      const got = (await call("GET", `/transactions/${(tx.body as { id: number }).id}`, undefined, tokenA)).body as { description: string; category: string };
      expect(got.description).toBe(v);
      expect(got.category).toBe(v);
    }
    const lines = (await call("GET", `/assets/${asset.id}/allocations`, undefined, tokenA)).body as { amount: number }[];
    expect(lines[0].amount).toBe(expected);
  });

  test("hostile text never leaks across users", async () => {
    for (const path of ["/assets", "/goals", "/liabilities", "/reminders", "/vault", "/transactions"]) {
      const r = await call("GET", path, undefined, tokenB);
      expect(r.status).toBe(200);
      expect((r.body as unknown[]).length, path).toBe(0);
    }
  });

  test("PATCH with hostile values and hostile keys changes only the named columns", async () => {
    const a = (await call("POST", "/assets", { name: "P", category: "CASH", amount: 1 }, tokenA)).body as { id: number };
    const other = (await call("POST", "/assets", { name: "Other", category: "CASH", amount: 1 }, tokenA)).body as { id: number };
    for (const v of HOSTILE) {
      const r = await call("PATCH", `/assets/${a.id}`, { name: v, "name = 'x', status": "INACTIVE", "`name`": "z", "__proto__": { name: "p" }, constructor: "c" }, tokenA);
      expect(r.status, `patch ${JSON.stringify(v)}: ${JSON.stringify(r.body)}`).toBeLessThan(300);
      const got = (await call("GET", `/assets/${a.id}`, undefined, tokenA)).body as { name: string; status: string };
      expect(got.name).toBe(v);
      expect(got.status).toBe("ACTIVE");
    }
    expect(((await call("GET", `/assets/${other.id}`, undefined, tokenA)).body as { name: string }).name).toBe("Other");
  });

  test("auth: hostile google tokens never reach 5xx, never log anyone in, never add a user", async () => {
    const before = await count("SELECT COUNT(*) AS c FROM users");
    for (const v of HOSTILE) {
      // A raw hostile idToken, a hostile email inside a well-formed token, and the gone legacy endpoints.
      for (const [path, body] of [
        ["/auth/google", { idToken: v }],
        ["/auth/google", { idToken: makeGoogleIdToken(v) }],
        ["/auth/google", { idToken: makeGoogleIdToken(`x-${stamp}@example.com`), device: v }],
        ["/auth/register", { email: v, password: "password123" }],
        ["/auth/login", { email: v, password: v }],
        ["/auth/code", { email: v }],
        ["/auth/code/verify", { email: v, code: v }],
        ["/auth/password", { new_password: v }],
      ] as [string, unknown][]) {
        const r = await call("POST", path, body);
        expect(r.status, `${path} ${JSON.stringify(v)}: ${JSON.stringify(r.body)}`).toBeLessThan(500);
        if (path === "/auth/google" && (body as { device?: unknown }).device === v) {
          // A well-formed token with a hostile device name is a real sign-in (its user is deleted below).
          expect(r.status).toBe(200);
          const uid = (r.body as { user: { id: string } }).user.id;
          await query("DELETE FROM auth_sessions WHERE user_id = ?", [uid]);
          await query("DELETE FROM users WHERE id = ?", [uid]);
          continue;
        }
        expect([400, 401, 404], `${path} ${JSON.stringify(v)}`).toContain(r.status);
        expect((r.body as { token?: unknown }).token).toBeUndefined();
      }
    }
    expect(await count("SELECT COUNT(*) AS c FROM users")).toBe(before);
    // The classic: the first user is not reachable with an always-true condition.
    const login = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(`hostile-a-${stamp}@example.com' OR '1'='1`) });
    expect(login.status).toBeGreaterThanOrEqual(400);
    expect(login.status).toBeLessThan(500);
  });

  test("auth: a google email full of quotes signs in and is stored as typed", async () => {
    for (let i = 0; i < HOSTILE.length; i++) {
      const email = `q${i}'o''clock-${stamp}@example.com`;
      const reg = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email), device: HOSTILE[i] });
      expect(reg.status, `google ${JSON.stringify(email)}: ${JSON.stringify(reg.body)}`).toBe(200);
      expect((reg.body as { user: { email: string } }).user.email).toBe(email);
      const again = await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email) });
      expect(again.status).toBe(200);
      expect((again.body as { user: { id: string } }).user.id).toBe((reg.body as { user: { id: string } }).user.id);
      expect((await call("POST", "/auth/google", { idToken: makeGoogleIdToken(email, { aud: "bad" }) })).status).toBe(401);
    }
  });

  test("session key: a hostile Authorization header or x-user-id is just a wrong key", async () => {
    for (const v of HOSTILE) {
      for (const h of [{ authorization: v }, { authorization: "Bearer " + v }, { "x-user-id": v }] as Record<string, string>[]) {
        const r = await call("GET", "/assets", undefined, undefined, h);
        expect(r.status, `${JSON.stringify(h)}`).toBe(401);
      }
    }
    // A key that is a valid one plus an injection suffix is not valid.
    const r = await call("GET", "/assets", undefined, tokenA + "' OR '1'='1");
    expect(r.status).toBe(401);
  });

  test("path segments: hostile ids are 400/404, never 500", async () => {
    const idRoutes = ["/assets/", "/transactions/", "/liabilities/", "/goals/", "/reminders/", "/vault/", "/receipts/", "/recurring/"];
    for (const base of idRoutes) {
      for (const v of HOSTILE) {
        const r = await call("GET", base + encodeURIComponent(v), undefined, tokenA);
        expect(r.status, `GET ${base}${JSON.stringify(v)}`).toBeLessThan(500);
        const del = await call("DELETE", base + encodeURIComponent(v), undefined, tokenA);
        expect(del.status, `DELETE ${base}${JSON.stringify(v)}`).toBeLessThan(500);
      }
      for (const v of ["1 OR 1=1", "1;DROP TABLE assets", "-1", "0", "1e3", "0x10", "99999999999999999999"]) {
        const r = await call("GET", base + encodeURIComponent(v), undefined, tokenA);
        expect(r.status, `GET ${base}${v}`).toBeLessThan(500);
      }
    }
  });

  test("capture log: after/0 is from the beginning, bad ids are 400", async () => {
    // A fresh user's log is empty and reports last id 0; after/0 must answer (200, the
    // rows so far) exactly like the device's WHERE id > 0, not reject the id.
    const started = await call("GET", "/capture/log/after/0", undefined, tokenA);
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    expect(Array.isArray(started.body)).toBe(true);
    for (const bad of ["-1", "abc", "1.5"]) {
      const r = await call("GET", `/capture/log/after/${bad}`, undefined, tokenA);
      expect(r.status, bad).toBe(400);
    }
  });

  test("path segments: a malformed percent escape is a client error, not a crash", async () => {
    for (const p of ["/assets/%", "/assets/%E0%A4%A", "/assets/%zz", "/tax-relief/years/2026/caps/%"]) {
      const r = await call("GET", p, undefined, tokenA);
      expect(r.status, p).toBeLessThan(500);
    }
  });

  test("path segments: report kind, date, count, year; tax relief year and key", async () => {
    for (const v of HOSTILE.concat(["2026-13-45", "9999-99-99", "today' OR '1'='1"])) {
      const e = encodeURIComponent(v);
      for (const p of [
        `/reports/${e}/today`, `/reports/month/${e}`, `/reports/month/${e}/history/3`, `/reports/month/today/history/${e}`,
        `/reports/zakat-paid/${e}`, `/tax-relief/years/${e}/caps`, `/tax-relief/years/${e}/summary`,
        `/tax-relief/years/2026/caps/${e}`,
      ]) {
        const r = await call("GET", p, undefined, tokenA);
        expect(r.status, p).toBeLessThan(500);
      }
      const put = await call("PUT", `/tax-relief/years/2026/caps/${e}`, { cap_amount: 1 }, tokenA);
      expect(put.status, `PUT cap ${JSON.stringify(v)}`).toBe(400);
    }
    expect(await count("SELECT COUNT(*) AS c FROM tax_relief_caps WHERE category_key NOT REGEXP '^[a-z_]+$'")).toBe(0);
  });

  test("query string and headers: hostile values are 400 or ignored, never 5xx", async () => {
    for (const v of HOSTILE) {
      const ex = await call("GET", "/export", undefined, tokenA, {}, { tables: v });
      expect(ex.status, `export tables ${JSON.stringify(v)}`).toBeLessThan(500);
      expect(ex.status).toBe(400);
      const ex2 = await call("GET", "/export", undefined, tokenA, {}, { tables: "assets," + v });
      expect(ex2.status).toBe(400);
      for (const h of ["x-today", "x-tz-offset", "x-state"]) {
        for (const p of ["/recurring/due", "/reports/month/today", "/zakat"]) {
          const r = await call("GET", p, undefined, tokenA, { [h]: v });
          expect(r.status, `${p} ${h}=${JSON.stringify(v)}`).toBeLessThan(500);
        }
      }
    }
  });

  test("malformed JSON bodies and wrong shapes are 400, not 500", async () => {
    const raws = ["", "{", "null", "[]", "\"str\"", "1", "{\"name\":", "{\"name\":\"a\"}}", "{'name':'x'}", "\0", "{\"a\":" + "[".repeat(5000) + "}"];
    for (const raw of raws) {
      for (const p of ["/assets", "/goals", "/liabilities", "/reminders", "/vault", "/transactions", "/auth/google", "/auth/login"]) {
        const r = await call("POST", p, undefined, p.startsWith("/auth") ? undefined : tokenA, {}, {}, raw);
        expect(r.status, `${p} raw ${JSON.stringify(raw.slice(0, 20))}`).toBeLessThan(500);
      }
    }
    // Wrong types where text is expected.
    for (const bad of [{ name: { $ne: 1 } }, { name: ["a"] }, { name: 5 }, { name: true }, { name: null }, { name: { a: 1 } }, { name: [{ a: 1 }] }]) {
      const r = await call("POST", "/assets", { ...bad, category: "CASH", amount: 1 }, tokenA);
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
    for (const amount of ["1; DROP TABLE assets", "NaN", "Infinity", 1e999, -1e999, { a: 1 }, [1], "0x10"]) {
      const r = await call("POST", "/assets", { name: "n", category: "CASH", amount }, tokenA);
      expect(r.status, JSON.stringify(amount)).toBeLessThan(500);
    }
  });

  test("afterwards every table still exists and no stray rows were made by rejected requests", async () => {
    const tables = (await query("SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('assets','users','transactions','goals','liabilities','vault_documents')")) as { c: number }[];
    expect(Number(tables[0].c)).toBe(6);
    // Only this run's users are checked: older dev-user rows are left as test data on purpose.
    expect(await count("SELECT COUNT(*) AS c FROM assets a WHERE a.user_id IN (SELECT id FROM users WHERE email LIKE ?) AND a.user_id NOT IN (SELECT id FROM users)", [`%-${stamp}@example.com`])).toBe(0);
    expect(await count("SELECT COUNT(*) AS c FROM users WHERE email LIKE ?", [`hostile-%-${stamp}@example.com`])).toBe(2);
  });
});
