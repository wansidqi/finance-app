import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { paymentRemindersTable, reminderNotificationSettingsTable } from "./reminders.model";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by userId.

export function getReminderNotificationSettings(userId: string): Promise<Row> {
  return crud.getSingleton(reminderNotificationSettingsTable, userId);
}

export function putReminderNotificationSettings(userId: string, data: Record<string, unknown>): Promise<Row> {
  return crud.putSingleton(reminderNotificationSettingsTable, userId, data);
}

export function list(userId: string): Promise<Row[]> {
  return crud.list(paymentRemindersTable, userId);
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(paymentRemindersTable, userId, id);
}

export function create(userId: string, data: Record<string, unknown>): Promise<Row | null> {
  return crud.create(paymentRemindersTable, userId, data);
}

export function update(userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  return crud.update(paymentRemindersTable, userId, id, data);
}

export function remove(userId: string, id: number): Promise<void> {
  return crud.remove(paymentRemindersTable, userId, id);
}
