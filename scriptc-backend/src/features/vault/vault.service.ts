import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { HttpError } from "../../shared/errors";
import { base64Size } from "../../shared/blob";
import { readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { vaultDocumentsTable } from "./vault.model";

// Document vault: IDs, policies, warranties. Lists carry metadata only; the bytes
// (base64) come from getById.

/** Newest first; metadata only. */
export function list(userId: string): Promise<Row[]> {
  return crud.list(vaultDocumentsTable, userId, "created_at DESC, id DESC");
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(vaultDocumentsTable, userId, id);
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
  // category predates a UI simplification (search replaced category browsing); the
  // column is still NOT NULL, so it stays a constant like on the device.
  return crud.create(vaultDocumentsTable, userId, {
    category: "document",
    name,
    file_name: fileName,
    mime_type: mimeType,
    size_bytes: size,
    data: d.data,
    expiry_date: optionalText(d, "expiry_date"),
    note: optionalText(d, "note"),
    folder: optionalText(d, "folder"),
  });
}

/** Full replace of the editable fields (omitted ones become null); the file is swapped only when sent. */
export async function update(userId: string, id: number, d: Body): Promise<Row | null> {
  const patch: Record<string, unknown> = {
    name: requiredText(d, "name"),
    expiry_date: optionalText(d, "expiry_date"),
    note: optionalText(d, "note"),
    folder: optionalText(d, "folder"),
  };
  if (d.file !== undefined && d.file !== null) {
    if (typeof d.file !== "object" || Array.isArray(d.file)) throw new HttpError(400, "file must be an object");
    const f = d.file as Body;
    patch.file_name = requiredText(f, "file_name");
    patch.mime_type = requiredText(f, "mime_type");
    patch.size_bytes = base64Size("file.data", f.data);
    patch.data = f.data;
  }
  const existing = await crud.getById(vaultDocumentsTable, userId, id);
  if (existing === null) return null;
  return crud.update(vaultDocumentsTable, userId, id, patch);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(vaultDocumentsTable, userId, id);
}
