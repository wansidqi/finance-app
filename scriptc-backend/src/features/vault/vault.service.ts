import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { vaultDocumentsTable } from "./vault.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function list(userId: string): Promise<Row[]> {
  return crud.list(vaultDocumentsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(vaultDocumentsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(vaultDocumentsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(vaultDocumentsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(vaultDocumentsTable, userId, id);
}
