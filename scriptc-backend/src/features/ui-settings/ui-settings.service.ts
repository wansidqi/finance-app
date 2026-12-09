import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { uiSettingsTable } from "./ui-settings.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function getSettings(userId: string): Promise<Row> {
  return crud.getSingleton(uiSettingsTable, userId);
}

export function putSettings(userId: string, data: Record<string, unknown>): Promise<Row> {
  return crud.putSingleton(uiSettingsTable, userId, data);
}
