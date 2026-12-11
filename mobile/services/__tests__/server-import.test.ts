/**
 * The exporter against a real (in-memory) SQLite and a fake data server: what it reads,
 * the order and size of its requests, files as base64, and the preview.
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const facade = {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
    runAsync: async (sql: string, ...params: any[]) => {
      const info = db.prepare(sql).run(...params);
      return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
    },
  };
  return {
    openDatabaseAsync: async () => ({
      ...facade,
      withExclusiveTransactionAsync: async (task: (txn: typeof facade) => Promise<void>) => {
        await task(facade);
      },
    }),
  };
});

jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));

let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

import { DEFAULT_SERVER_URL } from "@/local/data-source";
import { getDb } from "@/local/db";
import { getImportSourceId, getLastImportAt } from "@/local/server-import-state";
import { clearServerSession, getServerSession, setServerSession } from "@/local/server-session";
import { bytesToBase64 } from "../base64";
import { activateAccount, chunk, devResetSeedFlag, devResetServerData, getSeedState, IMPORT_SINGLETONS, IMPORT_TABLES, previewImport, previewReplaceImport, ROWS_PER_REQUEST, runImport, runReplaceImport, uploadMissingFiles } from "../server-import";

interface Req {
  body: any;
  headers: any;
}
let requests: Req[] = [];
let failNext = false;

beforeEach(async () => {
  requests = [];
  failNext = false;
  await clearServerSession();
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    expect(url).toBe("http://server.test/api/import");
    const body = JSON.parse(init.body);
    requests.push({ body, headers: init.headers });
    if (failNext) {
      failNext = false;
      return { ok: false, status: 500, json: async () => ({ error: "boom" }) };
    }
    const tables: Record<string, any> = {};
    for (const [name, rows] of Object.entries<any[]>(body.tables)) {
      tables[name] = { imported: rows.length, already_imported: 0, merged: 0, skipped: 0 };
    }
    return { ok: true, status: 200, json: async () => ({ tables, warnings: [], warnings_total: 0 }) };
  });
});

describe("bytesToBase64", () => {
  test("matches Buffer for every remainder length", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 100, 20000]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) % 256);
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
    }
  });
});

describe("chunk", () => {
  test("splits evenly and keeps the remainder", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });
});

describe("export to the data server", () => {
  beforeAll(async () => {
    const db = await getDb();
    await db.runAsync("INSERT INTO assets (id, category, name) VALUES (3, 'cash', 'Savings')");
    await db.runAsync("INSERT INTO asset_allocations (id, asset_id, label, amount) VALUES (10, 3, 'Main', 900)");
    for (let i = 1; i <= ROWS_PER_REQUEST + 5; i++) {
      await db.runAsync("INSERT INTO transactions (id, type, amount, allocation_id) VALUES (?, 'expense', 1, 10)", i);
    }
    await db.runAsync(
      "INSERT INTO receipt_attachments (id, transaction_id, file_name, mime_type, size_bytes, data) VALUES (1, 1, 'a.png', 'image/png', 5, ?)",
      new Uint8Array([104, 101, 108, 108, 111]),
    );
    await db.runAsync(
      "INSERT INTO receipt_attachments (id, transaction_id, file_name, mime_type, size_bytes, data) VALUES (2, 1, 'big.png', 'image/png', ?, ?)",
      11 * 1024 * 1024,
      new Uint8Array([1]),
    );
    await db.runAsync("INSERT INTO ui_settings (id, hide_amounts, theme_id) VALUES (1, 1, 'rose')");
  });

  test("the source id is created once and kept", async () => {
    const a = await getImportSourceId();
    const b = await getImportSourceId();
    expect(a).toBe(b);
    expect(a).toMatch(/^uuid-/);
  });

  test("a preview is one dry-run request with no files, and keeps nothing locally", async () => {
    const report = await previewImport();
    expect(requests.length).toBe(1);
    const body = requests[0].body;
    expect(body.dry_run).toBe(true);
    expect(body.source_id).toBe(await getImportSourceId());
    expect(Object.keys(body.tables)).not.toContain("receipt_attachments");
    expect(body.tables.transactions.length).toBe(ROWS_PER_REQUEST + 5);
    expect(body.tables.ui_settings[0]).toMatchObject({ hide_amounts: 1, theme_id: "rose" });
    expect(report.dryRun).toBe(true);
    expect(report.filesToSend).toMatchObject({ receipt_attachments: 2, vault_documents: 0 });
    expect(await getLastImportAt()).toBeNull();
  });

  test("the real run goes parents first, in chunks, files one by one as base64, then settings", async () => {
    const seen: string[] = [];
    const report = await runImport((p) => {
      if (seen[seen.length - 1] !== p.table) seen.push(p.table);
    });

    const sent = requests.map((r) => Object.keys(r.body.tables).join(","));
    const order = IMPORT_TABLES.map((t) => t.name);
    // Every request carries one table (the last one, the settings, carries three).
    const nonEmpty = sent.filter((s) => !s.includes(","));
    const positions = nonEmpty.map((s) => order.indexOf(s));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));

    const txReqs = requests.filter((r) => r.body.tables.transactions);
    expect(txReqs.map((r) => r.body.tables.transactions.length)).toEqual([ROWS_PER_REQUEST, 5]);

    const fileReqs = requests.filter((r) => r.body.tables.receipt_attachments);
    expect(fileReqs.length).toBe(1); // the 11 MB one is not uploaded
    expect(fileReqs[0].body.tables.receipt_attachments[0].data).toBe("aGVsbG8=");
    expect(report.tables.receipt_attachments.skipped).toBe(1);
    expect(report.warnings.join(" ")).toMatch(/larger than 10 MB/);

    const last = requests[requests.length - 1].body.tables;
    expect(Object.keys(last)).toEqual(["ui_settings", "backup_settings", "reminder_notification_settings"]);
    expect(last.ui_settings[0].theme_id).toBe("rose");

    expect(report.tables.transactions.imported).toBe(ROWS_PER_REQUEST + 5);
    expect(requests.every((r) => r.body.source_id === requests[0].body.source_id)).toBe(true);
    expect(requests.some((r) => r.body.dry_run)).toBe(false);
    expect(seen[0]).toBe("payment_reminders");
    expect(await getLastImportAt()).not.toBeNull();
  });

  test("a server error stops the run with the server's message and records nothing", async () => {
    const db = await getDb();
    await db.runAsync("UPDATE server_import_state SET last_import_at = NULL");
    failNext = true;
    await expect(runImport()).rejects.toThrow("boom");
    expect(await getLastImportAt()).toBeNull();
  });

  test("sends the signed-in session token, and a 401 drops the session", async () => {
    await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
    await previewImport();
    expect(requests[0].headers).toMatchObject({ authorization: "Bearer tok-1" });

    (global as any).fetch = jest.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: "Session expired. Sign in again." }),
    }));
    await expect(previewImport()).rejects.toThrow(/Session expired/);
    expect(getServerSession()).toBeNull();
  });

  test("with nothing baked in, falls back to the Tailscale default address", async () => {
    delete process.env.EXPO_PUBLIC_DATA_API_URL;
    let seenUrl = "";
    (global as any).fetch = jest.fn(async (url: string) => {
      seenUrl = url;
      return { ok: true, status: 200, json: async () => ({ tables: {}, warnings: [], warnings_total: 0 }) };
    });
    await previewImport();
    expect(seenUrl).toBe(`${DEFAULT_SERVER_URL}/api/import`);
  });
});

describe("replace import (one-time phone -> server seed)", () => {
  const order: string[] = [];
  const bodies: any[] = [];
  let lastInit: any = null;

  beforeEach(() => {
    order.length = 0;
    bodies.length = 0;
    lastInit = null;
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
    (global as any).fetch = jest.fn(async (url: string, init: any) => {
      order.push(url.replace("http://server.test", ""));
      lastInit = init;
      if (url.includes("/api/import/activate")) {
        return { ok: true, status: 200, json: async () => ({ seeded: true, source_id: null, seeded_at: "2026-12-11T00:00:00.000Z" }) };
      }
      if (url.includes("/api/import/seed-state")) {
        return { ok: true, status: 200, json: async () => ({ seeded: true, source_id: "uuid-1", seeded_at: "2026-12-11T00:00:00.000Z" }) };
      }
      if (url.includes("/api/export")) {
        return { ok: true, status: 200, json: async () => ({ tables: { assets: [{ id: 9 }] } }) };
      }
      const body = JSON.parse(init.body);
      bodies.push(body);
      const tables: Record<string, any> = {};
      for (const [name, rows] of Object.entries<any[]>(body.tables)) {
        tables[name] = { imported: rows.length, already_imported: 0, merged: 0, skipped: 0 };
      }
      return { ok: true, status: 200, json: async () => ({ tables, warnings: [], warnings_total: 0, replace: !!body.replace }) };
    });
  });

  test("seed state is read from the server flag", async () => {
    await expect(getSeedState()).resolves.toMatchObject({ seeded: true, source_id: "uuid-1" });
  });

  test("activateAccount posts an empty body to /api/import/activate and returns the seed state", async () => {
    await expect(activateAccount()).resolves.toMatchObject({ seeded: true, source_id: null, seeded_at: "2026-12-11T00:00:00.000Z" });
    expect(order).toEqual(["/api/import/activate"]);
    expect(lastInit?.method).toBe("POST");
    expect(lastInit?.body).toBe("{}");
  });

  test("a replace preview is one dry-run replace request with no files", async () => {
    const report = await previewReplaceImport();
    expect(bodies.length).toBe(1);
    expect(bodies[0]).toMatchObject({ dry_run: true, replace: true });
    expect(Object.keys(bodies[0].tables)).not.toContain("receipt_attachments");
    expect(report.filesToSend).toMatchObject({ receipt_attachments: 2 });
  });

  test("snapshot first, then one replace request for plain tables, then files one by one", async () => {
    const report = await runReplaceImport(async () => {
      order.push("snapshot");
      return "pre-server-overwrite-test.json";
    });
    expect(order[0]).toBe("snapshot");
    const main = bodies[0];
    expect(main.replace).toBe(true);
    expect(main.tables.transactions.length).toBe(ROWS_PER_REQUEST + 5); // single request, not chunked
    expect(Object.keys(main.tables)).not.toContain("receipt_attachments");
    expect(main.tables.ui_settings[0]).toMatchObject({ theme_id: "rose" });
    const fileReqs = bodies.filter((b) => b.tables.receipt_attachments);
    expect(fileReqs.length).toBe(1);
    expect(fileReqs[0].replace).toBeUndefined();
    expect(fileReqs[0].tables.receipt_attachments[0].data).toBe("aGVsbG8=");
    expect(report.safetyFile).toBe("pre-server-overwrite-test.json");
    expect(report.tables.receipt_attachments.skipped).toBe(1);
    expect(await getLastImportAt()).not.toBeNull();
  });

  test("if saving the server copy fails, nothing is sent", async () => {
    await expect(
      runReplaceImport(async () => {
        throw new Error("snapshot failed");
      }),
    ).rejects.toThrow("snapshot failed");
    expect(bodies.length).toBe(0);
  });

  test("an empty phone refuses before any snapshot or request", async () => {
    const db = await getDb();
    for (const t of [...IMPORT_TABLES.map((x) => x.name), ...IMPORT_SINGLETONS]) {
      await db.runAsync(`DELETE FROM ${t}`);
    }
    let snapped = false;
    await expect(
      runReplaceImport(async () => {
        snapped = true;
        return "unused.json";
      }),
    ).rejects.toThrow(/no data/);
    expect(snapped).toBe(false);
    expect(bodies.length).toBe(0);
  });
});

describe("uploadMissingFiles (files-only recovery)", () => {
  let serverReceipts: any[] = [];
  let serverVault: any[] = [];
  let posts: { url: string; body: any }[] = [];

  beforeEach(async () => {
    serverReceipts = [];
    serverVault = [];
    posts = [];
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
    const db = await getDb();
    await db.runAsync("DELETE FROM receipt_attachments");
    await db.runAsync("DELETE FROM vault_documents");
    await db.runAsync(
      "INSERT INTO receipt_attachments (id, transaction_id, file_name, mime_type, size_bytes, data) VALUES (1, 50, 'a.png', 'image/png', 5, ?)",
      new Uint8Array([104, 101, 108, 108, 111]),
    );
    await db.runAsync(
      "INSERT INTO receipt_attachments (id, transaction_id, file_name, mime_type, size_bytes, data) VALUES (2, 50, 'big.png', 'image/png', ?, ?)",
      11 * 1024 * 1024,
      new Uint8Array([1]),
    );
    await db.runAsync(
      "INSERT INTO vault_documents (id, category, name, file_name, mime_type, size_bytes, data) VALUES (1, 'document', 'Passport', 'p.pdf', 'application/pdf', 2, ?)",
      new Uint8Array([104, 105]),
    );
    (global as any).fetch = jest.fn(async (url: string, init: any) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      if (init?.method === "POST") posts.push({ url, body });
      const payload = (data: unknown, status = 200) => ({ ok: true, status, text: async () => JSON.stringify(data), json: async () => data });
      if (url.includes("/api/receipts/by-transaction/")) return payload(serverReceipts);
      if (url.includes("/api/vault") && init?.method !== "POST") return payload(serverVault);
      if (url.includes("/api/receipts")) return payload({ id: 99, transaction_id: body.transaction_id, file_name: body.file_name, mime_type: body.mime_type, size_bytes: 5, created_at: "2026-12-11T00:00:00.000Z" }, 201);
      if (url.includes("/api/vault")) return payload({ id: 98, name: body.name, file_name: body.file_name, mime_type: body.mime_type, size_bytes: 2, expiry_date: null, note: null, folder: null, created_at: "2026-12-11T00:00:00.000Z", updated_at: "2026-12-11T00:00:00.000Z" }, 201);
      return payload({});
    });
  });

  afterEach(async () => {
    await clearServerSession();
  });

  test("uploads only the missing small files, with stable recovery uuids", async () => {
    await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
    const report = await uploadMissingFiles();
    expect(report).toMatchObject({ receiptsUploaded: 1, vaultUploaded: 1, alreadyThere: 0, skippedTooBig: 1 });
    const receiptPost = posts.find((p) => p.url.includes("/api/receipts"));
    expect(receiptPost?.body).toMatchObject({ transaction_id: 50, file_name: "a.png", client_uuid: "recover-receipt-1", data: "aGVsbG8=" });
    const vaultPost = posts.find((p) => p.url.includes("/api/vault"));
    expect(vaultPost?.body).toMatchObject({ name: "Passport", client_uuid: "recover-vault-1" });
    expect(posts.some((p) => p.url.includes("/api/import"))).toBe(false);
  });

  test("files already on the server are counted, not re-uploaded", async () => {
    await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
    serverReceipts = [{ id: 77, transaction_id: 50, file_name: "a.png", mime_type: "image/png", size_bytes: 5, created_at: "2026-12-11T00:00:00.000Z" }];
    serverVault = [{ id: 78, name: "Passport", file_name: "p.pdf", mime_type: "application/pdf", size_bytes: 2, expiry_date: null, note: null, folder: null, created_at: "2026-12-11T00:00:00.000Z", updated_at: "2026-12-11T00:00:00.000Z" }];
    const report = await uploadMissingFiles();
    expect(report).toMatchObject({ receiptsUploaded: 0, vaultUploaded: 0, alreadyThere: 2, skippedTooBig: 1 });
    expect(posts.length).toBe(0);
  });

  test("signed out refuses without any traffic", async () => {
    await clearServerSession();
    await expect(uploadMissingFiles()).rejects.toThrow(/signed-in/);
    expect(posts.length).toBe(0);
  });
});

describe("dev resets", () => {
  let calls: string[] = [];
  let sentHeaders: any[] = [];

  beforeEach(() => {
    calls = [];
    sentHeaders = [];
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
    process.env.EXPO_PUBLIC_DEV_RESET_SECRET = "s3cret";
    (global as any).fetch = jest.fn(async (url: string, init: any) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      sentHeaders.push(init?.headers);
      const body = { deleted: { assets: 2 }, seeded: false };
      return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
    });
  });

  test("delete-all and flag-reset hit their dev endpoints", async () => {
    await expect(devResetServerData()).resolves.toMatchObject({ deleted: { assets: 2 } });
    await devResetSeedFlag();
    expect(calls).toEqual([
      "POST http://server.test/api/import/dev-reset-all",
      "POST http://server.test/api/import/dev-reset-flag",
    ]);
    expect(sentHeaders[0]["x-dev-reset-secret"]).toBe("s3cret");
    expect(sentHeaders[1]["x-dev-reset-secret"]).toBe("s3cret");
  });
});
