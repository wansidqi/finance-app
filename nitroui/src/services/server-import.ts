import { getServerUrl, SUPPORTED_API_VERSION } from "@/local/data-source";
import { clearServerSession, getServerSession } from "@/local/server-session";
import { getDb } from "@/local/db";
import { getImportSourceId, markImported } from "@/local/server-import-state";
import * as remoteReceipts from "@/local/remote/receipts";
import * as remoteVault from "@/local/remote/vault";
import { base64ToBytes, bytesToBase64 } from "./base64";
import { DEV_RESET_SECRET } from "@/local/env.generated";

/**
 * Moves this device's SQLite data to the data server (POST /api/import).
 *
 * Tables go parents first, in small requests; the server remembers old id -> new id per
 * device, so every request can point at rows an earlier one created, and the whole run can
 * be repeated: rows already moved are skipped. Files (receipts, vault) go one per request.
 * A preview ("dry run") is a single request without files, rolled back by the server.
 */

interface TableSpec {
  name: string;
  /** Has a BLOB `data` column; sent one row at a time as base64. */
  blob?: boolean;
}

// Same order as the server's import (parents before the tables that point at them).
export const IMPORT_TABLES: TableSpec[] = [
  { name: "payment_reminders" },
  { name: "assets" },
  { name: "asset_allocations" },
  { name: "asset_items" },
  { name: "asset_value_history" },
  { name: "liabilities" },
  { name: "liability_payments" },
  { name: "recurring_transactions" },
  { name: "transactions" },
  { name: "goals" },
  { name: "goal_sources" },
  { name: "pending_transactions" },
  { name: "capture_account_rules" },
  { name: "receipt_attachments", blob: true },
  { name: "vault_documents", blob: true },
  { name: "tax_relief_caps" },
  { name: "zakat_tracker" },
  { name: "backup_metadata" },
];

/** One row per device (id = 1). */
export const IMPORT_SINGLETONS = ["ui_settings", "backup_settings", "reminder_notification_settings"];

export const ROWS_PER_REQUEST = 500;
/** The server refuses files over 10 MB, so do not upload them. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 120_000;
const MAX_WARNINGS = 50;

export interface ImportCounts {
  imported: number;
  already_imported: number;
  merged: number;
  skipped: number;
}

export interface ImportReport {
  dryRun: boolean;
  tables: Record<string, ImportCounts>;
  warnings: string[];
  warningsTotal: number;
  /** Preview only: files that will go in the real run (a preview does not upload them). */
  filesToSend: Record<string, number>;
}

