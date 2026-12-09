import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { HttpError } from "../../shared/errors";
import { readBool, readInt, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { backupMetadataTable, backupSettingsTable } from "./backup.model";

// The encrypted backup file itself lives on the user's Google Drive and is built on the
// device (the key never leaves it). The server only keeps the settings and a history of
// attempts, mirroring the device's backup_settings and backup_metadata tables.

const STATUSES = ["PENDING", "SUCCESS", "FAILED"];

function status(d: Body, k: string): string | null | undefined {
  const v = readString(d, k);
  if (v !== undefined && v !== null && STATUSES.indexOf(v) < 0) throw new HttpError(400, k + " must be PENDING, SUCCESS or FAILED");
  return v;
}

export function getSettings(userId: string): Promise<Row> {
  return crud.getSingleton(backupSettingsTable, userId);
}

/** Partial update: only the keys sent change. */
export async function putSettings(userId: string, d: Body): Promise<Row> {
  const patch: Record<string, unknown> = {};
  const auto = readBool(d, "auto_backup_enabled");
  if (auto !== undefined) patch.auto_backup_enabled = auto;
  const enc = readBool(d, "encryption_enabled");
  if (enc !== undefined) patch.encryption_enabled = enc;
  for (const k of ["retention_daily", "retention_weekly", "retention_monthly"]) {
    const v = readInt(d, k);
    if (v === null) throw new HttpError(400, k + " cannot be null");
    if (v !== undefined) {
      if (v < 0) throw new HttpError(400, k + " cannot be negative");
      patch[k] = v;
    }
  }
  for (const k of ["google_account_email", "last_backup_at", "last_backup_error"]) {
    const v = readString(d, k);
    if (v !== undefined) patch[k] = v;
  }
  const st = status(d, "last_backup_status");
  if (st !== undefined) patch.last_backup_status = st;
  return crud.putSingleton(backupSettingsTable, userId, patch);
}

/** Newest first. */
export function history(userId: string): Promise<Row[]> {
  return crud.list(backupMetadataTable, userId, "created_at DESC, id DESC");
}

export async function record(userId: string, d: Body): Promise<Row | null> {
  const st = status(d, "status");
  const patch: Record<string, unknown> = {};
  for (const k of ["drive_file_id", "filename", "app_version", "error_message"]) {
    const v = readString(d, k);
    if (v !== undefined) patch[k] = v;
  }
  for (const k of ["schema_version", "size_bytes"]) {
    const v = readInt(d, k);
    if (v === null) throw new HttpError(400, k + " cannot be null");
    if (v !== undefined) patch[k] = v;
  }
  const enc = readBool(d, "encrypted");
  if (enc !== undefined) patch.encrypted = enc;
  if (st !== undefined && st !== null) patch.status = st;
  return crud.create(backupMetadataTable, userId, patch);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(backupMetadataTable, userId, id);
}
