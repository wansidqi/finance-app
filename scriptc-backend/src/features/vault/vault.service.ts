import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { base64Size } from "../../shared/blob";
import { readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { vaultDocumentsTable } from "./vault.model";
import { assertFileQuota, deleteObject, getObject, newStorageKey, putObject } from "../../shared/storage";

// Document vault: IDs, policies, warranties. Lists and mutation responses carry metadata
// only; bytes come from the raw GET /:id/file endpoint (the legacy GET /:id JSON endpoint
// still materializes base64 for older app builds).

const META_COLUMNS =
  "id, category, name, file_name, mime_type, size_bytes, storage_key, expiry_date, note, folder, created_at, updated_at";

/** A single row's metadata, shaped like the API (never selects the BLOB column). */
async function metadataById(userId: string, id: number): Promise<Row | null> {
  const rows = (await query(
    `SELECT ${META_COLUMNS} FROM vault_documents WHERE id = ? AND user_id = ? LIMIT 1`,
    [id, userId],
  )) as Row[];
  return rows.length > 0 ? crud.shape(vaultDocumentsTable, rows[0]) : null;
}

/** Newest first; metadata only. */
export async function list(userId: string): Promise<Row[]> {
  const rows = await crud.list(vaultDocumentsTable, userId, "created_at DESC, id DESC");
  for (const r of rows) delete r.storage_key;
  return rows;
}

/** Replaces the empty placeholder data with the stored bytes (as base64); legacy rows have no key and keep their BLOB. */
async function withStoredBytes(row: Row): Promise<Row> {
  const key = row.storage_key as string | null;
  delete row.storage_key;
  if (key) {
    const bytes = await getObject(key);
    if (bytes === null) throw new Error("stored file is missing for document " + String(row.id));
    row.data = bytes.toString("base64");
  }
  return row;
}

/** Legacy JSON endpoint (base64 in the response) — kept for older app builds. */
export async function getById(userId: string, id: number): Promise<Row | null> {
  const row = await crud.getById(vaultDocumentsTable, userId, id);
  return row === null ? null : await withStoredBytes(row);
}

/** Raw bytes for the binary download endpoint. */
export async function getFile(
  userId: string,
  id: number,
): Promise<{ bytes: Buffer; mime_type: string; file_name: string } | null> {
  const row = await metadataById(userId, id);
  if (row === null) return null;
  const key = row.storage_key as string | null;
  delete row.storage_key;
  const mimeType = typeof row.mime_type === "string" && row.mime_type !== "" ? row.mime_type : "application/octet-stream";
  const fileName = typeof row.file_name === "string" ? row.file_name : "document";
  if (key) {
    const bytes = await getObject(key);
    if (bytes === null) throw new Error("stored file is missing for document " + String(row.id));
    return { bytes, mime_type: mimeType, file_name: fileName };
  }
  // Legacy row: bytes live in the LONGBLOB data column. Read only that column, as base64 -> Buffer.
  const legacy = (await query(
    "SELECT REPLACE(TO_BASE64(data), CHAR(10), '') AS data FROM vault_documents WHERE id = ? AND user_id = ? LIMIT 1",
    [id, userId],
  )) as Row[];
  if (legacy.length === 0) return null;
  return { bytes: Buffer.from(String(legacy[0].data ?? ""), "base64"), mime_type: mimeType, file_name: fileName };
}

function requiredText(d: Body, k: string): string {
  const v = readString(d, k);
  if (v === undefined || v === null || v.trim() === "") throw new HttpError(400, k + " is required");
  return v;
}

function optionalText(d: Body, k: string): string | null {
  const v = readString(d, k);
  return v === undefined ? null : v;
}

export async function create(userId: string, d: Body): Promise<Row | null> {
  const name = requiredText(d, "name");
  const fileName = requiredText(d, "file_name");
  const mimeType = requiredText(d, "mime_type");
  const size = base64Size("data", d.data);
  // Offline outbox retry: a client_uuid already applied returns its document as-is.
  const uuidRead = readString(d, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  await assertFileQuota(userId, size);
  const key = newStorageKey(userId);
  await putObject(key, Buffer.from(d.data as string, "base64"));
  try {
    // The row and its dedup record commit together; a retry of the same queued
    // upload finds the document instead of storing a second copy of the file.
    const result = (await transaction(async (q) => {
      if (clientUuid !== null) {
        const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
        if (seen.length > 0) return { id: seen[0].entity_id as number, created: false };
      }
      // category predates a UI simplification (search replaced category browsing); the
      // column is still NOT NULL, so it stays a constant like on the device.
      const newId = await crud.insert(vaultDocumentsTable, userId, {
        category: "document",
        name,
        file_name: fileName,
        mime_type: mimeType,
        size_bytes: size,
        data: "",
        storage_key: key,
        expiry_date: optionalText(d, "expiry_date"),
        note: optionalText(d, "note"),
        folder: optionalText(d, "folder"),
      }, q);
      if (clientUuid !== null) {
        await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'vaultDocument', ?)", [userId, clientUuid, newId]);
      }
      return { id: newId, created: true };
    })) as { id: number; created: boolean };
    if (!result.created) await deleteObject(key);
    const row = await metadataById(userId, result.id);
    if (row !== null) delete row.storage_key;
    return row;
  } catch (err) {
    await deleteObject(key);
    throw err;
  }
}

/** Full replace of the editable fields (omitted ones become null); the file is swapped only when sent. */
export async function update(userId: string, id: number, d: Body): Promise<Row | null> {
  const patch: Record<string, unknown> = {
    name: requiredText(d, "name"),
    expiry_date: optionalText(d, "expiry_date"),
    note: optionalText(d, "note"),
    folder: optionalText(d, "folder"),
  };
  let fileData: unknown = null;
  let fileSize = 0;
  if (d.file !== undefined && d.file !== null) {
    if (typeof d.file !== "object" || Array.isArray(d.file)) throw new HttpError(400, "file must be an object");
    const f = d.file as Body;
    patch.file_name = requiredText(f, "file_name");
    patch.mime_type = requiredText(f, "mime_type");
    fileSize = base64Size("file.data", f.data);
    patch.size_bytes = fileSize;
    fileData = f.data;
  }
  const existing = await metadataById(userId, id);
  if (existing === null) return null;

  let newKey: string | null = null;
  if (fileData !== null) {
    await assertFileQuota(userId, fileSize, typeof existing.size_bytes === "number" ? existing.size_bytes : 0);
    newKey = newStorageKey(userId);
    await putObject(newKey, Buffer.from(fileData as string, "base64"));
    patch.data = "";
    patch.storage_key = newKey;
  }
  try {
    await crud.updateOnly(vaultDocumentsTable, userId, id, patch);
    const updated = await metadataById(userId, id);
    if (updated === null) {
      if (newKey !== null) await deleteObject(newKey);
      return null;
    }
    if (newKey !== null) await deleteObject(existing.storage_key as string | null);
    delete updated.storage_key;
    return updated;
  } catch (err) {
    if (newKey !== null) await deleteObject(newKey);
    throw err;
  }
}

export async function remove(userId: string, id: number): Promise<void> {
  const row = await metadataById(userId, id);
  await crud.remove(vaultDocumentsTable, userId, id);
  if (row !== null) await deleteObject(row.storage_key as string | null);
}
