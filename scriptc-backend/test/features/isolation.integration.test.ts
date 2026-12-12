import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { TEST_GOOGLE_CLIENT_ID, installGoogleStub, registerGoogleToken } from "./google-stub";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

// User A owns rows in every feature. User B, signed in with a real session, attacks them: every route that takes an
// id gets A's id, bodies carry A's ids, and the list routes are read. Nothing of A may show up in B's answers, and
// A's data must be byte-for-byte unchanged afterwards. A completeness check fails when a new id route is added
// without an attack for it, so this test grows with the API.
const SECRET = "ZZ-A-SECRET";

d("data isolation between users", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let tokenA = "";
  let tokenB = "";
  const stamp = Date.now();

  async function call(method: string, path: string, body?: unknown, token?: string, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { ...extra };
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    const { HttpError } = await import("../../src/shared/errors");
    return api.handle(method, path, headers, body === undefined ? "" : JSON.stringify(body)).catch((err: unknown) => {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    });
  }
  async function asA(method: string, path: string, body?: unknown) {
    const r = await call(method, path, body, tokenA);
    expect(r.status, `${method} ${path} as A: ${JSON.stringify(r.body)}`).toBeLessThan(300);
    return r.body as any;
  }

  // ids of A's rows, by name
  const id: Record<string, any> = {};

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.FILE_STORAGE_DIR = join(tmpdir(), "finance-isolation-test-" + Date.now());
    process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
    installGoogleStub();
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    (await import("../../src/shared/config")).config.googleClientId = TEST_GOOGLE_CLIENT_ID;
    const reg = async (n: string) => registerGoogleToken(call, `iso-${n}-${stamp}@example.com`);
    tokenA = await reg("a");
    tokenB = await reg("b");

    const asset = await asA("POST", "/assets", { name: `${SECRET} account`, platform: "Bank", category: "CASH", amount: 1000 });
    id.asset = asset.id;
    const lines = await asA("GET", `/assets/${asset.id}/allocations`);
    id.line = lines[0].id;
    const asset2 = await asA("POST", "/assets", { name: `${SECRET} second`, platform: "Bank", category: "CASH", amount: 500 });
    id.line2 = (await asA("GET", `/assets/${asset2.id}/allocations`))[0].id;
    id.tx = (await asA("POST", "/transactions", { type: "expense", amount: 12, category: "food", description: `${SECRET} lunch`, allocation_id: id.line, occurred_at: new Date().toISOString() })).id;
    id.liability = (await asA("POST", "/liabilities", { category: "loan", name: `${SECRET} loan`, total_balance: 5000, monthly_payment: 100 })).id;
    await asA("POST", `/liabilities/${id.liability}/pay`, { amount: 100, asset_id: asset.id, paid_at: new Date().toISOString() });
    const pays = await asA("GET", "/liabilities/payments");
    id.payment = pays[0].id;
    id.recurring = (await asA("POST", "/recurring", { transaction_id: id.tx, frequency: "MONTHLY" })).id;
    id.goal = (await asA("POST", "/goals", { name: `${SECRET} goal`, target_amount: 900, sources: [{ allocation_id: id.line, earmark_amount: 50 }] })).id;
    id.reminder = (await asA("POST", "/reminders", { name: `${SECRET} reminder`, recurrence: "yearly", next_due_date: new Date(Date.now() + 864e5 * 30).toISOString() })).id;
    id.receipt = (await asA("POST", "/receipts", { transaction_id: id.tx, file_name: `${SECRET}.png`, mime_type: "image/png", data: "aGVsbG8=" })).id;
    id.vault = (await asA("POST", "/vault", { name: `${SECRET} doc`, file_name: "a.pdf", mime_type: "application/pdf", data: "aGVsbG8=", note: SECRET })).id;
    id.backup = (await asA("POST", "/backup", { status: "SUCCESS", filename: `${SECRET}.bak`, drive_file_id: "x", schema_version: 1, size_bytes: 1, app_version: "1.0.0" })).id;
    await asA("POST", "/capture/rules/learn", { source_app: SECRET, allocation_id: id.line });
    id.rule = (await asA("GET", "/capture/rules"))[0].id;
    await asA("PUT", "/tax-relief/years/2026/caps/lifestyle", { cap_amount: 1234 });
    await asA("PUT", "/zakat/tracker", { category: "CASH", last_paid_date: "2026-01-01" });
    await asA("PUT", "/ui-settings", { theme: SECRET });
  });

  // What A reads, to compare before and after the attack.
  const SNAPSHOT = [
    "/assets", "/assets/allocations", "/transactions", "/liabilities", "/liabilities/payments", "/recurring", "/goals",
    "/reminders", "/vault", "/backup", "/capture/rules", "/zakat", "/ui-settings", "/tax-relief/years/2026/caps",
    "/reminders/notification-settings", "/backup/settings", "/goals/source-options",
  ];
  async function snapshot() {
    const out: Record<string, unknown> = {};
    for (const p of SNAPSHOT) out[p] = (await call("GET", p, undefined, tokenA)).body;
    out.receipt = (await call("GET", `/receipts/${id.receipt}`, undefined, tokenA)).body;
    out.history = (await call("GET", `/assets/${id.asset}/history`, undefined, tokenA)).body;
    return out;
  }

  // [method, path, body] — every route that takes an id, aimed at A's rows by B. The key is "METHOD /pattern".
  function attacks(): Record<string, [string, string, unknown?]> {
    const A = id;
    const now = new Date().toISOString();
    return {
      "POST /assets/allocations/:id/adjust": ["POST", `/assets/allocations/${A.line}/adjust`, { delta: 999 }],
      "PATCH /assets/allocations/:id": ["PATCH", `/assets/allocations/${A.line}`, { label: "hacked", amount: 1 }],
      "DELETE /assets/allocations/:id": ["DELETE", `/assets/allocations/${A.line}`],
      "POST /assets/allocations/:id/default": ["POST", `/assets/allocations/${A.line}/default`, {}],
      "GET /assets/:id": ["GET", `/assets/${A.asset}`],
      "PATCH /assets/:id": ["PATCH", `/assets/${A.asset}`, { name: "hacked" }],
      "DELETE /assets/:id": ["DELETE", `/assets/${A.asset}`],
      "GET /assets/:id/allocations": ["GET", `/assets/${A.asset}/allocations`],
      "GET /assets/:id/history": ["GET", `/assets/${A.asset}/history`],
      "POST /assets/:id/total": ["POST", `/assets/${A.asset}/total`, { total: 1, allocation_id: A.line }],
      "GET /liabilities/payments/:id": ["GET", `/liabilities/payments/${A.payment}`],
      "GET /liabilities/:id": ["GET", `/liabilities/${A.liability}`],
      "PATCH /liabilities/:id": ["PATCH", `/liabilities/${A.liability}`, { name: "hacked" }],
      "DELETE /liabilities/:id": ["DELETE", `/liabilities/${A.liability}`],
      "POST /liabilities/:id/pay": ["POST", `/liabilities/${A.liability}/pay`, { amount: 10, asset_id: A.asset, paid_at: now }],
      "GET /liabilities/matches/:id": ["GET", `/liabilities/matches/${A.liability}`],
      "DELETE /liabilities/matches/:id": ["DELETE", `/liabilities/matches/${A.liability}`],
      "GET /transactions/:id": ["GET", `/transactions/${A.tx}`],
      "POST /transactions/:id/link": ["POST", `/transactions/${A.tx}/link`, { liability_id: A.liability }],
      "POST /transactions/:id/capture": ["POST", `/transactions/${A.tx}/capture`, { source: "notification", app: "x" }],
      "POST /transactions/:id/acknowledge": ["POST", `/transactions/${A.tx}/acknowledge`, {}],
      "PATCH /transactions/:id": ["PATCH", `/transactions/${A.tx}`, { description: "hacked", amount: 1 }],
      "DELETE /transactions/:id": ["DELETE", `/transactions/${A.tx}`],
      "GET /recurring/:id": ["GET", `/recurring/${A.recurring}`],
      "PATCH /recurring/:id": ["PATCH", `/recurring/${A.recurring}`, { frequency: "DAILY" }],
      "POST /recurring/:id/record": ["POST", `/recurring/${A.recurring}/record`, {}],
      "POST /recurring/:id/skip": ["POST", `/recurring/${A.recurring}/skip`, {}],
      "POST /recurring/:id/stop": ["POST", `/recurring/${A.recurring}/stop`, {}],
      "GET /goals/:id": ["GET", `/goals/${A.goal}`],
      "PATCH /goals/:id": ["PATCH", `/goals/${A.goal}`, { name: "hacked" }],
      "DELETE /goals/:id": ["DELETE", `/goals/${A.goal}`],
      "GET /goals/:id/source-options": ["GET", `/goals/${A.goal}/source-options`],
      "POST /goals/:id/complete": ["POST", `/goals/${A.goal}/complete`, {}],
      "POST /goals/:id/reopen": ["POST", `/goals/${A.goal}/reopen`, {}],
      "POST /goals/:id/move": ["POST", `/goals/${A.goal}/move`, { direction: 1 }],
      "GET /reminders/:id": ["GET", `/reminders/${A.reminder}`],
      "PATCH /reminders/:id": ["PATCH", `/reminders/${A.reminder}`, { name: "hacked" }],
      "DELETE /reminders/:id": ["DELETE", `/reminders/${A.reminder}`],
      "GET /receipts/by-transaction/:id": ["GET", `/receipts/by-transaction/${A.tx}`],
      "DELETE /receipts/by-transaction/:id": ["DELETE", `/receipts/by-transaction/${A.tx}`],
      "GET /receipts/:id": ["GET", `/receipts/${A.receipt}`],
      "DELETE /receipts/:id": ["DELETE", `/receipts/${A.receipt}`],
      "GET /vault/:id": ["GET", `/vault/${A.vault}`],
      "PUT /vault/:id": ["PUT", `/vault/${A.vault}`, { name: "hacked" }],
      "DELETE /vault/:id": ["DELETE", `/vault/${A.vault}`],
      "GET /capture/accounts/:id/rules": ["GET", `/capture/accounts/${A.asset}/rules`],
      "DELETE /capture/rules/:id": ["DELETE", `/capture/rules/${A.rule}`],
      "GET /capture/log/after/:id": ["GET", "/capture/log/after/1"],
      "DELETE /backup/:id": ["DELETE", `/backup/${A.backup}`],
      "GET /reports/zakat-paid/:year": ["GET", "/reports/zakat-paid/2026"],
      "GET /reports/:kind/:date": ["GET", `/reports/month/${now.slice(0, 10)}`],
      "GET /reports/:kind/:date/history/:count": ["GET", `/reports/month/${now.slice(0, 10)}/history/3`],
      "GET /tax-relief/years/:year/caps": ["GET", "/tax-relief/years/2026/caps"],
      "PUT /tax-relief/years/:year/caps/:key": ["PUT", "/tax-relief/years/2026/caps/lifestyle", { cap_amount: 1 }],
      "GET /tax-relief/years/:year/summary": ["GET", "/tax-relief/years/2026/summary"],
      "GET /tax-relief/years/:year/transactions": ["GET", "/tax-relief/years/2026/transactions"],
      "POST /tax-relief/years/:year/sync/check": ["POST", "/tax-relief/years/2026/sync/check", {}],
      "POST /tax-relief/years/:year/sync/preview": ["POST", "/tax-relief/years/2026/sync/preview", {}],
      "POST /tax-relief/years/:year/sync/apply": ["POST", "/tax-relief/years/2026/sync/apply", {}],
    };
  }

  test("every route that takes a parameter has an attack in this test", () => {
    const covered = new Set(Object.keys(attacks()));
    const missing: string[] = [];
    for (const r of api.routes) {
      const pattern = "/" + r.segments.join("/");
      if (!pattern.includes(":")) continue;
      if (pattern.startsWith("/auth/") || pattern.startsWith("/zakat/nisab")) continue;
      const key = `${r.method} ${pattern}`;
      if (!covered.has(key)) missing.push(key);
    }
    expect(missing, "add an attack for these routes").toEqual([]);
  });

  test("B cannot read, change or delete A's rows through any id route", async () => {
    const before = await snapshot();
    for (const [key, [method, path, body]] of Object.entries(attacks())) {
      const r = await call(method, path, body, tokenB);
      const text = JSON.stringify(r.body ?? null);
      expect(text.includes(SECRET), `${key}: B's answer contains A's data`).toBe(false);
      expect(r.status, `${key}: server error`).toBeLessThan(500);
      if (method === "GET") expect(r.status === 404 || r.status === 200 || r.status === 400, `${key} -> ${r.status}`).toBe(true);
    }
    expect(await snapshot()).toEqual(before);
  });

  test("A's ids placed in B's request bodies are refused or ignored", async () => {
    const before = await snapshot();
    const now = new Date().toISOString();
    const bodies: [string, string, unknown][] = [
      ["POST", "/transactions", { type: "expense", amount: 5, category: "food", description: "x", allocation_id: id.line, occurred_at: now }],
      ["POST", "/transactions", { type: "transfer", amount: 5, allocation_id: id.line, to_allocation_id: id.line2, occurred_at: now }],
      ["POST", "/transactions", { type: "income", amount: 5, category: "salary", description: "x", allocation_id: id.line2, occurred_at: now }],
      ["POST", "/assets/allocations", { asset_id: id.asset, label: "planted", category: "CASH", amount: 1 }],
      ["POST", "/assets/allocations/move", { from_allocation_id: id.line, to_allocation_id: id.line2, amount: 1 }],
      ["POST", "/goals", { name: "g", target_amount: 100, sources: [{ allocation_id: id.line, earmark_amount: 10 }] }],
      ["POST", "/receipts", { transaction_id: id.tx, file_name: "x.png", mime_type: "image/png", data: "aGVsbG8=" }],
      ["POST", "/recurring", { transaction_id: id.tx, frequency: "MONTHLY" }],
      ["POST", "/capture/rules/learn", { source_app: "x", allocation_id: id.line }],
      ["POST", "/liabilities", { category: "loan", name: "l", total_balance: 10, monthly_payment: 1, asset_id: id.asset }],
      ["PUT", "/assets/order", { ids: [id.asset, id.line2] }],
    ];
    for (const [method, path, body] of bodies) {
      const r = await call(method, path, body, tokenB);
      expect(r.status, `${method} ${path}`).toBeLessThan(500);
      expect(JSON.stringify(r.body ?? null).includes(SECRET), `${method} ${path} leaks A's data`).toBe(false);
    }
    // B's own lists show nothing of A, and A's data is untouched.
    const mine = await call("GET", "/assets/allocations", undefined, tokenB);
    for (const row of mine.body as any[]) expect([id.line, id.line2]).not.toContain(row.id);
    const after = await snapshot();
    expect(after).toEqual(before);
  });

  test("B's list and report routes never contain A's data", async () => {
    const lists = [...SNAPSHOT, "/export", "/recurring/due", "/zakat/", "/capture/accounts", "/capture/log/last-id", "/liabilities/matches"];
    for (const p of lists) {
      const r = await call(p === "/liabilities/matches" ? "POST" : "GET", p, p === "/liabilities/matches" ? {} : undefined, tokenB);
      expect(r.status, p).toBeLessThan(500);
      expect(JSON.stringify(r.body ?? null).includes(SECRET), `GET ${p} leaks A's data`).toBe(false);
    }
  });

  test("the same keys written by B (zakat category, tax cap, settings) do not touch A's", async () => {
    const before = await snapshot();
    await call("PUT", "/zakat/tracker", { category: "CASH", last_paid_date: "2020-02-02" }, tokenB);
    await call("PUT", "/zakat/haul-start", { category: "CASH", haul_start_date: "2020-02-02" }, tokenB);
    await call("PUT", "/tax-relief/years/2026/caps/lifestyle", { cap_amount: 7 }, tokenB);
    await call("PUT", "/ui-settings", { theme: "b-theme" }, tokenB);
    await call("PUT", "/backup/settings", { enabled: false }, tokenB);
    await call("PUT", "/reminders/notification-settings", { enabled: false }, tokenB);
    expect(await snapshot()).toEqual(before);
  });
});
