// One-time migration: receipt/vault file bytes from the legacy on-disk store
// (FILE_STORAGE_DIR, see shared/config.ts) into the object-storage bucket
// (S3_BUCKET, default "documents", with S3_KEY_PREFIX, default "finance").
// Runtime storage is API-only now (shared/storage.ts); this script moves what
// is still on disk / in legacy BLOB rows, then the local files can be pruned.
//
// Run from scriptc-backend/ with the same .env the server uses (bun reads
// config.ts, which loads ./.env):
//
//   bun run scripts/migrate-files-to-s3.ts [--dry-run] [--prune] [--files-only]
//
// Default (DB) mode: every vault_documents / receipt_attachments row with a
// storage_key gets its local file uploaded under the SAME key, and every
// legacy row (storage_key NULL, bytes in the data BLOB) gets a fresh key,
// ENC1-sealed exactly like storage.putObject, and its row updated
// (storage_key set, data placeholder emptied).
//
// --files-only: skip the database entirely; upload every file found under
// FILE_STORAGE_DIR under its relative path as the key. Use when the DB is not
// reachable from where the files are.
//
// Stored bytes are copied VERBATIM (they are already ENC1-sealed when a store
// key was set), so this script deliberately does raw PUTs instead of
// storage.putObject (which encrypts plaintext input). Every upload is verified
// by reading the object back and comparing its bytes before it counts as
// migrated (the gateway's ETag is QuObjects' ETag, not a local SHA-256).
// Idempotent: objects already in the bucket with identical bytes are skipped,
// so re-running after an interruption resumes safely.
//
// --dry-run: report what would happen; no PUTs, no DB updates, no deletes.
// --prune:   delete each local source file after its upload verifies.
//            (--dry-run wins: nothing is deleted under --dry-run.)
//
// Exit code is non-zero when any object could not be read or verified.

