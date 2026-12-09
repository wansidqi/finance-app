import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as remindersService from "./reminders.service";

export async function getReminderNotificationSettings(ctx: Ctx): Promise<Result> {
  return json(await remindersService.getReminderNotificationSettings(currentUserId(ctx)));
}

export async function putReminderNotificationSettings(ctx: Ctx): Promise<Result> {
  return json(await remindersService.putReminderNotificationSettings(currentUserId(ctx), parseBody(ctx)));
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await remindersService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await remindersService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "payment_reminders not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await remindersService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await remindersService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "payment_reminders not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await remindersService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
