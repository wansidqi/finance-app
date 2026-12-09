import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as backupService from "./backup.service";

export async function getBackupSettings(ctx: Ctx): Promise<Result> {
  return json(await backupService.getBackupSettings(currentUserId(ctx)));
}

export async function putBackupSettings(ctx: Ctx): Promise<Result> {
  return json(await backupService.putBackupSettings(currentUserId(ctx), parseBody(ctx)));
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await backupService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await backupService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "backup_metadata not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await backupService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await backupService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "backup_metadata not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await backupService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
