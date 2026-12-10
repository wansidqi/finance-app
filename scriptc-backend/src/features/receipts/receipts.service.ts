import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { base64Size } from "../../shared/blob";
import { readInt, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { receiptAttachmentsTable } from "./receipts.model";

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

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(receiptAttachmentsTable, userId, id);
}

export async function add(userId: string, d: Body): Promise<Row | null> {
  const transactionId = readInt(d, "transaction_id");
  const fileName = readString(d, "file_name");
  const mimeType = readString(d, "mime_type");
  if (transactionId === undefined || transactionId === null) throw new HttpError(400, "transaction_id is required");
  if (fileName === undefined || fileName === null || fileName.trim() === "") throw new HttpError(400, "file_name is required");
  if (mimeType === undefined || mimeType === null || mimeType.trim() === "") throw new HttpError(400, "mime_type is required");
  const size = base64Size("data", d.data);

  const owner = (await query("SELECT id FROM transactions WHERE id = ? AND user_id = ? LIMIT 1", [transactionId, userId])) as Row[];
  if (owner.length === 0) throw new HttpError(404, "transaction not found");

  return crud.create(receiptAttachmentsTable, userId, {
    transaction_id: transactionId,
    file_name: fileName,
    mime_type: mimeType,
    size_bytes: size,
    data: d.data,
  });
}

/** Deletes every receipt on a transaction; returns how many went. */
export async function removeForTransaction(userId: string, transactionId: number): Promise<number> {
  const r = (await query("DELETE FROM receipt_attachments WHERE transaction_id = ? AND user_id = ?", [transactionId, userId])) as { affectedRows: number };
  return r.affectedRows;
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(receiptAttachmentsTable, userId, id);
}
