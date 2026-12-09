import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as captureService from "./capture.service";

export async function list(ctx: Ctx): Promise<Result> {
  return json(await captureService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await captureService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "capture not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  // TODO: validate body for capture (unknown keys are already dropped by the service layer)
  return json(await captureService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await captureService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "capture not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await captureService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
