import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { base64Size } from "../../shared/blob";
import { readInt, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { receiptAttachmentsTable } from "./receipts.model";
import { assertFileQuota, deleteObject, getObject, newStorageKey, putObject } from "../../shared/storage";

// Receipt photos/PDFs attached to a transaction. Lists carry metadata only; the bytes
// (base64) come from getById, so browsing never pulls BLOBs.

/** Newest first; metadata only. */
export async function forTransaction(userId: string, transactionId: number): Promise<Row[]> {
  const rows = (await query(
    "SELECT id, transaction_id, file_name, mime_type, size_bytes, created_at FROM receipt_attachments WHERE transaction_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC",
    [transactionId, userId],
  )) as Row[];
  return rows.map((r) => crud.shape(receiptAttachmentsTable, r));
}

/** Replaces the empty placeholder data with the stored bytes (as base64); legacy rows have no key and keep their BLOB. */
async function withStoredBytes(row: Row): Promise<Row> {
  const key = row.storage_key as string | null;
  delete row.storage_key;
  if (key) {
    const bytes = await getObject(key);
    if (bytes === null) throw new Error("stored file is missing for receipt " + String(row.id));
    row.data = bytes.toString("base64");
  }
  return row;
}

export async function getById(userId: string, id: number): Promise<Row | null> {
  const row = await crud.getById(receiptAttachmentsTable, userId, id);
  return row === null ? null : await withStoredBytes(row);
}

export async function add(userId: string, d: Body): Promise<Row | null> {
  const transactionId = readInt(d, "transaction_id");
  const fileName = readString(d, "file_name");
  const mimeType = readString(d, "mime_type");
  if (transactionId === undefined || transactionId === null) throw new HttpError(400, "transaction_id is required");
  if (fileName === undefined || fileName === null || fileName.trim() === "") throw new HttpError(400, "file_name is required");
  if (mimeType === undefined || mimeType === null || mimeType.trim() === "") throw new HttpError(400, "mime_type is required");
  const size = base64Size("data", d.data);
  // Offline outbox retry: a client_uuid already applied returns its receipt as-is.
  const uuidRead = readString(d, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");

  const owner = (await query("SELECT id FROM transactions WHERE id = ? AND user_id = ? LIMIT 1", [transactionId, userId])) as Row[];
  if (owner.length === 0) throw new HttpError(404, "transaction not found");

  await assertFileQuota(userId, size);
  const key = newStorageKey(userId);
  await putObject(key, Buffer.from(d.data as string, "base64"));
  try {
    // The row and its dedup record commit together; a retry of the same queued
    // upload finds the receipt instead of storing a second copy of the file.
    const result = (await transaction(async (q) => {
      if (clientUuid !== null) {
        const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
        if (seen.length > 0) return { id: seen[0].entity_id as number, created: false };
      }
      const newId = await crud.insert(receiptAttachmentsTable, userId, {
        transaction_id: transactionId,
        file_name: fileName,
        mime_type: mimeType,
        size_bytes: size,
        data: "",
        storage_key: key,
      }, q);
      if (clientUuid !== null) {
        await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'receipt', ?)", [userId, clientUuid, newId]);
      }
      return { id: newId, created: true };
    })) as { id: number; created: boolean };
    if (!result.created) await deleteObject(key);
    return getById(userId, result.id);
  } catch (err) {
    await deleteObject(key);
    throw err;
  }
}

/** Deletes every receipt on a transaction; returns how many went. */
export async function removeForTransaction(userId: string, transactionId: number): Promise<number> {
  const keys = (await query("SELECT storage_key FROM receipt_attachments WHERE transaction_id = ? AND user_id = ? AND storage_key IS NOT NULL", [transactionId, userId])) as Row[];
  const r = (await query("DELETE FROM receipt_attachments WHERE transaction_id = ? AND user_id = ?", [transactionId, userId])) as { affectedRows: number };
  for (const k of keys) await deleteObject(k.storage_key as string);
  return r.affectedRows;
}

export async function remove(userId: string, id: number): Promise<void> {
  const row = await crud.getById(receiptAttachmentsTable, userId, id);
  await crud.remove(receiptAttachmentsTable, userId, id);
  if (row !== null) await deleteObject(row.storage_key as string | null);
}
