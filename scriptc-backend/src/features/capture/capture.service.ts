import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { pendingTransactionsTable } from "./capture.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.
// TODO: also expose captureAccountRulesTable (defined in the model file).

export function list(userId: string): Promise<Row[]> {
  return crud.list(pendingTransactionsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(pendingTransactionsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(pendingTransactionsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(pendingTransactionsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(pendingTransactionsTable, userId, id);
}