export interface ImportProgress {
  table: string;
  done: number;
  total: number;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function emptyCounts(): ImportCounts {
  return { imported: 0, already_imported: 0, merged: 0, skipped: 0 };
}

function addCounts(into: ImportCounts, from: Partial<ImportCounts>) {
  into.imported += from.imported ?? 0;
  into.already_imported += from.already_imported ?? 0;
  into.merged += from.merged ?? 0;
  into.skipped += from.skipped ?? 0;
}

interface ServerReport {
  tables: Record<string, Partial<ImportCounts>>;
  warnings: string[];
  warnings_total: number;
}

async function post(body: object): Promise<ServerReport> {
  return requestJson("/api/import", body) as Promise<ServerReport>;
}

async function requestJson(path: string, body?: object, extraHeaders: Record<string, string> = {}): Promise<any> {
  const base = await getServerUrl();
  if (!base) throw new Error("No data server address is set. Enter your computer's IP address first.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const session = getServerSession();
  let resp: Response;
  try {
    resp = await fetch(`${base.replace(/\/+$/, "")}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(session ? { authorization: `Bearer ${session.token}` } : {}),
        "x-api-version": String(SUPPORTED_API_VERSION),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err: any) {
    throw new Error(err?.name === "AbortError" ? "The server took too long to answer." : "Could not reach the server.");
  } finally {
    clearTimeout(timer);
  }
  if (!resp.ok) {
    let msg = `The server answered ${resp.status}.`;
    try {
      const j = (await resp.json()) as { error?: string };
      if (j?.error) msg = j.error;
    } catch {
      // keep the status message
    }
    // Drop the session only if it is still the one that was sent: a sign-in may
    // have replaced it while this request was out (same guard as server-api.ts).
    if (resp.status === 401 && session && getServerSession()?.token === session.token) await clearServerSession();
    throw new Error(msg);
  }
  return (await resp.json()) as ServerReport;
}

async function readRows(name: string): Promise<Record<string, unknown>[]> {
  const db = await getDb();
  return db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${name} ORDER BY id`);
}

async function readFileRow(name: string, id: number): Promise<Record<string, unknown> | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Record<string, unknown>>(`SELECT * FROM ${name} WHERE id = ?`, id);
  if (!row) return null;
  const data = row.data;
  return { ...row, data: data instanceof Uint8Array ? bytesToBase64(data) : data };
}

function merge(report: ImportReport, server: ServerReport) {
  for (const [name, c] of Object.entries(server.tables)) {
    if (!report.tables[name]) report.tables[name] = emptyCounts();
    addCounts(report.tables[name], c);
  }
  report.warningsTotal += server.warnings_total ?? server.warnings.length;
  for (const w of server.warnings) if (report.warnings.length < MAX_WARNINGS) report.warnings.push(w);
}

async function readNonBlobTables(): Promise<Record<string, unknown[]>> {
  const tables: Record<string, unknown[]> = {};
  for (const t of IMPORT_TABLES) {
    if (!t.blob) tables[t.name] = await readRows(t.name);
  }
  for (const name of IMPORT_SINGLETONS) tables[name] = await readRows(name);
  return tables;
}

async function countFilesToSend(): Promise<Record<string, number>> {
  const db = await getDb();
  const filesToSend: Record<string, number> = {};
  for (const t of IMPORT_TABLES) {
    if (t.blob) {
      const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t.name}`);
      filesToSend[t.name] = r?.n ?? 0;
    }
  }
  return filesToSend;
}

/** What would happen, without keeping anything on the server. */
export async function previewImport(): Promise<ImportReport> {
  const source_id = await getImportSourceId();
  const tables = await readNonBlobTables();
  const filesToSend = await countFilesToSend();

  const report: ImportReport = { dryRun: true, tables: {}, warnings: [], warningsTotal: 0, filesToSend };
  merge(report, await post({ source_id, dry_run: true, tables }));
  return report;
}

/** Sends everything. Safe to run again after a failure or later: nothing is added twice. */
export async function runImport(onProgress?: (p: ImportProgress) => void): Promise<ImportReport> {
  const source_id = await getImportSourceId();
  const report: ImportReport = { dryRun: false, tables: {}, warnings: [], warningsTotal: 0, filesToSend: {} };
  const warn = (msg: string) => {
    report.warningsTotal++;
    if (report.warnings.length < MAX_WARNINGS) report.warnings.push(msg);
  };

  for (const t of IMPORT_TABLES) {
    if (!t.blob) {
      const rows = await readRows(t.name);
      let done = 0;
      onProgress?.({ table: t.name, done, total: rows.length });
      for (const part of chunk(rows, ROWS_PER_REQUEST)) {
        merge(report, await post({ source_id, tables: { [t.name]: part } }));
        done += part.length;
        onProgress?.({ table: t.name, done, total: rows.length });
      }
      continue;
    }

    const db = await getDb();
    const ids = await db.getAllAsync<{ id: number; size_bytes: number }>(`SELECT id, size_bytes FROM ${t.name} ORDER BY id`);
    let done = 0;
    onProgress?.({ table: t.name, done, total: ids.length });
    for (const { id, size_bytes } of ids) {
      if (size_bytes > MAX_FILE_BYTES) {
        const c = (report.tables[t.name] ??= emptyCounts());
        c.skipped++;
        warn(`${t.name}[id ${id}]: skipped, file is larger than 10 MB`);
      } else {
        const row = await readFileRow(t.name, id);
        if (row) merge(report, await post({ source_id, tables: { [t.name]: [row] } }));
      }
      done++;
      onProgress?.({ table: t.name, done, total: ids.length });
    }
  }

  const singles: Record<string, unknown[]> = {};
  for (const name of IMPORT_SINGLETONS) singles[name] = await readRows(name);
  merge(report, await post({ source_id, tables: singles }));

  await markImported();
  return report;
}

export interface SeedState {
  seeded: boolean;
  source_id: string | null;
  seeded_at: string | null;
}

/** Whether this account's data was already replaced from a phone (one-time seed, server-side flag). */
export async function getSeedState(): Promise<SeedState> {
  return requestJson("/api/import/seed-state") as Promise<SeedState>;
}

/**
 * Flips this account's seed latch without moving any data (POST /api/import/activate,
 * idempotent, authenticated, empty body). For newcomers with no local data: the account
 * is marked seeded so this install can go straight to the server mirror. Returns the new seed state.
 */
export async function activateAccount(): Promise<SeedState> {
  return requestJson("/api/import/activate", {}) as Promise<SeedState>;
}

function devResetHeaders(): Record<string, string> {
  // Dev-server bundles bake DEV_RESET_SECRET via scripts/gen-env.mjs --dev
  // (scripts/start.ts); release builds always generate it empty, so the
  // secret never ships in a release APK. It must match the server's.
  const secret: string = DEV_RESET_SECRET || process.env.DEV_RESET_SECRET || "";
  return secret !== "" ? { "x-dev-reset-secret": secret } : {};
}

/** Dev only (server refuses unless DEV_RESET_SECRET is set and presented): delete all of this account's server data + seed flag. */
export async function devResetServerData(): Promise<{ deleted: Record<string, number> }> {
  return requestJson("/api/import/dev-reset-all", {}, devResetHeaders()) as Promise<{ deleted: Record<string, number> }>;
}

/** Dev only: clear just the one-time seed flag so the replace push can be tried again. */
export async function devResetSeedFlag(): Promise<void> {
  await requestJson("/api/import/dev-reset-flag", {}, devResetHeaders());
}

/** The server's current full export (plain tables plus receipt/vault files), merged into one object. */
export async function downloadServerExport(): Promise<unknown> {
  const plain = await requestJson("/api/export");
  const files = await requestJson("/api/export?tables=receipt_attachments,vault_documents");
  return { ...plain, tables: { ...(plain?.tables ?? {}), ...(files?.tables ?? {}) } };
}

/** What a replace would do, without keeping anything on the server. */
export async function previewReplaceImport(): Promise<ImportReport> {
  const source_id = await getImportSourceId();
  const tables = await readNonBlobTables();
  const filesToSend = await countFilesToSend();
  const report: ImportReport = { dryRun: true, tables: {}, warnings: [], warningsTotal: 0, filesToSend };
  merge(report, await post({ source_id, dry_run: true, replace: true, tables }));
  return report;
}

export interface ReplaceReport extends ImportReport {
  /** File the server's previous data was saved to before it was replaced. */
  safetyFile: string;
}

/**
 * One-time phone -> server seed: snapshot the server's current data first (injected so the
 * file writing stays in backup.ts), then replace everything on the server with this phone's
 * rows in a single request, then upload files one by one (additive; a failure there can be
 * retried with the normal import). The server refuses a second replace from any device.
 */
export async function runReplaceImport(
  snapshotServer: () => Promise<string>,
  onProgress?: (p: ImportProgress) => void,
): Promise<ReplaceReport> {
  const tables = await readNonBlobTables();
  const total = Object.values(tables).reduce((n, rows) => n + rows.length, 0);
  if (total === 0) throw new Error("This phone has no data to replace the server with.");

  const safetyFile = await snapshotServer();

  const source_id = await getImportSourceId();
  const report: ReplaceReport = { dryRun: false, tables: {}, warnings: [], warningsTotal: 0, filesToSend: {}, safetyFile };
  const warn = (msg: string) => {
    report.warningsTotal++;
    if (report.warnings.length < MAX_WARNINGS) report.warnings.push(msg);
  };

  merge(report, await post({ source_id, replace: true, tables }));

  const db = await getDb();
  for (const t of IMPORT_TABLES) {
    if (!t.blob) continue;
    const ids = await db.getAllAsync<{ id: number; size_bytes: number }>(`SELECT id, size_bytes FROM ${t.name} ORDER BY id`);
    let done = 0;
    onProgress?.({ table: t.name, done, total: ids.length });
    for (const { id, size_bytes } of ids) {
      if (size_bytes > MAX_FILE_BYTES) {
        const c = (report.tables[t.name] ??= emptyCounts());
        c.skipped++;
        warn(`${t.name}[id ${id}]: skipped, file is larger than 10 MB`);
      } else {
        const row = await readFileRow(t.name, id);
        if (row) merge(report, await post({ source_id, tables: { [t.name]: [row] } }));
      }
      done++;
      onProgress?.({ table: t.name, done, total: ids.length });
    }
  }

  await markImported();
  return report;
}

export interface MissingFilesReport {
  receiptsUploaded: number;
  vaultUploaded: number;
  alreadyThere: number;
  skippedTooBig: number;
}

function localBytes(data: unknown): Uint8Array {
  return data instanceof Uint8Array ? data : base64ToBytes(typeof data === "string" ? data : "");
}

/**
 * Recovery for receipt/vault files that never reached the server (e.g. a seed
 * replace interrupted during file uploads). Files only — deliberately NOT the
 * additive import: that re-sends every table under the current source id, so
 * after a copy rotated the source id it would duplicate the whole dataset on
 * the server. Here each local file is matched against the server's by
 * (name, size) and only missing ones upload, with a stable recovery UUID the
 * server dedups on.
 */
export async function uploadMissingFiles(onProgress?: (p: ImportProgress) => void): Promise<MissingFilesReport> {
  if (!getServerSession()) throw new Error("Upload missing files needs a signed-in server account.");
  const db = await getDb();
  const report: MissingFilesReport = { receiptsUploaded: 0, vaultUploaded: 0, alreadyThere: 0, skippedTooBig: 0 };

  const receiptRows = await db.getAllAsync<Record<string, any>>("SELECT * FROM receipt_attachments ORDER BY id");
  const byTransaction = new Map<number, Record<string, any>[]>();
  for (const r of receiptRows) {
    const tid = Number(r.transaction_id);
    const group = byTransaction.get(tid) ?? [];
    group.push(r);
    byTransaction.set(tid, group);
  }
  let done = 0;
  for (const [tid, rows] of byTransaction) {
    const have = new Set((await remoteReceipts.getReceiptsByTransaction(tid)).map((r) => r.file_name + "|" + r.size_bytes));
    for (const row of rows) {
      const bytes = localBytes(row.data);
      if (Number(row.size_bytes) > MAX_FILE_BYTES || bytes.length > MAX_FILE_BYTES) {
        report.skippedTooBig++;
      } else if (have.has(String(row.file_name) + "|" + Number(row.size_bytes))) {
        report.alreadyThere++;
      } else {
        await remoteReceipts.addReceipt({
          transaction_id: tid,
          file_name: String(row.file_name),
          mime_type: String(row.mime_type),
          bytes,
          client_uuid: `recover-receipt-${row.id}`,
        });
        report.receiptsUploaded++;
      }
      done++;
      onProgress?.({ table: "receipt_attachments", done, total: receiptRows.length });
    }
  }

  const vaultRows = await db.getAllAsync<Record<string, any>>("SELECT * FROM vault_documents ORDER BY id");
  if (vaultRows.length > 0) {
    const have = new Set((await remoteVault.getAllDocuments()).map((r) => r.name + "|" + r.file_name + "|" + r.size_bytes));
    let vdone = 0;
    for (const row of vaultRows) {
      const bytes = localBytes(row.data);
      const key = `${row.name}|${row.file_name}|${Number(row.size_bytes)}`;
      if (Number(row.size_bytes) > MAX_FILE_BYTES || bytes.length > MAX_FILE_BYTES) {
        report.skippedTooBig++;
      } else if (have.has(key)) {
        report.alreadyThere++;
      } else {
        await remoteVault.addVaultDocument({
          name: String(row.name),
          file_name: String(row.file_name),
          mime_type: String(row.mime_type),
          bytes,
          expiry_date: row.expiry_date ?? null,
          note: row.note ?? null,
          folder: row.folder ?? null,
          client_uuid: `recover-vault-${row.id}`,
        });
        report.vaultUploaded++;
      }
      vdone++;
      onProgress?.({ table: "vault_documents", done: vdone, total: vaultRows.length });
    }
  }

  return report;
}
