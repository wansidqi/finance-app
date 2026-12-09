import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { goalsTable } from "./goals.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function list(userId: string): Promise<Row[]> {
  return crud.list(goalsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(goalsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(goalsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(goalsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(goalsTable, userId, id);
}
