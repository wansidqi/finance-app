import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { uiSettingsTable } from "./ui-settings.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function list(userId: string): Promise<Row[]> {
  return crud.list(uiSettingsTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(uiSettingsTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(uiSettingsTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(uiSettingsTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(uiSettingsTable, userId, id);
}
