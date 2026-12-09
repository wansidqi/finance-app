import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { recurringTransactionsTable } from "./recurring.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function list(userId: string): Promise<Row[]> {
  return crud.list(recurringTransactionsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(recurringTransactionsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(recurringTransactionsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(recurringTransactionsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(recurringTransactionsTable, userId, id);
}
