import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as receiptsService from "./receipts.service";

export async function list(ctx: Ctx): Promise<Result> {
  return json(await receiptsService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await receiptsService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "receipts not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  // TODO: validate body for receipts (unknown keys are already dropped by the service layer)
  return json(await receiptsService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await receiptsService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "receipts not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await receiptsService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
