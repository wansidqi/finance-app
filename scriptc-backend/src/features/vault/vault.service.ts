import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { HttpError } from "../../shared/errors";
import { base64Size } from "../../shared/blob";
import { readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { vaultDocumentsTable } from "./vault.model";
import { assertFileQuota, deleteObject, getObject, newStorageKey, putObject } from "../../shared/storage";

// Document vault: IDs, policies, warranties. Lists carry metadata only; the bytes
// (base64) come from getById.

/** Newest first; metadata only. */
export async function list(userId: string): Promise<Row[]> {
  const rows = await crud.list(vaultDocumentsTable, userId, "created_at DESC, id DESC");
  for (const r of rows) delete r.storage_key;
  return rows;
}

/** Replaces the empty placeholder data with the stored bytes (as base64); legacy rows have no key and keep their BLOB. */
function withStoredBytes(row: Row): Row {
  const key = row.storage_key as string | null;
  delete row.storage_key;
  if (key) {
    const bytes = getObject(key);
    if (bytes === null) throw new Error("stored file is missing for document " + String(row.id));
    row.data = bytes.toString("base64");
  }
  return row;
}

export async function getById(userId: string, id: number): Promise<Row | null> {
  const row = await crud.getById(vaultDocumentsTable, userId, id);
  return row === null ? null : withStoredBytes(row);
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
  await assertFileQuota(userId, size);
  const key = newStorageKey(userId);
  putObject(key, Buffer.from(d.data as string, "base64"));
  try {
    // category predates a UI simplification (search replaced category browsing); the
    // column is still NOT NULL, so it stays a constant like on the device.
    const row = await crud.create(vaultDocumentsTable, userId, {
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
    });
    if (row !== null) {
      row.data = d.data;
      delete row.storage_key;
    }
    return row;
  } catch (err) {
    deleteObject(key);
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
  const existing = await crud.getById(vaultDocumentsTable, userId, id);
  if (existing === null) return null;

  let newKey: string | null = null;
  if (fileData !== null) {
    await assertFileQuota(userId, fileSize, typeof existing.size_bytes === "number" ? existing.size_bytes : 0);
    newKey = newStorageKey(userId);
    putObject(newKey, Buffer.from(fileData as string, "base64"));
    patch.data = "";
    patch.storage_key = newKey;
  }
  try {
    const updated = await crud.update(vaultDocumentsTable, userId, id, patch);
    if (updated === null) {
      if (newKey !== null) deleteObject(newKey);
      return null;
    }
    if (newKey !== null) deleteObject(existing.storage_key as string | null);
    return withStoredBytes(updated);
  } catch (err) {
    if (newKey !== null) deleteObject(newKey);
    throw err;
  }
}

export async function remove(userId: string, id: number): Promise<void> {
  const row = await crud.getById(vaultDocumentsTable, userId, id);
  await crud.remove(vaultDocumentsTable, userId, id);
  if (row !== null) deleteObject(row.storage_key as string | null);
}
