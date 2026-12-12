import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { config } from "./config";
import { decryptBytes, encryptBytes } from "./crypto-box";
import { query } from "./db";
import { HttpError } from "./errors";
import type { Row } from "./crud";

// File bytes storage (receipts, vault), behind a tiny interface so the backend can
// move from the filesystem to S3/MinIO later without touching callers. Keys are
// server-generated ("<userId>/<random hex>"); the database row keeps the key in
// storage_key and an empty placeholder in the legacy LONGBLOB data column.

function rootDir(): string {
  return config.fileStorageDir.replace(/\/+$/, "");
}

function pathFor(key: string): string {
  if (key.indexOf("..") >= 0 || key.indexOf("\\") >= 0) throw new Error("invalid storage key");
  return rootDir() + "/" + key;
}

export function newStorageKey(userId: string): string {
  return userId + "/" + randomBytes(16).toString("hex");
}

export function putObject(key: string, bytes: Buffer): void {
  const path = pathFor(key);
  const slash = path.lastIndexOf("/");
  const dir = slash > 0 ? path.slice(0, slash) : rootDir();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  // Encrypted at rest when STORE_ENCRYPTION_KEY is set (see crypto-box.ts);
  // the caller-facing size/quota accounting stays on the plaintext bytes.
  writeFileSync(path, encryptBytes(bytes));
}

export function getObject(key: string): Buffer | null {
  let raw: Buffer;
  try {
    raw = readFileSync(pathFor(key));
  } catch {
    return null;
  }
  // ENC1-wrapped objects decrypt here (a key is required for those); legacy
  // plaintext objects pass through unchanged.
  return decryptBytes(raw);
}

export function deleteObject(key: string | null): void {
  if (key === null || key === "") return;
  try {
    unlinkSync(pathFor(key));
  } catch {
    // Best effort: an orphaned file is harmless next to a dangling link.
  }
}

/** Per-user file quota across receipts + vault (USER_FILE_QUOTA_BYTES, 0 = unlimited). */
export async function assertFileQuota(userId: string, incomingBytes: number, replacingBytes = 0): Promise<void> {
  const quota = config.userFileQuotaBytes;
  if (quota <= 0) return;
  const rows = (await query(
    "SELECT (SELECT COALESCE(SUM(size_bytes), 0) FROM receipt_attachments WHERE user_id = ?) AS receipts_bytes, (SELECT COALESCE(SUM(size_bytes), 0) FROM vault_documents WHERE user_id = ?) AS vault_bytes",
    [userId, userId],
  )) as Row[];
  const used = Number(rows[0]?.receipts_bytes ?? 0) + Number(rows[0]?.vault_bytes ?? 0);
  if (used - replacingBytes + incomingBytes > quota) {
    throw new HttpError(413, "File storage quota exceeded (max " + Math.floor(quota / 1024 / 1024) + " MB per account)");
  }
}
