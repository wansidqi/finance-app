import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { liabilitiesTable, liabilityPaymentsTable } from "./liabilities.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function listLiabilityPayments(userId: string): Promise<Row[]> {
  return crud.list(liabilityPaymentsTable, userId);
}

export function getByIdLiabilityPayments(userId: string, id: number): Promise<Row | null> {
  return crud.getById(liabilityPaymentsTable, userId, id);
}

export function createLiabilityPayments(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(liabilityPaymentsTable, userId, data);
}

export function updateLiabilityPayments(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(liabilityPaymentsTable, userId, id, data);
}

export function removeLiabilityPayments(userId: string, id: number): Promise<void> {
  return crud.remove(liabilityPaymentsTable, userId, id);
}

export function list(userId: string): Promise<Row[]> {
  return crud.list(liabilitiesTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(liabilitiesTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(liabilitiesTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(liabilitiesTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(liabilitiesTable, userId, id);
}
