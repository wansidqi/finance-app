import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { backupMetadataTable, backupSettingsTable } from "./backup.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function getBackupSettings(userId: string): Promise<Row> {
  return crud.getSingleton(backupSettingsTable, userId);
}

export function putBackupSettings(userId: string, data: Record<string, unknown>): Promise<Row> {
  return crud.putSingleton(backupSettingsTable, userId, data);
}

export function list(userId: string): Promise<Row[]> {
  return crud.list(backupMetadataTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(backupMetadataTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(backupMetadataTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(backupMetadataTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(backupMetadataTable, userId, id);
}
