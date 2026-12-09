import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as backupService from "./backup.service";

export async function getSettings(ctx: Ctx): Promise<Result> {
  return json(await backupService.getSettings(currentUserId(ctx)));
}

export async function putSettings(ctx: Ctx): Promise<Result> {
  return json(await backupService.putSettings(currentUserId(ctx), parseBody(ctx)));
}

export async function history(ctx: Ctx): Promise<Result> {
  return json(await backupService.history(currentUserId(ctx)));
}

export async function record(ctx: Ctx): Promise<Result> {
  return json(await backupService.record(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await backupService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