import { existsSync, readFileSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { config } from "../src/shared/config";
import { encryptBytes } from "../src/shared/crypto-box";
import { query } from "../src/shared/db";
import { newStorageKey } from "../src/shared/storage";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const prune = args.includes("--prune") && !dryRun;
const filesOnly = args.includes("--files-only");
for (const a of args) {
  if (a !== "--dry-run" && a !== "--prune" && a !== "--files-only") {
    console.error("unknown flag " + a + " (expected --dry-run, --prune, --files-only)");
    process.exit(2);
  }
}

if (config.s3ApiKey === "") {
  console.error("S3_API_KEY is not set (see .env.example); aborting.");
  process.exit(2);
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
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function headObject(key: string): Promise<{ size: number | null } | null> {
  const resp = await timedFetch(objectUrl(key), {
    method: "HEAD",
    headers: { Authorization: "Bearer " + config.s3ApiKey },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error("HEAD " + key + " failed (" + resp.status + ")");
  const len = resp.headers.get("content-length");
  return { size: len === null ? null : Number(len) };
}

async function getRawObject(key: string): Promise<Buffer | null> {
  const resp = await timedFetch(objectUrl(key), {
    method: "GET",
    headers: { Authorization: "Bearer " + config.s3ApiKey },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error("GET " + key + " failed (" + resp.status + ")");
  return Buffer.from(await resp.arrayBuffer());
}

async function putRawObject(key: string, bytes: Buffer): Promise<void> {
  const resp = await timedFetch(objectUrl(key), {
    method: "PUT",
    headers: { Authorization: "Bearer " + config.s3ApiKey, "Content-Type": "application/octet-stream" },
    body: new Uint8Array(bytes),
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error("PUT " + key + " failed (" + resp.status + "): " + text.slice(0, 200));
}

const root = config.fileStorageDir.replace(/\/+$/, "");

interface Counts {
  copied: number;
  alreadyInBucket: number;
  legacyMigrated: number;
  wouldCopy: number;
  pruned: number;
  errors: number;
  bytes: number;
}

const counts: Counts = { copied: 0, alreadyInBucket: 0, legacyMigrated: 0, wouldCopy: 0, pruned: 0, errors: 0, bytes: 0 };

/** Uploads verbatim stored bytes under key (unless identical bytes already exist); optionally prunes the local source. */
async function copyStoredBytes(key: string, bytes: Buffer, localPath: string | null): Promise<boolean> {
  const head = await headObject(key).catch((err: unknown) => {
    throw new Error("HEAD failed for " + key + ": " + String(err));
  });
  if (head !== null && (head.size === null || head.size === bytes.length)) {
    const remote = await getRawObject(key);
    if (remote !== null && remote.equals(bytes)) {
      counts.alreadyInBucket++;
      console.log("skip (already in bucket): " + key);
      if (prune && localPath !== null && existsSync(localPath)) {
        unlinkSync(localPath);
        counts.pruned++;
      }
      return true;
    }
  }
  if (dryRun) {
    counts.wouldCopy++;
    console.log("would copy: " + key + " (" + bytes.length + " bytes" + (head !== null ? ", bucket copy differs" : "") + ")");
    return true;
  }
  await putRawObject(key, bytes);
  const verify = await getRawObject(key);
  if (verify === null || !verify.equals(bytes)) {
    console.error("verify FAILED: " + key + " bytes read back from the bucket do not match the local source");
    counts.errors++;
    return false;
  }
  console.log("copied: " + key + " (" + bytes.length + " bytes)");
  counts.copied++;
  counts.bytes += bytes.length;
  if (prune && localPath !== null && existsSync(localPath)) {
    unlinkSync(localPath);
    counts.pruned++;
  }
  return true;
}

async function migrateKeyedRows(table: string): Promise<void> {
  const rows = (await query(
    "SELECT id, storage_key FROM " + table + " WHERE storage_key IS NOT NULL ORDER BY id",
  )) as Array<{ id: number; storage_key: string }>;
  console.log(table + ": " + rows.length + " keyed rows");
  for (const row of rows) {
    const key = row.storage_key;
    const localPath = join(root, ...key.split("/"));
    try {
      if (existsSync(localPath)) {
        await copyStoredBytes(key, readFileSync(localPath), localPath);
      } else {
        const head = await headObject(key);
        if (head !== null) {
          counts.alreadyInBucket++;
          console.log("skip (local file gone, already in bucket): " + key);
        } else {
          counts.errors++;
          console.error("MISSING both on disk and in bucket: " + key + " (" + table + " #" + row.id + ")");
        }
      }
    } catch (err) {
      counts.errors++;
      console.error("error on " + key + " (" + table + " #" + row.id + "): " + String(err));
    }
  }
}

async function migrateLegacyRows(table: string): Promise<void> {
  const rows = (await query(
    "SELECT id, user_id, REPLACE(TO_BASE64(data), CHAR(10), '') AS data_b64 FROM " + table +
      " WHERE storage_key IS NULL AND data IS NOT NULL AND LENGTH(data) > 0 ORDER BY id",
  )) as Array<{ id: number; user_id: string; data_b64: string }>;
  console.log(table + ": " + rows.length + " legacy BLOB rows");
  for (const row of rows) {
    try {
      const plain = Buffer.from(row.data_b64 ?? "", "base64");
      const key = newStorageKey(String(row.user_id));
      const stored = encryptBytes(plain);
      if (dryRun) {
        counts.wouldCopy++;
        console.log("would migrate legacy: " + table + " #" + row.id + " -> " + key + " (" + plain.length + " bytes)");
        continue;
      }
      await putRawObject(key, stored);
      const verify = await getRawObject(key);
      if (verify === null || !verify.equals(stored)) {
        counts.errors++;
        console.error("verify FAILED legacy " + table + " #" + row.id);
        continue;
      }
      const r = (await query("UPDATE " + table + " SET storage_key = ?, data = '' WHERE id = ? AND storage_key IS NULL", [
        key,
        row.id,
      ])) as { affectedRows: number };
      if (r.affectedRows !== 1) {
        counts.errors++;
        console.error("legacy row changed under us, left alone: " + table + " #" + row.id);
        continue;
      }
      counts.legacyMigrated++;
      counts.bytes += stored.length;
      console.log("migrated legacy: " + table + " #" + row.id + " -> " + key + " (" + plain.length + " bytes)");
    } catch (err) {
      counts.errors++;
      console.error("error on legacy " + table + " #" + row.id + ": " + String(err));
    }
  }
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

async function migrateFilesOnly(): Promise<void> {
  if (!existsSync(root)) {
    console.error("FILE_STORAGE_DIR not found: " + root);
    counts.errors++;
    return;
  }
  const files = walkFiles(root);
  console.log("files-only: " + files.length + " files under " + root);
  for (const full of files) {
    const key = relative(root, full).split(sep).join("/");
    try {
      await copyStoredBytes(key, readFileSync(full), full);
    } catch (err) {
      counts.errors++;
      console.error("error on " + key + ": " + String(err));
    }
  }
}

console.log(
  "migrating to bucket '" + config.s3Bucket + "'" +
    (config.s3KeyPrefix === "" ? "" : " under prefix '" + config.s3KeyPrefix + "/'") +
    " at " + config.s3BaseUrl +
    (dryRun ? " (dry run)" : "") + (prune ? " (pruning local files)" : "") + (filesOnly ? " (files-only)" : ""),
);
if (filesOnly) {
  await migrateFilesOnly();
} else {
  for (const table of ["vault_documents", "receipt_attachments"]) {
    await migrateKeyedRows(table);
    await migrateLegacyRows(table);
  }
}
console.log(
  "done: copied=" + counts.copied + " already=" + counts.alreadyInBucket +
    " legacy=" + counts.legacyMigrated + " would-copy=" + counts.wouldCopy +
    " pruned=" + counts.pruned + " errors=" + counts.errors +
    " bytes-copied=" + counts.bytes,
);
process.exit(counts.errors > 0 ? 1 : 0);
