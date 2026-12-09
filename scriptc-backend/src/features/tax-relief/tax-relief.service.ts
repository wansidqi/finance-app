import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { taxReliefCapsTable } from "./tax-relief.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function list(userId: string): Promise<Row[]> {
  return crud.list(taxReliefCapsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(taxReliefCapsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(taxReliefCapsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(taxReliefCapsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(taxReliefCapsTable, userId, id);
}
