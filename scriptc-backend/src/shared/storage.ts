import { randomBytes } from "node:crypto";
import { config } from "./config";
import { decryptBytes, encryptBytes } from "./crypto-box";
import { query } from "./db";
import { HttpError } from "./errors";
import type { Row } from "./crud";

// File bytes storage (receipts, vault) on the object-storage gateway:
// PUT/GET/DELETE /api/v1/buckets/<S3_BUCKET>/objects/<key> with the static
// admin S3_API_KEY against the gateway's admin API (all buckets are private).
// Keys are server-generated ("<userId>/<random hex>") and prefixed with
// S3_KEY_PREFIX (default "finance") so they live under documents/finance/...;
// the database row keeps the unprefixed key in storage_key and an empty
// placeholder in the legacy LONGBLOB data column. Bytes are ENC1-sealed
// (crypto-box.ts) before the PUT when STORE_ENCRYPTION_KEY is set.

const FETCH_TIMEOUT_MS = 30000;

function requireS3Key(): string {
  if (config.s3ApiKey === "") {
    throw new Error(
      "S3_API_KEY is not set: receipt/vault bytes are stored in the object-storage bucket (see .env.example)",
    );
  }
  return config.s3ApiKey;
}

function fullStorageKey(key: string): string {
  if (key.indexOf("..") >= 0 || key.indexOf("\\") >= 0) throw new Error("invalid storage key");
  const prefix = config.s3KeyPrefix;
  return prefix === "" ? key : prefix + "/" + key;
}

function objectUrl(key: string): string {
  return (
    config.s3BaseUrl +
    "/api/v1/buckets/" +
    encodeURIComponent(config.s3Bucket) +
    "/objects/" +
    encodeURIComponent(fullStorageKey(key))
  );
}

async function timedFetch(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Error detail from an object-storage JSON error body ({error:{code,message}}), best-effort. */
async function errorDetail(resp: Response): Promise<string> {
  try {
    const body = JSON.parse(await resp.text()) as { error?: { message?: string; code?: string } };
    return body.error?.message ?? body.error?.code ?? "";
  } catch {
    return "";
  }
}

export function newStorageKey(userId: string): string {
  return userId + "/" + randomBytes(16).toString("hex");
}

export async function putObject(key: string, bytes: Buffer): Promise<void> {
  const apiKey = requireS3Key();
  const url = objectUrl(key);
  // Encrypted at rest when STORE_ENCRYPTION_KEY is set (see crypto-box.ts);
  // the caller-facing size/quota accounting stays on the plaintext bytes.
  const stored = encryptBytes(bytes);
  const resp = await timedFetch(url, {
    method: "PUT",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/octet-stream" },
    body: new Uint8Array(stored),
  });
  if (!resp.ok) {
    const detail = await errorDetail(resp);
    throw new Error(
      "object storage PUT failed for key " + key + " (" + resp.status + ")" + (detail ? ": " + detail : ""),
    );
  }
}

export async function getObject(key: string): Promise<Buffer | null> {
  const apiKey = requireS3Key();
  const url = objectUrl(key);
  const resp = await timedFetch(url, {
    method: "GET",
    headers: { Authorization: "Bearer " + apiKey },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) {
    const detail = await errorDetail(resp);
    throw new Error(
      "object storage GET failed for key " + key + " (" + resp.status + ")" + (detail ? ": " + detail : ""),
    );
  }
  const raw = Buffer.from(await resp.arrayBuffer());
  // ENC1-wrapped objects decrypt here (a key is required for those); legacy
  // plaintext objects pass through unchanged.
  return decryptBytes(raw);
}

export async function deleteObject(key: string | null): Promise<void> {
  if (key === null || key === "") return;
  try {
    const apiKey = requireS3Key();
    await timedFetch(objectUrl(key), {
      method: "DELETE",
      headers: { Authorization: "Bearer " + apiKey },
    });
  } catch {
    // Best effort: an orphaned object is harmless next to a dangling link, and
    // cleanup paths must never mask the error that triggered them.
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
