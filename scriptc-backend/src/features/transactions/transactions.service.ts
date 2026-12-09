import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { transactionsTable } from "./transactions.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function list(userId: string): Promise<Row[]> {
  return crud.list(transactionsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(transactionsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(transactionsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(transactionsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(transactionsTable, userId, id);
}
